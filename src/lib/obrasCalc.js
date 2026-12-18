// Cálculos del módulo "Obras externas" (sin dependencias: lo usan la app y las pruebas).

const n = (v) => (v === "" || v == null ? 0 : +v || 0);
const r0 = (v) => Math.round(v);

// ── FECHAS EN HORA DE COLOMBIA ────────────────────────────────────────────────
// Colombia es UTC−5 todo el año (sin horario de verano). Un timestamp guardado
// en UTC después de las 7 p. m. ya es el día siguiente en UTC: para mostrarlo o
// agruparlo hay que pasarlo a la fecha de Bogotá.
const OFFSET_CO = 5 * 3600_000;
export const hoyCO = (ahora = Date.now()) => new Date(+ahora - OFFSET_CO).toISOString().slice(0, 10);
// "AAAA-MM-DD" se deja igual; un timestamp (con hora) se pasa a la fecha de Bogotá.
export function fechaCO(v) {
  if (v == null || v === "") return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  return Number.isFinite(t) ? hoyCO(t) : s.slice(0, 10);
}
// Suma días o meses a una fecha "AAAA-MM-DD" (en UTC, sin depender de la zona del navegador).
export const addDias = (iso, d) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
// Meses conservando el día de la fecha original; si el mes no tiene ese día,
// queda en su último día (31-ene → 28-feb → 31-mar → 30-abr).
export function addMeses(iso, m) {
  const [y, mo, d] = String(iso).slice(0, 10).split("-").map(Number);
  const x = new Date(Date.UTC(y, mo - 1 + m, 1));
  const ultimo = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(d, ultimo));
  return x.toISOString().slice(0, 10);
}

// ── COTIZACIÓN ────────────────────────────────────────────────────────────────
// Costo directo por unidad según la modalidad: solo mano de obra o todo costo.
export const costoUnitario = (item, modalidad) =>
  modalidad === "mano_obra" ? n(item.costo_mo) : n(item.costo_mo) + n(item.costo_material);

// Precio unitario de venta: con AIU es el costo directo (el AIU va al final);
// con precio final, el costo más administración + imprevistos + utilidad.
export const margenPct = (p) => n(p.admin_pct) + n(p.imprev_pct) + n(p.util_pct);
export const precioVenta = (item, p) => {
  const c = costoUnitario(item, p.modalidad);
  return p.forma_precio === "final" ? r0(c * (1 + margenPct(p) / 100)) : c;
};

// Totales a partir de la base (Σ cantidad × precio unitario de venta).
// AIU: A, I y U sobre la base, IVA solo sobre la utilidad.
// Precio final: IVA sobre toda la base.
export function totalesSobreBase(base, p) {
  if (p.forma_precio === "final") {
    const iva = r0(base * n(p.iva_pct) / 100);
    return { base: r0(base), admin: 0, imprev: 0, util: 0, iva, total: r0(base) + iva };
  }
  const admin = r0(base * n(p.admin_pct) / 100);
  const imprev = r0(base * n(p.imprev_pct) / 100);
  const util = r0(base * n(p.util_pct) / 100);
  const iva = r0(util * n(p.iva_pct) / 100);
  return { base: r0(base), admin, imprev, util, iva, total: r0(base) + admin + imprev + util + iva };
}

export function totalesCotizacion(cot, items) {
  const filas = items.map((it) => {
    const pu = precioVenta(it, cot);
    const costo = costoUnitario(it, cot.modalidad);
    return { ...it, pu, costo, valor: r0(n(it.cantidad) * pu), costoTotal: r0(n(it.cantidad) * costo) };
  });
  const directo = filas.reduce((s, f) => s + f.costoTotal, 0);
  const base = filas.reduce((s, f) => s + f.valor, 0);
  const t = totalesSobreBase(base, cot);
  const porCapitulo = [];
  filas.forEach((f) => {
    const cap = f.capitulo || "General";
    let c = porCapitulo.find((x) => x.capitulo === cap);
    if (!c) porCapitulo.push((c = { capitulo: cap, filas: [], valor: 0 }));
    c.filas.push(f); c.valor += f.valor;
  });
  // Margen para SYD antes de impuestos: lo que se cobra menos el costo directo.
  const margen = t.total - t.iva - directo;
  return { ...t, directo, filas, porCapitulo, margen, margenPct: t.total - t.iva ? (margen / (t.total - t.iva)) * 100 : 0 };
}

// Ítems de la obra a partir de la cotización ganada.
export const itemsParaObra = (cot, items) =>
  items.map((it, i) => ({
    orden: i, capitulo: it.capitulo || null, descripcion: it.descripcion, unidad: it.unidad,
    cantidad: n(it.cantidad), precio_unitario: precioVenta(it, cot), costo_unitario: costoUnitario(it, cot.modalidad),
  }));

// ── OBRA ──────────────────────────────────────────────────────────────────────
export const baseItems = (items) => items.reduce((s, it) => s + n(it.cantidad) * n(it.precio_unitario), 0);
export const valorContrato = (obra, items) => totalesSobreBase(baseItems(items), obra).total;
export const valorAnticipo = (obra, items) => r0(valorContrato(obra, items) * n(obra.anticipo_pct) / 100);

// Cantidad ejecutada por ítem según los diarios de obra.
export function ejecutadoPorItem(diarios) {
  const e = {};
  diarios.forEach((d) => (d.actividades || []).forEach((a) => { if (a.item_id) e[a.item_id] = (e[a.item_id] || 0) + n(a.cantidad); }));
  return e;
}
// Cantidad cobrada por ítem en actas (sin contar la que se está editando ni
// las que siguen en borrador: esas todavía no se le han cobrado al cliente).
// (incluirBorradores sirve para proponer la siguiente acta sin repetir lo que ya está en otro borrador).
export function cobradoPorItem(actas, excluirId = null, incluirBorradores = false) {
  const c = {};
  actas.filter((a) => a.id !== excluirId && (incluirBorradores || a.estado !== "borrador")).forEach((a) => (a.items || []).forEach((x) => { if (x.item_id) c[x.item_id] = (c[x.item_id] || 0) + n(x.cantidad); }));
  return c;
}

const dias = (a, b) => (new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000;
// % que debería llevar un ítem hoy según sus fechas (lineal).
export function programadoPct(item, hoy) {
  if (!item.fecha_inicio || !item.fecha_fin) return null;
  if (hoy < item.fecha_inicio) return 0;
  if (hoy >= item.fecha_fin) return 100;
  const total = dias(item.fecha_inicio, item.fecha_fin) + 1;
  return Math.min(100, ((dias(item.fecha_inicio, hoy) + 1) / total) * 100);
}

// Avance físico y programado de la obra, ponderado por el valor de cada ítem.
export function avanceObra(items, diarios, hoy) {
  const ej = ejecutadoPorItem(diarios);
  let valorTotal = 0, valorEj = 0, valorProg = 0, conFechas = 0;
  const filas = items.map((it) => {
    const valor = n(it.cantidad) * n(it.precio_unitario);
    const ejecutado = ej[it.id] || 0;
    const pct = n(it.cantidad) ? Math.min(100, (ejecutado / n(it.cantidad)) * 100) : 0;
    const prog = programadoPct(it, hoy);
    valorTotal += valor; valorEj += (valor * pct) / 100;
    if (prog != null) { valorProg += (valor * prog) / 100; conFechas++; }
    return { ...it, ejecutado, pct, prog, atrasado: prog != null && prog - pct >= 10 };
  });
  return {
    filas,
    fisico: valorTotal ? (valorEj / valorTotal) * 100 : 0,
    programado: valorTotal && conFechas ? (valorProg / valorTotal) * 100 : null,
  };
}

// Acta de cobro: lo ejecutado en el corte × precio, con AIU/IVA, menos la
// amortización del anticipo (proporcional, sin pasarse de lo recibido) y la
// retención de garantía.
// Se cobra al precio que el cliente aprobó en sus órdenes de compra (copia del
// precio en cada línea de la OC); si la actividad no tiene OC aprobada, al del
// presupuesto. Las actas previas en borrador no cuentan como amortizadas.
export function calcularActa(obra, items, cantidades, actasPrevias, compras = []) {
  const pu = preciosParaCobro(items, compras);
  const base = cantidades.reduce((s, x) => s + n(x.cantidad) * (pu[x.item_id] || 0), 0);
  const t = totalesSobreBase(base, obra);
  const anticipo = obra.anticipo_recibido_at ? valorAnticipo(obra, items) : 0;
  const yaAmortizado = actasPrevias.filter((a) => a.estado !== "borrador").reduce((s, a) => s + n(a.amortizacion), 0);
  const amortizacion = Math.max(0, Math.min(r0(t.total * n(obra.anticipo_pct) / 100), anticipo - yaAmortizado));
  const retencion = r0(t.total * n(obra.retencion_pct) / 100);
  return { ...t, amortizacion, retencion, neto: t.total - amortizacion - retencion };
}

// Plata de la obra: contrato, cobrado, pagado por el cliente, gastado y utilidad.
export function finanzasObra(obra, items, gastos, actas) {
  const contrato = valorContrato(obra, items);
  const t = totalesSobreBase(baseItems(items), obra);
  const costoPresupuestado = r0(items.reduce((s, it) => s + n(it.cantidad) * n(it.costo_unitario), 0));
  const gastado = r0(gastos.reduce((s, g) => s + n(g.valor), 0));
  const actasValidas = actas.filter((a) => a.estado !== "borrador");
  const cobrado = actasValidas.reduce((s, a) => s + n(a.total), 0);
  const pagado = actas.filter((a) => a.estado === "pagada").reduce((s, a) => s + n(a.neto), 0)
    + (obra.anticipo_recibido_at ? valorAnticipo(obra, items) : 0);
  const retenido = actasValidas.reduce((s, a) => s + n(a.retencion), 0);
  const cobradoSinPagar = actas.filter((a) => ["enviada", "aprobada"].includes(a.estado)).reduce((s, a) => s + n(a.neto), 0);
  const ingresoSinIva = contrato - t.iva;
  const porItem = {};
  gastos.forEach((g) => { if (g.item_id) porItem[g.item_id] = (porItem[g.item_id] || 0) + n(g.valor); });
  const porTipo = {};
  gastos.forEach((g) => { porTipo[g.tipo] = (porTipo[g.tipo] || 0) + n(g.valor); });
  return {
    contrato, iva: t.iva, ingresoSinIva, costoPresupuestado, gastado, cobrado, pagado, retenido, cobradoSinPagar,
    porCobrar: contrato - cobrado,
    utilidadPresupuestada: ingresoSinIva - costoPresupuestado,
    // Proyección: si el gasto sigue al ritmo del presupuesto, lo que falta cuesta lo presupuestado pendiente.
    utilidadActual: ingresoSinIva - gastado,
    gastoPorItem: porItem, gastoPorTipo: porTipo,
  };
}

// ── ALERTAS ───────────────────────────────────────────────────────────────────
const sumarDias = addDias;
const mesAnterior = (hoy) => { const [y, m] = hoy.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

// ── ÓRDENES DE COMPRA DEL CLIENTE ─────────────────────────────────────────────
// Sin una OC aprobada por el cliente no se trabaja (lo hace cumplir la base de
// datos). Cantidad autorizada por actividad = suma de las OC aprobadas.
export function autorizadoPorItem(compras = []) {
  const a = {};
  compras.filter((o) => o.estado === "aprobada").forEach((o) => (o.items || []).forEach((x) => { a[x.item_id] = (a[x.item_id] || 0) + n(x.cantidad); }));
  return a;
}
export const tieneOC = (compras = []) => compras.some((o) => o.estado === "aprobada");

// Precio unitario aprobado por el cliente por actividad (promedio ponderado por
// cantidad si quedó en varias OC aprobadas con precios distintos).
export function precioAprobadoPorItem(compras = []) {
  const acum = {};
  compras.filter((o) => o.estado === "aprobada").forEach((o) => (o.items || []).forEach((x) => {
    if (!x.item_id || x.precio_unitario == null) return;
    const a = (acum[x.item_id] = acum[x.item_id] || { c: 0, v: 0, ultimo: n(x.precio_unitario) });
    a.c += n(x.cantidad); a.v += n(x.cantidad) * n(x.precio_unitario); a.ultimo = n(x.precio_unitario);
  }));
  return Object.fromEntries(Object.entries(acum).map(([id, a]) => [id, a.c ? a.v / a.c : a.ultimo]));
}
// Precio con el que se cobra cada actividad: el de la OC aprobada o, si no tiene, el del presupuesto.
export function preciosParaCobro(items, compras = []) {
  const ap = precioAprobadoPorItem(compras);
  return Object.fromEntries(items.map((it) => [it.id, ap[it.id] ?? n(it.precio_unitario)]));
}

// Lo que falta por cubrir con OC (cantidad del presupuesto menos lo que ya
// está en OC aprobadas o en trámite), para proponer la siguiente OC.
export function pendientePorOC(items, compras = []) {
  const cubierto = {};
  compras.filter((o) => ["borrador", "enviada", "aprobada"].includes(o.estado))
    .forEach((o) => (o.items || []).forEach((x) => { cubierto[x.item_id] = (cubierto[x.item_id] || 0) + n(x.cantidad); }));
  return items.map((it) => ({ item: it, cantidad: Math.max(0, Math.round((n(it.cantidad) - (cubierto[it.id] || 0)) * 100) / 100) })).filter((x) => x.cantidad > 0);
}

// Totales de una OC con las condiciones de la obra.
export function totalesOC(obra, lineas) {
  return totalesSobreBase(lineas.reduce((s, x) => s + n(x.cantidad) * n(x.precio_unitario), 0), obra);
}

export function alertasObra(obra, ctx, hoy) {
  const a = [];
  const { items = [], diarios = [], rfi = [], subcontratos = [], personal = [], reuniones = [], pedidos = [], actas = [], gastos = [], compras = [] } = ctx;
  const enviadas = compras.filter((o) => o.estado === "enviada");
  if (!tieneOC(compras) && !["terminada", "liquidada"].includes(obra.estado)) {
    a.push({ nivel: "alta", tipo: "oc", texto: enviadas.length ? `Orden de compra enviada al cliente, sin aprobar: no se puede trabajar` : "Sin orden de compra aprobada por el cliente: no se puede trabajar" });
  }
  const aut = autorizadoPorItem(compras);
  const sinOC = items.filter((it) => n(it.cantidad) > (aut[it.id] || 0) + 1e-9);
  if (tieneOC(compras) && sinOC.length) a.push({ nivel: "media", tipo: "oc", texto: `${sinOC.length} actividad(es) sin orden de compra por toda su cantidad: ${sinOC.slice(0, 3).map((x) => x.descripcion).join(", ")}${sinOC.length > 3 ? "…" : ""}` });
  if (!["en_ejecucion", "suspendida"].includes(obra.estado)) {
    if (obra.estado === "por_iniciar" && obra.fecha_inicio && obra.fecha_inicio < hoy) a.push({ nivel: "media", tipo: "inicio", texto: `Debía iniciar el ${obra.fecha_inicio} y sigue "por iniciar"` });
    return a;
  }
  rfi.filter((r) => r.estado === "abierta" && r.fecha_limite && r.fecha_limite < hoy)
    .forEach((r) => a.push({ nivel: "alta", tipo: "rfi", texto: `Consulta técnica #${r.numero} vencida (${r.fecha_limite}) sin respuesta` }));
  subcontratos.filter((s) => s.estado === "activo").forEach((s) => {
    if (!s.poliza_vence) a.push({ nivel: "media", tipo: "poliza", texto: `${s.subcontratista}: sin póliza registrada` });
    else if (s.poliza_vence < hoy) a.push({ nivel: "alta", tipo: "poliza", texto: `${s.subcontratista}: póliza vencida el ${s.poliza_vence}` });
    else if (s.poliza_vence <= sumarDias(hoy, 15)) a.push({ nivel: "media", tipo: "poliza", texto: `${s.subcontratista}: póliza vence el ${s.poliza_vence}` });
  });
  const mesExigido = mesAnterior(hoy);
  personal.filter((p) => p.activo).forEach((p) => {
    if (!p.arl_hasta || p.arl_hasta < hoy) a.push({ nivel: "alta", tipo: "arl", texto: `${p.nombre}: sin ARL vigente — no puede trabajar` });
    else if (!p.pila_mes || p.pila_mes < mesExigido) a.push({ nivel: "alta", tipo: "arl", texto: `${p.nombre}: seguridad social sin pagar desde ${p.pila_mes || "—"}` });
  });
  reuniones.forEach((r) => (r.compromisos || []).filter((c) => !c.hecho && c.fecha && c.fecha < hoy)
    .forEach((c) => a.push({ nivel: "media", tipo: "compromiso", texto: `Compromiso vencido (${c.fecha}): ${c.texto}${c.responsable ? ` — ${c.responsable}` : ""}` })));
  pedidos.filter((p) => p.estado === "solicitado").forEach((p) => a.push({ nivel: "media", tipo: "pedido", texto: `Pedido de ${p.material} esperando aprobación` }));
  const av = avanceObra(items, diarios, hoy);
  av.filas.filter((f) => f.atrasado).forEach((f) => a.push({ nivel: f.prog - f.pct >= 30 ? "alta" : "media", tipo: "atraso", texto: `${f.descripcion}: lleva ${f.pct.toFixed(0)}% y debería ir en ${f.prog.toFixed(0)}%` }));
  if (obra.fecha_fin && obra.fecha_fin < hoy && av.fisico < 100) a.push({ nivel: "alta", tipo: "atraso", texto: `La obra debía terminar el ${obra.fecha_fin} y va en ${av.fisico.toFixed(0)}%` });
  const ej = ejecutadoPorItem(diarios), cob = cobradoPorItem(actas);
  items.forEach((it) => { if ((cob[it.id] || 0) > (ej[it.id] || 0) + 1e-9) a.push({ nivel: "media", tipo: "cobro", texto: `${it.descripcion}: se cobró más (${cob[it.id]}) de lo ejecutado (${ej[it.id] || 0})` }); });
  const f = finanzasObra(obra, items, gastos, actas);
  items.forEach((it) => {
    const pres = n(it.cantidad) * n(it.costo_unitario), g = f.gastoPorItem[it.id] || 0;
    if (pres && g > pres) a.push({ nivel: "alta", tipo: "sobrecosto", texto: `${it.descripcion}: gastado ${Math.round(g / pres * 100)}% de su costo presupuestado` });
  });
  if (f.costoPresupuestado && f.gastado > f.costoPresupuestado) a.push({ nivel: "alta", tipo: "sobrecosto", texto: `La obra ya gastó más que todo su costo presupuestado` });
  if (!diarios.some((d) => d.fecha >= sumarDias(hoy, -3))) a.push({ nivel: "media", tipo: "diario", texto: "Sin diario de obra en los últimos 3 días" });
  return a;
}

// ── IMPORTAR DESDE EXCEL ──────────────────────────────────────────────────────
// Número en formato colombiano, de EE. UU./Excel o con símbolo:
// "$ 12.500", "1.250.000", "1.250.000,50", "1,250,000", "1,250,000.50",
// "12,500", "2,5", "2.5". Si hay punto y coma, el último es el decimal. Si hay
// un solo tipo de separador repetido, son miles. Un solo separador seguido de
// exactamente 3 dígitos (y sin un 0 solo adelante) también es de miles.
export function aNumero(txt) {
  let s = String(txt ?? "").replace(/[^\d.,-]/g, "");
  if (!/\d/.test(s)) return null;
  const neg = s.startsWith("-");
  s = s.replace(/-/g, "");
  const ultPunto = s.lastIndexOf("."), ultComa = s.lastIndexOf(",");
  if (ultPunto >= 0 && ultComa >= 0) {
    const dec = ultComa > ultPunto ? "," : ".";
    s = s.split(dec === "," ? "." : ",").join("").replace(dec, ".");
  } else if (ultPunto >= 0 || ultComa >= 0) {
    const partes = s.split(ultPunto >= 0 ? "." : ",");
    if (partes.length > 2) s = partes.join("");                                         // 1.250.000 / 1,250,000
    else if (partes[1].length === 3 && partes[0] !== "" && !/^0+$/.test(partes[0])) s = partes.join(""); // 12.500 / 12,500
    else s = partes.join(".");                                                         // 2,5 / 2.5 / 0,500
  }
  const v = parseFloat(s);
  return Number.isFinite(v) ? (neg ? -v : v) : null;
}

// Filas pegadas desde Excel (separadas por tabulador o punto y coma):
// Capítulo | Código | Descripción | Unidad | Mano de obra | Materiales
export function parsePegado(texto) {
  const filas = [], errores = [];
  String(texto || "").split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return;
    const c = linea.split(linea.includes("\t") ? "\t" : ";").map((x) => x.trim());
    if (i === 0 && /descrip/i.test(linea)) return; // encabezado
    const [capitulo, codigo, descripcion, unidad, mo, mat] = c;
    if (!descripcion) { errores.push(`Fila ${i + 1}: falta la descripción`); return; }
    const costo_mo = aNumero(mo), costo_material = aNumero(mat);
    if (costo_mo == null && costo_material == null) { errores.push(`Fila ${i + 1}: sin precios`); return; }
    filas.push({ capitulo: capitulo || "General", codigo: codigo || null, descripcion, unidad: unidad || "und", costo_mo: costo_mo || 0, costo_material: costo_material || 0 });
  });
  return { filas, errores };
}

// ── PROPONER ACTIVIDADES DESDE UNA DESCRIPCIÓN (sin IA) ───────────────────────
const sinTildes = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const raiz = (w) => w.replace(/(es|s)$/, "").slice(0, 5);
export function proponerDesdeTexto(texto, catalogo) {
  const palabras = new Set(sinTildes(texto).split(/[^a-zñ0-9]+/).filter((w) => w.length > 3).map(raiz));
  const area = (() => { const m = sinTildes(texto).match(/(\d+(?:[.,]\d+)?)\s*(?:x|por)\s*(\d+(?:[.,]\d+)?)/); return m ? aNumero(m[1]) * aNumero(m[2]) : null; })();
  return catalogo
    .filter((c) => c.activo !== false)
    .map((c) => {
      const claves = new Set(sinTildes(`${c.descripcion} ${c.palabras || ""}`).split(/[^a-zñ0-9]+/).filter((w) => w.length > 3).map(raiz));
      let puntos = 0; claves.forEach((k) => { if (palabras.has(k)) puntos++; });
      return { c, puntos };
    })
    .filter((x) => x.puntos >= 2)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, 12)
    .map(({ c }) => ({ catalogo: c, cantidad: area && c.unidad === "m²" ? Math.round(area * 100) / 100 : "" }));
}

// ── MI CASA CON SYD ───────────────────────────────────────────────────────────
// Casa financiada al 0%: la construcción arranca cuando el cliente paga el
// umbral_pct del valor total del contrato (lote + casa). Se calcula cuánto
// lleva, la mora (lo que debía haber pagado de la casa hasta hoy menos lo
// pagado) y cuándo llegará al umbral:
//   - según plan: si se pone al día y sigue el plan.
//   - a su ritmo: si sigue pagando una cuota por mes sin ponerse al día.
// La alerta sale 30 días antes de la fecha "a su ritmo".

export function estadoCasa(casa, pagos = [], hoy) {
  const plan = [...(casa.plan || [])].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const valorCasa = n(casa.valor_casa_actualizado) || n(casa.valor_casa);
  const totalContrato = n(casa.valor_lote) + valorCasa;
  const lote = n(casa.lote_pagado);
  const pagadoCasa = pagos.reduce((s, p) => s + n(p.valor), 0);
  const pagadoTotal = lote + pagadoCasa;
  const pctPagado = totalContrato ? pagadoTotal / totalContrato * 100 : 0;
  const umbral = n(casa.umbral_pct) || 56;
  const umbralValor = r0(totalContrato * umbral / 100);
  const faltaUmbral = Math.max(0, umbralValor - pagadoTotal);
  const vencidas = plan.filter((c) => c.fecha < hoy);
  const debidoHoy = vencidas.reduce((s, c) => s + n(c.valor), 0);
  const vencido = Math.max(0, r0(debidoHoy - pagadoCasa));
  // Cuotas vencidas sin cubrir, de la más reciente hacia atrás.
  let resto = vencido; const cuotasMora = [];
  for (let i = vencidas.length - 1; i >= 0 && resto > 1; i--) { cuotasMora.unshift(vencidas[i]); resto -= n(vencidas[i].valor); }
  const ultimoPago = pagos.map((p) => p.fecha).sort().pop() || null;
  const saldoCasa = Math.max(0, valorCasa - pagadoCasa);
  // Fecha según plan: primera cuota del plan en que lote + acumulado del plan llega al umbral.
  let acum = 0, fechaPlan = null;
  for (const c of plan) { acum += n(c.valor); if (lote + acum >= umbralValor - 1) { fechaPlan = c.fecha; break; } }
  // A su ritmo: lo pagado + las cuotas futuras, una por fecha.
  let fechaRitmo = faltaUmbral <= 0 ? hoy : null;
  if (!fechaRitmo) { let a = pagadoTotal; const mesUlt = ultimoPago ? ultimoPago.slice(0, 7) : ""; for (const c of plan.filter((c) => c.fecha >= hoy && c.fecha.slice(0, 7) > mesUlt)) { a += n(c.valor); if (a >= umbralValor - 1) { fechaRitmo = c.fecha; break; } } }
  const fechaAlerta = fechaRitmo && faltaUmbral > 0 ? addDias(fechaRitmo, -30) : null;
  const finConstruccion = fechaRitmo ? addMeses(fechaRitmo, n(casa.plazo_meses) || 6) : null;

  const alertas = [];
  const activa = ["recaudo", "lista"].includes(casa.estado);
  if (activa && faltaUmbral <= 0) alertas.push({ nivel: "alta", tipo: "inicio", texto: `Ya pagó el ${pctPagado.toFixed(1)}% del contrato (umbral ${umbral}%): aprobar el inicio de la construcción` });
  else if (activa && fechaAlerta && hoy >= fechaAlerta) alertas.push({ nivel: "alta", tipo: "inicio", texto: `Llegaría al ${umbral}% el ${fechaRitmo}: preparar el inicio de la construcción (diseño, presupuesto, licencia, cuadrilla)` });
  if (["recaudo", "lista", "aprobada", "construccion"].includes(casa.estado) && cuotasMora.length) {
    alertas.push(cuotasMora.length > 3
      ? { nivel: "alta", tipo: "mora", texto: `${cuotasMora.length} cuotas vencidas (${r0(vencido).toLocaleString("es-CO")}): más de 3, el contrato permite terminarlo por justa causa o recalcular` }
      : { nivel: "media", tipo: "mora", texto: `${cuotasMora.length} cuota(s) vencida(s) por ${r0(vencido).toLocaleString("es-CO")}` });
  }
  if (activa && casa.fecha_escritura && finConstruccion && finConstruccion > casa.fecha_escritura)
    alertas.push({ nivel: "media", tipo: "escritura", texto: `La escritura está pactada para el ${casa.fecha_escritura} y la casa terminaría hacia ${finConstruccion}: revisar la fecha con Jurídica` });
  if (casa.estado === "aprobada" && !casa.obra_id) alertas.push({ nivel: "media", tipo: "obra", texto: "Inicio aprobado: crear la obra en Obras externas" });
  return { totalContrato, valorCasa, pagadoCasa, pagadoTotal, pctPagado, umbral, umbralValor, faltaUmbral, debidoHoy, vencido, cuotasMora, ultimoPago, saldoCasa, fechaPlan, fechaRitmo, fechaAlerta, finConstruccion, alertas };
}

// Estado de cada cuota del plan: los pagos se aplican a la cuota más antigua.
export function planConEstado(plan = [], pagadoCasa = 0, hoy) {
  let acumPlan = 0;
  return [...plan].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).map((c, i) => {
    const antes = acumPlan; acumPlan += n(c.valor);
    const cubierto = Math.max(0, Math.min(n(c.valor), pagadoCasa - antes));
    const estado = cubierto >= n(c.valor) - 1 ? "pagada" : c.fecha < hoy ? "vencida" : cubierto > 0 ? "parcial" : "pendiente";
    return { ...c, n: c.n ?? i + 1, acumulado: acumPlan, cubierto, estado };
  });
}

// Genera cuotas mensuales iguales (la última ajusta el redondeo si se da el total).
export function generarCuotas({ cantidad, valor, desde, concepto = "Cuota", total = null, numeroInicial = 1 }) {
  const out = [];
  for (let i = 0; i < cantidad; i++) {
    out.push({ n: numeroInicial + i, concepto: `${concepto} ${numeroInicial + i}`, fecha: addMeses(desde, i), valor: r0(valor) });
  }
  if (total != null && out.length) out[out.length - 1].valor = r0(total - r0(valor) * (cantidad - 1));
  return out;
}
