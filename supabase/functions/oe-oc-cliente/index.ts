import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/pin.ts";

// Obras externas: el CLIENTE revisa y aprueba (o rechaza) una orden de compra
// desde el enlace que le manda el ingeniero (pedido de Miguel, 2026-12-03).
// El cliente no tiene usuario: lo identifica el token del enlace (48 hex,
// vence a los 30 días). Desplegar con "Verify JWT" apagado.
//   { t, accion: "ver" }                                         -> datos de la OC
//   { t, accion: "aprobar",  nombre, documento, cargo }          -> aprobada
//   { t, accion: "rechazar", nombre, documento, cargo, motivo }  -> rechazada

const limpio = (v: unknown, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { t, accion, nombre, documento, cargo, motivo } = await req.json();
    if (typeof t !== "string" || !/^[0-9a-f]{48}$/.test(t)) return json({ ok: false, error: "Enlace inválido" }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: oc } = await db.from("oe_ordenes_compra").select("*").eq("token", t).maybeSingle();
    if (!oc) return json({ ok: false, error: "Este enlace ya no es válido. Pídele uno nuevo a SYD Inversiones." }, 404);
    const vencido = oc.token_vence && new Date(oc.token_vence) < new Date();

    if (accion === "ver") {
      const { data: obra } = await db.from("oe_obras").select("nombre, direccion, forma_precio, admin_pct, imprev_pct, util_pct, iva_pct, cliente_id").eq("id", oc.obra_id).single();
      const { data: cliente } = obra?.cliente_id ? await db.from("oe_clientes").select("nombre, nit").eq("id", obra.cliente_id).maybeSingle() : { data: null };
      return json({
        ok: true,
        vencido: !!vencido && oc.estado === "enviada",
        oc: {
          numero: oc.numero, numero_cliente: oc.numero_cliente, fecha: oc.fecha, descripcion: oc.descripcion,
          items: (oc.items || []).map((x: any) => ({ descripcion: x.descripcion, unidad: x.unidad, cantidad: x.cantidad, precio_unitario: x.precio_unitario })),
          base: oc.base, total: oc.total, estado: oc.estado,
          aprobado_por_nombre: oc.aprobado_por_nombre, aprobado_at: oc.aprobado_at, motivo_rechazo: oc.motivo_rechazo,
        },
        obra: obra ? { nombre: obra.nombre, direccion: obra.direccion, forma_precio: obra.forma_precio, admin_pct: obra.admin_pct, imprev_pct: obra.imprev_pct, util_pct: obra.util_pct, iva_pct: obra.iva_pct } : null,
        cliente,
      });
    }

    if (!["aprobar", "rechazar"].includes(accion)) return json({ ok: false, error: "Acción inválida" }, 400);
    if (oc.estado !== "enviada") return json({ ok: false, error: `Esta orden de compra ya está ${oc.estado}.` }, 409);
    if (vencido) return json({ ok: false, error: "El enlace venció. Pídele uno nuevo a SYD Inversiones." }, 410);
    const n = limpio(nombre), d = limpio(documento, 30), c = limpio(cargo), m = limpio(motivo, 1000);
    if (n.length < 3) return json({ ok: false, error: "Escribe tu nombre completo" }, 400);
    if (!/^[0-9A-Za-z.\- ]{5,30}$/.test(d)) return json({ ok: false, error: "Escribe tu número de documento" }, 400);
    if (accion === "rechazar" && m.length < 3) return json({ ok: false, error: "Cuéntanos por qué la rechazas" }, 400);

    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60) || null;
    const { data: upd, error } = await db.from("oe_ordenes_compra").update({
      estado: accion === "aprobar" ? "aprobada" : "rechazada",
      aprobado_medio: "enlace", aprobado_por_nombre: n, aprobado_por_documento: d, aprobado_por_cargo: c || null,
      aprobado_at: new Date().toISOString(), aprobado_ip: ip, motivo_rechazo: accion === "rechazar" ? m : null,
    }).eq("id", oc.id).eq("estado", "enviada").select("id");
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!upd?.length) return json({ ok: false, error: "La orden de compra cambió mientras la revisabas. Recarga la página." }, 409);
    return json({ ok: true, estado: accion === "aprobar" ? "aprobada" : "rechazada" });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }
});
