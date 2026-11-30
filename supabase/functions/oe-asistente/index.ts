import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";
import { corsHeaders, json } from "../_shared/pin.ts";

// Asistente con IA de "Obras externas" (opcional). Dos modos:
//   cotizacion: describe el trabajo -> actividades del catálogo con cantidades.
//   acta:       notas de una reunión -> temas, asistentes y compromisos.
// Si falta el secreto ANTHROPIC_API_KEY responde ok:false y la app sigue sin IA.

const ESQUEMAS: Record<string, unknown> = {
  cotizacion: {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, cantidad: { type: "number" }, nota: { type: "string" } },
          required: ["id", "cantidad", "nota"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  },
  acta: {
    type: "object",
    properties: {
      asistentes: { type: "string" },
      temas: { type: "string" },
      compromisos: {
        type: "array",
        items: {
          type: "object",
          properties: { texto: { type: "string" }, responsable: { type: "string" }, fecha: { type: "string" } },
          required: ["texto", "responsable", "fecha"],
          additionalProperties: false,
        },
      },
    },
    required: ["asistentes", "temas", "compromisos"],
    additionalProperties: false,
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: puede } = await comoUsuario.rpc("puede_obras_externas");
    if (!puede) return json({ ok: false, error: "Sin permiso" }, 403);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ ok: false, error: "sin_clave" });

    const { modo, texto, catalogo } = await req.json();
    if (!ESQUEMAS[modo] || !texto || String(texto).length > 8000) return json({ ok: false, error: "Solicitud inválida" }, 400);

    const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
    const prompt = modo === "cotizacion"
      ? `Eres un ingeniero de presupuestos de obra en Barranquilla, Colombia. Un cliente describe un trabajo y debes escoger las actividades del catálogo que hacen falta para ejecutarlo, con la cantidad estimada en la unidad de cada actividad (calcula áreas y longitudes con las medidas que dé; si no hay medidas, estima algo razonable y dilo en la nota). Usa solo ids del catálogo. En "nota" explica en pocas palabras cómo salió la cantidad.\n\nCatálogo (id | descripción | unidad | capítulo):\n${(catalogo || []).slice(0, 600).map((c: { id: string; d: string; u: string; cap: string }) => `${c.id} | ${c.d} | ${c.u} | ${c.cap}`).join("\n")}\n\nDescripción del trabajo:\n${texto}`
      : `Arma el acta de una reunión de obra a partir de estas notas. "temas": resumen claro de lo tratado, en viñetas con guion. "compromisos": cada tarea acordada con su responsable (vacío si no se dice) y fecha AAAA-MM-DD (vacío si no se dice; hoy es ${hoy}). Escribe en español de Colombia.\n\nNotas:\n${texto}`;

    const client = new Anthropic();
    const resp = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMAS[modo] } },
      messages: [{ role: "user", content: prompt }],
    } as any);
    if (resp.stop_reason === "refusal") return json({ ok: false, error: "rechazado" });
    const bloque = resp.content.find((b: { type: string }) => b.type === "text") as { text: string } | undefined;
    if (!bloque) return json({ ok: false, error: "sin respuesta" });
    return json({ ok: true, resultado: JSON.parse(bloque.text) });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
});
