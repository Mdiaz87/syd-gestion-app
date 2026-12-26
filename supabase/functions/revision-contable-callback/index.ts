import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { enviarACuentasPorPagar } from "../_shared/cxp.ts";

// App administrativa (SYD Gestión) -> SYD: la llama Contabilidad cuando
// aprueba o devuelve una cuenta en SU pantalla. Llamada servidor-a-servidor
// (no viene de un navegador), así que no necesita CORS.
//
// Aprobación única (Miguel, 26-dic): cuando Contabilidad aprueba, la cuenta
// queda en "aprobado_contable" y se manda de una vez a Cuentas por Pagar de SYD
// Gestión, con todo el detalle. Susana y Miguel (en Icon Park, Carmen primero)
// aprueban una sola vez allá; ya no firman aquí. Gestión avisa la decisión
// (aprobacion-gerencia-callback). Si el envío falla, un Directivo lo reintenta
// con «Enviar a Gestión» (enviar-a-gerencia).

Deno.serve(async (req) => {
  try {
    const secret = req.headers.get("x-webhook-secret");
    if (secret !== Deno.env.get("REVISION_CONTABLE_CALLBACK_SECRET")) {
      return new Response(JSON.stringify({ ok: false, error: "No autorizado" }), { status: 401 });
    }

    const { referenciaExterna, decision, motivo, revisorNombre, retencion, valorFinalPagar } = await req.json();
    if (!referenciaExterna || !["aprobado", "devuelto"].includes(decision)) {
      return new Response(JSON.stringify({ ok: false, error: "Falta referenciaExterna o decision inválida" }), { status: 400 });
    }
    if (decision === "devuelto" && !motivo) {
      return new Response(JSON.stringify({ ok: false, error: "Falta motivo para la devolución" }), { status: 400 });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const cuentaId = Number(referenciaExterna);
    const { data: cuenta, error } = await supabase
      .from("cuentas_cobro")
      .select("historial, estado")
      .eq("id", cuentaId)
      .single();

    if (error || !cuenta) {
      return new Response(JSON.stringify({ ok: false, error: `No se encontró ninguna cuenta de cobro con id "${referenciaExterna}".` }), { status: 404 });
    }

    const por = revisorNombre || "Contabilidad";
    const nuevoEstado = decision === "aprobado" ? "aprobado_contable" : "devuelto";
    // Auditoría 17-dic: solo una cuenta pendiente de Contabilidad se puede
    // aprobar o devolver. Un aviso repetido o tardío no la devuelve atrás.
    if (cuenta.estado !== "pendiente_contable") {
      if (cuenta.estado === nuevoEstado) return new Response(JSON.stringify({ ok: true, nota: "Ya estaba así." }), { status: 200 });
      return new Response(JSON.stringify({ ok: false, error: `La cuenta ${cuentaId} ya está "${cuenta.estado}"; no se cambia.` }), { status: 409 });
    }
    const accion = decision === "aprobado" ? "Aprobado por Contabilidad -- pasa a la aprobación de Gerencia en SYD Gestión" : "Devuelto por Contabilidad";
    const detalleHistorial = decision === "devuelto"
      ? motivo
      : (valorFinalPagar != null ? `Valor final a pagar: ${valorFinalPagar}${retencion ? ` (retención: ${retencion})` : ""}` : null);
    const historial = [...(cuenta.historial || []), { accion, detalle: detalleHistorial, por, fecha: new Date().toISOString() }];

    const update: Record<string, unknown> = {
      estado: nuevoEstado,
      condicion: decision === "devuelto" ? motivo : null,
      historial,
    };
    if (decision === "aprobado") {
      update.retencion = retencion ?? 0;
      update.valor_final_pagar = valorFinalPagar ?? null;
    }
    // Cada paso por Contabilidad reinicia las firmas de Gerencia.
    update.aprobaciones_gerencia = [];
    update.aprobacion_cxp_estado = null;
    update.aprobacion_cxp_error = null;

    { const { error: eUpd } = await supabase.from("cuentas_cobro").update(update).eq("id", cuentaId).eq("estado", "pendiente_contable"); if (eUpd) throw new Error(`No se pudo guardar la cuenta ${cuentaId}: ${eUpd.message}`); }

    if (decision === "aprobado") {
      // Directo a Cuentas por Pagar de SYD Gestión. Si falla, queda marcado
      // (aprobacion_cxp_estado = "error") y Contabilidad no se entera de un
      // error ajeno: su aprobación ya quedó guardada.
      const { data: completa } = await supabase.from("cuentas_cobro").select("*").eq("id", cuentaId).single();
      if (completa) {
        const envio = await enviarACuentasPorPagar(supabase, completa);
        if (envio.ok) {
          await supabase.from("cuentas_cobro").update({
            historial: [...(completa.historial || []), { accion: "Enviado a Cuentas por Pagar de SYD Gestión", por: "Sistema", fecha: new Date().toISOString() }],
          }).eq("id", cuentaId);
        }
      }
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (e) {
    // 500 para que SYD Gestión sepa que no quedó guardado (antes respondía 200).
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500 });
  }
});
