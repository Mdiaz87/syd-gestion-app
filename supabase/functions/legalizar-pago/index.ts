// legalizar-pago: al aprobarse una cuenta de cobro, crea su registro en
// Legalizaciones de SYD Gestión (legalizaciones-webhook). Se trajo al
// repositorio el 15-dic-2026 (antes solo estaba publicada en Supabase) para
// mandar el tipo de soporte.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const { cuentaId } = await req.json();
    if (!cuentaId) {
      return new Response(JSON.stringify({ ok: false, error: "Falta cuentaId" }), { status: 400, headers: corsHeaders });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: cuenta, error } = await supabase
      .from("cuentas_cobro")
      .select("*")
      .eq("id", cuentaId)
      .single();

    if (error || !cuenta) {
      return new Response(JSON.stringify({ ok: false, error: "Cuenta no encontrada" }), { status: 404, headers: corsHeaders });
    }
    if (cuenta.estado !== "aprobado_total") {
      return new Response(JSON.stringify({ ok: false, error: "La cuenta no está aprobada" }), { status: 400, headers: corsHeaders });
    }

    const soportes = Array.isArray(cuenta.soportes) ? cuenta.soportes : [];
    const documentoSoporte = soportes.map((s) => s.url).join("\n") || cuenta.link_soporte || "";
    const fechaCausado = (cuenta.created_at || new Date().toISOString()).slice(0, 10);
    const descripcionAnticipo = cuenta.cantidad
      ? `${cuenta.concepto} (${cuenta.cantidad} ${cuenta.unidad || ""})`
      : cuenta.concepto;
    // Si Contabilidad corrigió el valor durante la revisión previa (retención
    // aplicada), se envía ese valor final corregido, no el que registró el
    // Ingeniero originalmente.
    const valorAEnviar = cuenta.valor_final_pagar ?? cuenta.valor;

    const payload = {
      referenciaExterna: String(cuenta.id),
      proyecto: cuenta.project,
      descripcionAnticipo,
      valor: valorAEnviar,
      proveedorTercero: cuenta.proveedor,
      centroCosto: cuenta.project,
      responsable: cuenta.autor,
      estadoPago: "No pagado",
      // Tipo de soporte que escogió el ingeniero al radicar (15-dic): en SYD
      // Gestión, Contabilidad lo ve y decide si legaliza con este soporte.
      tipoCuentaPago: cuenta.tipo_soporte || "",
      fechaCausado,
      documentoSoporteLibroContable: documentoSoporte,
      notas: cuenta.observaciones || "",
    };

    const resp = await fetch(Deno.env.get("LEGALIZACION_WEBHOOK_URL")!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": Deno.env.get("LEGALIZACION_WEBHOOK_SECRET")!,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const texto = await resp.text();
      await supabase.from("cuentas_cobro").update({
        legalizacion_estado: "error",
        legalizacion_error: `HTTP ${resp.status}: ${texto.slice(0, 500)}`,
      }).eq("id", cuentaId);
      return new Response(JSON.stringify({ ok: false, error: texto }), { status: 200, headers: corsHeaders });
    }

    await supabase.from("cuentas_cobro").update({
      legalizacion_estado: "enviado",
      legalizacion_error: null,
    }).eq("id", cuentaId);

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: corsHeaders });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 200, headers: corsHeaders });
  }
});