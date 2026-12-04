import { supabase } from "../supabase.js";

// Acceso a datos del módulo "Obras externas". Todas las tablas oe_* tienen la
// misma regla: las ven y editan Ingenieros y Directivos (puede_obras_externas()).

const aviso = (contexto, error) => { console.error(contexto, error); alert(`⚠️ ${error.message || error}`); };

export async function listar(tabla, { filtro = {}, orden = "created_at", asc = true } = {}) {
  let q = supabase.from(tabla).select("*");
  Object.entries(filtro).forEach(([k, v]) => { q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v); });
  if (orden) q = q.order(orden, { ascending: asc });
  const { data, error } = await q;
  if (error) { console.error(`Error cargando ${tabla}:`, error); return null; }
  return data || [];
}

// Crea (sin id) o actualiza. Devuelve la fila guardada o null.
export async function guardar(tabla, fila) {
  const { id, created_at, updated_at, creado_por, creado_nombre, ...campos } = fila;
  const q = id ? supabase.from(tabla).update(campos).eq("id", id) : supabase.from(tabla).insert(campos);
  const { data, error } = await q.select().single();
  if (error) { aviso(`Error guardando en ${tabla}:`, error); return null; }
  return data;
}

export async function borrar(tabla, id) {
  const { error } = await supabase.from(tabla).delete().eq("id", id);
  if (error) { aviso(`Error borrando en ${tabla}:`, error); return false; }
  return true;
}

// Reemplaza todas las filas hijas (ítems de una cotización o de una obra).
export async function reemplazarHijos(tabla, campoPadre, padreId, filas) {
  const { error: e1 } = await supabase.from(tabla).delete().eq(campoPadre, padreId);
  if (e1) { aviso(`Error actualizando ${tabla}:`, e1); return false; }
  if (!filas.length) return true;
  const limpias = filas.map(({ id, ...f }, i) => ({ ...f, [campoPadre]: padreId, orden: i }));
  const { error } = await supabase.from(tabla).insert(limpias);
  if (error) { aviso(`Error guardando ${tabla}:`, error); return false; }
  return true;
}

export async function insertarVarios(tabla, filas) {
  if (!filas.length) return true;
  const { error } = await supabase.from(tabla).insert(filas);
  if (error) { aviso(`Error guardando en ${tabla}:`, error); return false; }
  return true;
}

// ── CATÁLOGO ──────────────────────────────────────────────────────────────────
export const loadCatalogo = () => listar("oe_catalogo", { orden: "codigo" });
export const loadInsumos = () => listar("oe_insumos", { orden: "nombre" });
export const loadApuCatalogo = (catalogoId) => listar("oe_catalogo_apu", { filtro: { catalogo_id: catalogoId }, orden: null });
export const loadTodosApu = () => listar("oe_catalogo_apu", { orden: null });
export const loadHistorialPrecios = (catalogoId) => listar("oe_precios_historial", { filtro: { catalogo_id: catalogoId }, orden: "fecha", asc: false });

export async function guardarApuCatalogo(catalogoId, filas) {
  const { error: e1 } = await supabase.from("oe_catalogo_apu").delete().eq("catalogo_id", catalogoId);
  if (e1) { aviso("Error guardando análisis:", e1); return false; }
  return insertarVarios("oe_catalogo_apu", filas.map(({ id, ...f }) => ({ ...f, catalogo_id: catalogoId })));
}

// ── COTIZACIONES ──────────────────────────────────────────────────────────────
export const loadCotizaciones = () => listar("oe_cotizaciones", { orden: "created_at", asc: false });
export const loadItemsCotizacion = (id) => listar("oe_cotizacion_items", { filtro: { cotizacion_id: id }, orden: "orden" });
export const loadClientes = () => listar("oe_clientes", { orden: "nombre" });

// Versión nueva de una cotización enviada: copia como borrador y marca la anterior reemplazada.
export async function nuevaVersionCotizacion(cot, items) {
  const { id, consecutivo, created_at, updated_at, creado_por, creado_nombre, enviada_at, decidida_at, obra_id, motivo_perdida, ...resto } = cot;
  const nueva = await guardar("oe_cotizaciones", { ...resto, consecutivo, version: cot.version + 1, base_id: id, estado: "borrador" });
  if (!nueva) return null;
  if (!(await reemplazarHijos("oe_cotizacion_items", "cotizacion_id", nueva.id, items.map(({ cotizacion_id, ...x }) => x)))) return null;
  if (cot.estado !== "aprobada") await guardar("oe_cotizaciones", { id, estado: "reemplazada" });
  return nueva;
}

// ── OBRAS ─────────────────────────────────────────────────────────────────────
export const loadObras = () => listar("oe_obras", { orden: "created_at", asc: false });

// Todo lo de una obra de una vez.
export async function loadObraCompleta(obraId) {
  const f = { filtro: { obra_id: obraId } };
  const [items, diarios, subcontratos, pedidos, gastos, ordenes, actas, rfi, reuniones, sst, personal, compras] = await Promise.all([
    listar("oe_obra_items", { ...f, orden: "orden" }),
    listar("oe_diarios", { ...f, orden: "fecha", asc: false }),
    listar("oe_subcontratos", f),
    listar("oe_pedidos", { ...f, asc: false }),
    listar("oe_gastos", { ...f, orden: "fecha", asc: false }),
    listar("oe_ordenes_cambio", { ...f, orden: "numero" }),
    listar("oe_actas_cobro", { ...f, orden: "numero" }),
    listar("oe_rfi", { ...f, orden: "numero" }),
    listar("oe_actas_reunion", { ...f, orden: "fecha", asc: false }),
    listar("oe_sst", { ...f, orden: "fecha", asc: false }),
    listar("oe_personal", { ...f, orden: "nombre" }),
    listar("oe_ordenes_compra", { ...f, orden: "numero" }),
  ]);
  return { items, diarios, subcontratos, pedidos, gastos, ordenes, actas, rfi, reuniones, sst, personal, compras };
}

// Datos de todas las obras activas, para el panel y las alertas.
export async function loadResumenObras() {
  const obras = await loadObras();
  if (!obras) return null;
  const ids = obras.map((o) => o.id);
  if (!ids.length) return { obras, porObra: {} };
  const f = { filtro: { obra_id: ids }, orden: null };
  const [items, diarios, subcontratos, pedidos, gastos, actas, rfi, reuniones, personal, compras] = await Promise.all(
    ["oe_obra_items", "oe_diarios", "oe_subcontratos", "oe_pedidos", "oe_gastos", "oe_actas_cobro", "oe_rfi", "oe_actas_reunion", "oe_personal", "oe_ordenes_compra"].map((t) => listar(t, f)));
  const porObra = Object.fromEntries(ids.map((id) => [id, {}]));
  const repartir = (clave, filas) => (filas || []).forEach((x) => { (porObra[x.obra_id][clave] = porObra[x.obra_id][clave] || []).push(x); });
  repartir("items", items); repartir("diarios", diarios); repartir("subcontratos", subcontratos); repartir("pedidos", pedidos);
  repartir("gastos", gastos); repartir("actas", actas); repartir("rfi", rfi); repartir("reuniones", reuniones); repartir("personal", personal); repartir("compras", compras);
  return { obras, porObra };
}

// ── MI CASA CON SYD ───────────────────────────────────────────────────────────
// Casas que SYD construye a sus clientes de lotes; el pago se sigue por casa.
export async function loadCasas() {
  const [casas, pagos] = await Promise.all([listar("oe_casas", { orden: "created_at" }), listar("oe_casa_pagos", { orden: "fecha" })]);
  if (!casas) return null;
  const porCasa = Object.fromEntries(casas.map((c) => [c.id, []]));
  (pagos || []).forEach((p) => porCasa[p.casa_id]?.push(p));
  return { casas, porCasa };
}

// ── ÓRDENES DE COMPRA ─────────────────────────────────────────────────────────
// "Enviar al cliente": la base genera el enlace único (vence en 30 días).
export async function enviarOC(id) {
  const { data, error } = await supabase.rpc("oe_oc_enviar", { p_id: id });
  if (error) { aviso("Error enviando la orden de compra:", error); return null; }
  return data;
}
export const enlaceOC = (token) => `${window.location.origin}/?oc=${token}`;

// ── ASISTENTE (IA) ────────────────────────────────────────────────────────────
// Si la función con Claude está configurada, la usa; si no, devuelve null y la
// pantalla usa la propuesta por palabras clave.
export async function asistenteIA(modo, texto, catalogo) {
  try {
    const { data, error } = await supabase.functions.invoke("oe-asistente", { body: { modo, texto, catalogo } });
    if (error || !data?.ok) return null;
    return data.resultado;
  } catch { return null; }
}
