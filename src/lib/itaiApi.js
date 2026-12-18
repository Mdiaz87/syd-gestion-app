import { supabase } from "../supabase.js";

// ── ITAI EQUIPOS ─────────────────────────────────────────────────────────────
// Solo lo ven los que están en itai_miembros (Miguel, Iván, Felipe). La base
// de datos hace cumplir eso con RLS; aquí solo se pregunta para mostrar o no
// la pestaña.

export async function miAccesoItai(profileId) {
  if (!profileId) return null;
  const { data, error } = await supabase.from("itai_miembros").select("es_admin").eq("profile_id", profileId).maybeSingle();
  if (error || !data) return null;
  return { admin: !!data.es_admin };
}

export async function loadItai() {
  const [eq, soc, cfg, reg] = await Promise.all([
    supabase.from("itai_equipos").select("*").eq("activo", true).order("orden"),
    supabase.from("itai_sociedades").select("*"),
    supabase.from("itai_config").select("*"),
    todosLosRegistros(),
  ]);
  const err = eq.error || soc.error || cfg.error || reg.error;
  if (err) { console.error("Error cargando ITAI:", err); return null; }
  const config = Object.fromEntries((cfg.data || []).map(c => [c.clave, c.valor]));
  return { equipos: eq.data || [], sociedades: soc.data || [], config, registros: reg.data || [] };
}

// Supabase entrega máximo 1.000 filas por consulta: se piden por páginas para
// que nunca se pierdan los registros más recientes (auditoría 17-dic).
async function todosLosRegistros() {
  const PAG = 1000, data = [];
  for (let desde = 0; ; desde += PAG) {
    const r = await supabase.from("itai_registros").select("*").order("fecha").order("created_at").order("id").range(desde, desde + PAG - 1);
    if (r.error) return { error: r.error };
    data.push(...(r.data || []));
    if ((r.data || []).length < PAG) return { data };
  }
}

export async function guardarRegistroItai(reg) {
  const { data, error } = await supabase.from("itai_registros").insert(reg).select().single();
  if (error) { console.error("Error guardando registro ITAI:", error); return null; }
  return data;
}

export async function actualizarRegistroItai(id, cambios) {
  const { data, error } = await supabase.from("itai_registros").update(cambios).eq("id", id).select().single();
  if (error || !data) { console.error("Error actualizando registro ITAI:", error); return null; }
  return data;
}

export async function borrarRegistroItai(id) {
  const { data, error } = await supabase.from("itai_registros").delete().eq("id", id).select("id");
  if (error || !data?.length) { console.error("Error borrando registro ITAI:", error || "sin permiso"); return false; }
  return true;
}

export async function guardarConfigItai(clave, valor) {
  const { error } = await supabase.from("itai_config").upsert({ clave, valor });
  if (error) { console.error("Error guardando config ITAI:", error); return false; }
  return true;
}

export async function guardarEquipoItai(id, cambios) {
  const { data, error } = await supabase.from("itai_equipos").update(cambios).eq("id", id).select("id");
  if (error || !data?.length) { console.error("Error guardando equipo ITAI:", error || "sin permiso"); return false; }
  return true;
}
