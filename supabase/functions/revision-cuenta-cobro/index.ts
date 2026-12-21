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

const CORREO_COPIA = "azabaleta@sydinversiones.com";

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
    if (cuenta.estado !== "pendiente_contable") {
      return new Response(JSON.stringify({ ok: false, error: "La cuenta no está pendiente de revisión contable" }), { status: 400, headers: corsHeaders });
    }

    const soportes = Array.isArray(cuenta.soportes) ? cuenta.soportes : [];
    const documentoSoporte = soportes.map((s) => s.url).join("\n") || cuenta.link_soporte || "";
    const descripcionAnticipo = cuenta.cantidad
      ? `${cuenta.concepto} (${cuenta.cantidad} ${cuenta.unidad || ""})`
      : cuenta.concepto;

    const responsableContable = RESPONSABLES_CONTABLES[cuenta.project] || null;

    const payload = {
      referenciaExterna: String(cuenta.id),
      proyecto: cuenta.project,
      empresa: cuenta.empresa || null,
      categoria: cuenta.categoria || null,
      subcategoria: cuenta.subcategoria || null,
      descripcionAnticipo,
      proveedorTercero: cuenta.proveedor,
      valor: cuenta.valor,
      centroCosto: cuenta.centro_costo || cuenta.project,
      responsable: cuenta.autor,
      tipoCuentaPago: "",
      documentoSoporteLibroContable: documentoSoporte,
      observaciones: cuenta.observaciones || null,
      auxiliarContable: responsableContable?.auxiliar || null,
      correoRevisor: responsableContable?.correo || null,
      correoCopia: CORREO_COPIA,
    };

    const resp = await fetch(Deno.env.get("REVISION_CONTABLE_WEBHOOK_URL")!, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": Deno.env.get("REVISION_CONTABLE_WEBHOOK_SECRET")!,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const texto = await resp.text();
      await supabase.from("cuentas_cobro").update({
        revision_contable_estado: "error",
        revision_contable_error: `HTTP ${resp.status}: ${texto.slice(0, 500)}`,
      }).eq("id", cuentaId);
      return new Response(JSON.stringify({ ok: false, error: texto }), { status: 200, headers: corsHeaders });
    }

    await supabase.from("cuentas_cobro").update({
      revision_contable_estado: "enviado",
      revision_contable_error: null,
    }).eq("id", cuentaId);

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: corsHeaders });
  } catch (e) {
    if (supabase && cuentaId) {
      await supabase.from("cuentas_cobro").update({
        revision_contable_estado: "error",
        revision_contable_error: String(e).slice(0, 500),
      }).eq("id", cuentaId);
    }
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 200, headers: corsHeaders });
  }
});