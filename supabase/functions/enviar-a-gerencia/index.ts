import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { enviarACuentasPorPagar } from "../_shared/cxp.ts";

// Reenvía a Cuentas por Pagar de SYD Gestión una cuenta aprobada por
// Contabilidad cuando el envío automático falló. Desde la aprobación única
// (26-dic) no se exigen firmas de Gerencia en Técnica. La llama el navegador
// con la sesión de un Directivo.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Content-Type": "application/json",
};
const responder = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: corsHeaders });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { cuentaId } = await req.json();
    if (!cuentaId) return responder({ ok: false, error: "Falta cuentaId" }, 400);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // Llamada interna del servidor (mismo secreto de las tareas programadas),
    // para pasar a Gestión cuentas que quedaron esperando firma en Técnica.
    const secretoCron = Deno.env.get("RECORDATORIOS_CRON_SECRET");
    const interno = !!secretoCron && req.headers.get("x-cron-secret") === secretoCron;
    let perfil: { nombre: string } | null = interno ? { nombre: "Sistema" } : null;
    if (!interno) {
      const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: { user } } = await comoUsuario.auth.getUser();
      if (!user) return responder({ ok: false, error: "No autenticado" }, 401);
      const { data: p } = await supabase.from("profiles").select("rol, activo, nombre").eq("id", user.id).single();
      if (!p?.activo || p.rol !== "Directivo") return responder({ ok: false, error: "Solo un Directivo puede reenviar" }, 403);
      perfil = p;
    }

    const { data: cuenta } = await supabase.from("cuentas_cobro").select("*").eq("id", cuentaId).single();
    if (!cuenta) return responder({ ok: false, error: "Cuenta no encontrada" }, 404);
    if (cuenta.estado !== "aprobado_contable") return responder({ ok: false, error: "La cuenta no está aprobada por Contabilidad" }, 400);

    const envio = await enviarACuentasPorPagar(supabase, cuenta);
    if (!envio.ok) return responder({ ok: false, error: envio.error });
    const historial = [...(cuenta.historial || []), { accion: "Enviado a Cuentas por Pagar de SYD Gestión", por: perfil!.nombre, fecha: new Date().toISOString() }];
    await supabase.from("cuentas_cobro").update({ historial }).eq("id", cuentaId);
    return responder({ ok: true });
  } catch (e) {
    return responder({ ok: false, error: String(e) });
  }
});
