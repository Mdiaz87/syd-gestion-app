import { supabase } from "../supabase.js";

// Acceso a datos del módulo "Obras externas". Todas las tablas oe_* tienen la
// misma regla: las ven y editan Ingenieros y Directivos (puede_obras_externas()).

const aviso = (contexto, error) => { console.error(contexto, error); alert(`⚠️ ${error.message || error}`); };

// Lee todas las filas (no solo las primeras 1.000 que entrega Supabase): pide
// de a 1.000 y, si el filtro trae una lista larga de ids, la parte en lotes.
// Devuelve null si algo falla, para que la pantalla no muestre listas vacías
// como si no hubiera datos.
const PAGINA = 1000, LOTE_IDS = 150;
export async function listar(tabla, { filtro = {}, orden = "created_at", asc = true } = {}) {
  const lista = Object.entries(filtro).find(([, v]) => Array.isArray(v));
  if (lista && !lista[1].length) return [];
  const lotes = lista ? Array.from({ length: Math.ceil(lista[1].length / LOTE_IDS) }, (_, i) => lista[1].slice(i * LOTE_IDS, (i + 1) * LOTE_IDS)) : [null];
  const out = [];
  for (const lote of lotes) {
    for (let desde = 0; ; desde += PAGINA) {
      let q = supabase.from(tabla).select("*");
      Object.entries(filtro).forEach(([k, v]) => { q = Array.isArray(v) ? q.in(k, lista && k === lista[0] ? lote : v) : q.eq(k, v); });
      if (orden) q = q.order(orden, { ascending: asc });
      q = q.order("id", { ascending: true }).range(desde, desde + PAGINA - 1);
      const { data, error } = await q;
      if (error) { console.error(`Error cargando ${tabla}:`, error); return null; }
      out.push(...(data || []));
      if (!data || data.length < PAGINA) break;
    }
  }
  // Con varios lotes, se vuelve a ordenar el total.
  if (orden && lotes.length > 1) out.sort((a, b) => { const x = a[orden] ?? "", y = b[orden] ?? ""; return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); });
  return out;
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
// Primero inserta las nuevas y solo si quedaron guardadas borra las viejas:
// si algo falla, el padre nunca queda vacío (queda como estaba).
async function reemplazarFilas(tabla, campoPadre, padreId, limpias) {
  const { data: viejas, error: e0 } = await supabase.from(tabla).select("id").eq(campoPadre, padreId);
  if (e0) { aviso(`Error actualizando ${tabla}:`, e0); return false; }
  let nuevas = [];
  if (limpias.length) {
    const { data, error } = await supabase.from(tabla).insert(limpias).select("id");
    if (error) { aviso(`Error guardando ${tabla} (no se cambió nada):`, error); return false; }
    nuevas = (data || []).map((x) => x.id);
  }
  const ids = (viejas || []).map((x) => x.id);
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    const { error } = await supabase.from(tabla).delete().in("id", ids.slice(i, i + LOTE_IDS));
    if (error) {
      // Deshace lo insertado para no dejar las filas repetidas.
      if (nuevas.length) await supabase.from(tabla).delete().in("id", nuevas);
      aviso(`Error actualizando ${tabla}:`, error);
      return false;
    }
  }
  return true;
}
export async function reemplazarHijos(tabla, campoPadre, padreId, filas) {
  return reemplazarFilas(tabla, campoPadre, padreId, filas.map(({ id, ...f }, i) => ({ ...f, [campoPadre]: padreId, orden: i })));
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
  return reemplazarFilas("oe_catalogo_apu", "catalogo_id", catalogoId, filas.map(({ id, ...f }) => ({ ...f, catalogo_id: catalogoId })));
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
  if (!(await reemplazarHijos("oe_cotizacion_items", "cotizacion_id", nueva.id, items.map(({ cotizacion_id, ...x }) => x)))) {
    await supabase.from("oe_cotizaciones").delete().eq("id", nueva.id);  // no dejar una versión vacía
    return null;
  }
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
  // Si alguna tabla no cargó, los totales quedan incompletos: la pantalla lo avisa.
  const incompleto = [items, diarios, subcontratos, pedidos, gastos, actas, rfi, reuniones, personal, compras].some((x) => x == null);
  const porObra = Object.fromEntries(ids.map((id) => [id, {}]));
  const repartir = (clave, filas) => (filas || []).forEach((x) => { (porObra[x.obra_id][clave] = porObra[x.obra_id][clave] || []).push(x); });
  repartir("items", items); repartir("diarios", diarios); repartir("subcontratos", subcontratos); repartir("pedidos", pedidos);
  repartir("gastos", gastos); repartir("actas", actas); repartir("rfi", rfi); repartir("reuniones", reuniones); repartir("personal", personal); repartir("compras", compras);
  return { obras, porObra, incompleto };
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

// Obra ya creada para una casa (para no duplicarla si se reintenta "Crear la obra").
export async function obraDeCasa(casa, nombre) {
  if (casa.obra_id) return { id: casa.obra_id };
  const { data, error } = await supabase.from("oe_obras").select("*").eq("nombre", nombre).order("created_at", { ascending: true }).limit(1);
  if (error) { aviso("Error buscando la obra de la casa:", error); return undefined; }
  return data?.[0] || null;
}

// La casa pasa a "En construcción" cuando su obra arranca (con OC aprobada).
export async function casaEnConstruccion(obraId) {
  const { error } = await supabase.from("oe_casas").update({ estado: "construccion" }).eq("obra_id", obraId).eq("estado", "aprobada");
  if (error) { aviso("La obra quedó iniciada, pero no se pudo pasar la casa a construcción:", error); return false; }
  return true;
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
