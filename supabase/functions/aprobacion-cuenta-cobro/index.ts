import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const RESPONSABLES_CONTABLES: Record<string, { auxiliar: string; correo: string }> = {
  "Aqqua 4": { auxiliar: "Ismael Miranda Almeida", correo: "analistacontable2@sydinversiones.com" },
  "Citrino": { auxiliar: "Ismael Miranda Almeida", correo: "auxcontable5@sydinversiones.com" },
  "Aqqua Club": { auxiliar: "Luis Carlos Alcalá Torres", correo: "auxcontable2@sydinversiones.com" },
  "Itai Equipos": { auxiliar: "Maria Alejandra Lara", correo: "auxcontable2@sydinversiones.com" },
  "Vivante Parque Residencial": { auxiliar: "Maria Jose Meza", correo: "analistacontable1@sydinversiones.com" },
  "Atalí Conjunto Campestre": { auxiliar: "Maria Jose Meza", correo: "analistacontable1@sydinversiones.com" },
  "Vivante Norte": { auxiliar: "Maria Jose Meza", correo: "analistacontable1@sydinversiones.com" },
  "SYD Inversiones": { auxiliar: "Maria Jose Meza", correo: "analistacontable1@sydinversiones.com" },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let supabase, cuentaId;
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    ({ cuentaId } = await req.json());
    if (!cuentaId) {
      return new Response(JSON.stringify({ ok: false, error: "Falta cuentaId" }), { status: 400, headers: corsHeaders });
    }

    supabase = createClient(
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
      return new Response(JSON.stringify({ ok: false, error: "La cuenta no está aprobada totalmente" }), { status: 400, headers: corsHeaders });
    }

    const valorAEnviar = cuenta.valor_final_pagar ?? cuenta.valor;
    const responsableContable = RESPONSABLES_CONTABLES[cuenta.project] || null;
    const soportes = Array.isArray(cuenta.soportes) ? cuenta.soportes : [];

    const payload = {
      referenciaExterna: String(cuenta.id),
      centroCosto: cuenta.centro_costo || cuenta.project,
      empresa: cuenta.empresa || null,
      categoria: cuenta.categoria || null,
      subcategoria: cuenta.subcategoria || null,
      concepto: cuenta.concepto,
      valor: valorAEnviar,
      proveedorTercero: cuenta.proveedor,
      auxiliarContable: responsableContable?.auxiliar || null,
      correoRevisor: responsableContable?.correo || null,
      soportes,
    };

    const resp = await fetch(Deno.env.get("APROBACION_CXP_WEBHOOK_URL")!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": Deno.env.get("APROBACION_CXP_WEBHOOK_SECRET")!,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const texto = await resp.text();
      await supabase.from("cuentas_cobro").update({
        aprobacion_cxp_estado: "error",
        aprobacion_cxp_error: `HTTP ${resp.status}: ${texto.slice(0, 500)}`,
      }).eq("id", cuentaId);
      return new Response(JSON.stringify({ ok: false, error: texto }), { status: 200, headers: corsHeaders });
    }

    await supabase.from("cuentas_cobro").update({
      aprobacion_cxp_estado: "enviado",
      aprobacion_cxp_error: null,
    }).eq("id", cuentaId);

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: corsHeaders });
  } catch (e) {
    if (supabase && cuentaId) {
      await supabase.from("cuentas_cobro").update({
        aprobacion_cxp_estado: "error",
        aprobacion_cxp_error: String(e).slice(0, 500),
      }).eq("id", cuentaId);
    }
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 200, headers: corsHeaders });
  }
});