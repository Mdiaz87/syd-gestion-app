import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// SYD Gestión -> SYD: avisa la decisión sobre el pago de una cuenta de cobro
// (pedido de Miguel, 2026-10-23). Lo manda la base de Gestión apenas la
// obligación sale de "pendiente de revisión":
//   - aprobado: Susana Sierra y después Miguel Díaz aprobaron el pago. La cuenta
//     pasa a "aprobado_total" y se envía a legalización, igual que antes lo
//     hacía la aprobación del Directivo en esta app.
//   - devuelto / rechazado: un Directivo la devolvió o rechazó en Gestión, con
//     motivo. El ingeniero la ve igual que una devolución de siempre.
//   - pagado: Tesorería registró en Gestión que el banco pagó toda la cuenta
//     (pedido de Miguel, 2026-10-23). La columna "Pago" queda en Pagado sola,
//     con la fecha del pago -- antes había que marcarla a mano.
//   - avance: Contabilidad o un miembro del comité aprobó su paso en Gestión
//     (pedido de Miguel, 2026-11-04). Solo guarda el dato para mostrar el
//     recorrido del pago en avance_gestion; no cambia estado ni historial.
// Solo cambia el estado de cuentas que están esperando esa decisión
// ("aprobado_contable"); si llega un aviso tarde o repetido, solo se anota.
//
// Llamada servidor-a-servidor: desplegar con "Verify JWT" apagado; la
// autenticación es x-webhook-secret = APROBACION_GERENCIA_CALLBACK_SECRET.

async function enviarALegalizacion(supabase: any, cuenta: any) {
  const soportes = Array.isArray(cuenta.soportes) ? cuenta.soportes : [];
  try {
    const resp = await fetch(Deno.env.get("LEGALIZACION_WEBHOOK_URL")!, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": Deno.env.get("LEGALIZACION_WEBHOOK_SECRET")! },
      body: JSON.stringify({
        referenciaExterna: String(cuenta.id),
        proyecto: cuenta.project,
        descripcionAnticipo: cuenta.cantidad ? `${cuenta.concepto} (${cuenta.cantidad} ${cuenta.unidad || ""})` : cuenta.concepto,
        valor: cuenta.valor_final_pagar ?? cuenta.valor,
        proveedorTercero: cuenta.proveedor,
        centroCosto: cuenta.project,
        responsable: cuenta.autor,
        estadoPago: "No pagado",
        tipoCuentaPago: "",
        fechaCausado: (cuenta.created_at || new Date().toISOString()).slice(0, 10),
        documentoSoporteLibroContable: soportes.map((s: any) => s.url).join("\n") || cuenta.link_soporte || "",
        notas: cuenta.observaciones || "",
      }),
    });
    if (!resp.ok) {
      const texto = await resp.text();
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ legalizacion_estado: "error", legalizacion_error: `HTTP ${resp.status}: ${texto.slice(0, 500)}` }).eq("id", cuenta.id); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuenta.id}: ${eUpd.message}`); }
      return;
    }
    { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ legalizacion_estado: "enviado", legalizacion_error: null }).eq("id", cuenta.id); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuenta.id}: ${eUpd.message}`); }
  } catch (e) {
    { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ legalizacion_estado: "error", legalizacion_error: String(e).slice(0, 500) }).eq("id", cuenta.id); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuenta.id}: ${eUpd.message}`); }
  }
}

Deno.serve(async (req) => {
  try {
    if (req.headers.get("x-webhook-secret") !== Deno.env.get("APROBACION_GERENCIA_CALLBACK_SECRET")) {
      return new Response(JSON.stringify({ ok: false, error: "No autorizado" }), { status: 401 });
    }
    const { referenciaExterna, decision, motivo, fechaPago, etapa, datos, comprobantes } = await req.json();
    if (!referenciaExterna || !["aprobado", "devuelto", "rechazado", "pagado", "avance"].includes(decision)) {
      return new Response(JSON.stringify({ ok: false, error: "Falta referenciaExterna o decision inválida" }), { status: 400 });
    }

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const cuentaId = Number(referenciaExterna);
    const { data: cuenta } = await supabase.from("cuentas_cobro").select("*").eq("id", cuentaId).single();
    if (!cuenta) {
      return new Response(JSON.stringify({ ok: false, error: `No existe la cuenta de cobro ${referenciaExterna}` }), { status: 404 });
    }

    if (decision === "avance") {
      if (!["contabilidad", "cuentas_por_pagar"].includes(etapa)) {
        return new Response(JSON.stringify({ ok: false, error: "Etapa inválida" }), { status: 400 });
      }
      const { error } = await supabase.from("cuentas_cobro").update({ avance_gestion: { ...(cuenta.avance_gestion || {}), [etapa]: datos } }).eq("id", cuentaId);
      if (error) return new Response(JSON.stringify({ ok: false, error: error.message }), { status: 500 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    const ahora = new Date().toISOString();

    if (decision === "pagado") {
      // Auditoría 17-dic: solo se marca pagada una cuenta aprobada.
      if (cuenta.estado !== "aprobado_total") return new Response(JSON.stringify({ ok: false, error: `La cuenta ${cuentaId} está "${cuenta.estado}", no aprobada; no se marca como pagada.` }), { status: 409 });
      // Comprobantes que Tesorería subió en Gestión (pedido de Kelly, 11-dic):
      // llegan con el aviso, o en un aviso repetido cuando se suben después de
      // registrar el pago. Se agregan sin repetir los que ya están (por url).
      const ya = new Set((cuenta.comprobantes_pago || []).map((c: any) => c?.url));
      const nuevos = (Array.isArray(comprobantes) ? comprobantes : [])
        .filter((c: any) => c && typeof c.url === "string" && c.url && !ya.has(c.url))
        .map((c: any) => ({ nombre: String(c.nombre || "Comprobante de pago"), url: c.url, subido_por: "Tesorería (SYD Gestión)", fecha: c.fecha || ahora }));
      if (cuenta.pago_realizado) {
        if (!nuevos.length) return new Response(JSON.stringify({ ok: true, nota: "Ya estaba marcada como pagada." }), { status: 200 });
        const historialComp = [...(cuenta.historial || []), { accion: `Comprobante de pago agregado (${nuevos.map((c: any) => c.nombre).join(", ")})`, detalle: "Subido por Tesorería en SYD Gestión", por: "Tesorería (SYD Gestión)", fecha: ahora }];
        { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ comprobantes_pago: [...(cuenta.comprobantes_pago || []), ...nuevos], historial: historialComp }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
        return new Response(JSON.stringify({ ok: true, comprobantes: nuevos.length }), { status: 200 });
      }
      // "Marcado como pagado" es la acción que lee la columna Pago para
      // mostrar la fecha. fechaPago llega como día (AAAA-MM-DD): mediodía de
      // Colombia para que no se corra un día al mostrarla.
      const fecha = fechaPago ? `${fechaPago}T17:00:00.000Z` : ahora;
      const historialPago = [...(cuenta.historial || []), { accion: nuevos.length ? `Marcado como pagado (con comprobante)` : "Marcado como pagado", detalle: "Pago registrado por Tesorería en SYD Gestión", por: "Tesorería (SYD Gestión)", fecha }];
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ pago_realizado: true, historial: historialPago, ...(nuevos.length ? { comprobantes_pago: [...(cuenta.comprobantes_pago || []), ...nuevos] } : {}) }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    const por = "Gerencia (SYD Gestión)";
    const etiqueta = decision === "aprobado" ? "Aprobado por Gerencia (Susana Sierra -> Miguel Díaz)"
      : decision === "devuelto" ? "Devuelto en Tesorería (SYD Gestión)" : "Rechazado en Tesorería (SYD Gestión)";
    const historial = [...(cuenta.historial || []), { accion: etiqueta, detalle: motivo || null, por, fecha: ahora }];

    // Desde 2026-10-30 la cuenta solo se envía a Gestión con todas las firmas
    // de Gerencia en SYD Técnica (aprobacion_cxp_estado = 'enviado'). Una
    // decisión sobre una cuenta que aún no llegó así (ej. las enviadas antes
    // del cambio) solo se anota.
    // Si el envío quedó marcado "error" por un corte pero Gestión sí la recibió,
    // la decisión igual vale (antes la cuenta quedaba trabada -- auditoría 25-nov).
    if (cuenta.estado !== "aprobado_contable" || !["enviado", "error"].includes(cuenta.aprobacion_cxp_estado)) {
      // Aviso tardío o repetido: no cambia el estado, solo queda anotado.
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({ historial }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
      return new Response(JSON.stringify({ ok: true, nota: `La cuenta estaba en ${cuenta.estado}; solo se anotó el aviso.` }), { status: 200 });
    }

    if (decision === "aprobado") {
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({
        estado: "aprobado_total", condicion: null, motivo_rechazo: null,
        revisado_por: por, revisado_at: ahora, historial,
      }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
      await enviarALegalizacion(supabase, { ...cuenta, estado: "aprobado_total" });
    } else if (decision === "devuelto") {
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({
        estado: "devuelto", condicion: motivo || "Devuelto en Tesorería", revisado_por: por, revisado_at: ahora, historial,
      }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
    } else {
      { const { error: eUpd } = await supabase.from("cuentas_cobro").update({
        estado: "rechazado", motivo_rechazo: motivo || "Rechazado en Tesorería", revisado_por: por, revisado_at: ahora, historial,
      }).eq("id", cuentaId); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (e) {
    // 500 para que SYD Gestión sepa que no quedó guardado (antes respondía 200).
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500 });
  }
});
