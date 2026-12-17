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
    supabase.from("itai_registros").select("*").order("fecha").order("created_at"),
  ]);
  const err = eq.error || soc.error || cfg.error || reg.error;
  if (err) { console.error("Error cargando ITAI:", err); return null; }
  const config = Object.fromEntries((cfg.data || []).map(c => [c.clave, c.valor]));
  return { equipos: eq.data || [], sociedades: soc.data || [], config, registros: reg.data || [] };
}

export async function guardarRegistroItai(reg) {
  const { data, error } = await supabase.from("itai_registros").insert(reg).select().single();
  if (error) { console.error("Error guardando registro ITAI:", error); return null; }
  return data;
}

export async function actualizarRegistroItai(id, cambios) {
  const { error } = await supabase.from("itai_registros").update(cambios).eq("id", id);
  if (error) { console.error("Error actualizando registro ITAI:", error); return false; }
  return true;
}

export async function borrarRegistroItai(id) {
  const { error } = await supabase.from("itai_registros").delete().eq("id", id);
  if (error) { console.error("Error borrando registro ITAI:", error); return false; }
  return true;
}

export async function guardarConfigItai(clave, valor) {
  const { error } = await supabase.from("itai_config").upsert({ clave, valor });
  if (error) { console.error("Error guardando config ITAI:", error); return false; }
  return true;
}

export async function guardarEquipoItai(id, cambios) {
  const { error } = await supabase.from("itai_equipos").update(cambios).eq("id", id);
  if (error) { console.error("Error guardando equipo ITAI:", error); return false; }
  return true;
}
