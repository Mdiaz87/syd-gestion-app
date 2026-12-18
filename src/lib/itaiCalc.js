// Cálculos del módulo ITAI Equipos (mismas reglas del artefacto v4, más la
// tarifa por hora de máquina y las alertas de documentos).

export const MATERIALES = ["Arena", "Triturado", "Piedra", "Zahorra", "Polvillo", "China", "Descapote", "Abono", "Interno"];
export const TIPOS_MANT = ["Cambio de aceite", "Cambio de filtros", "Revisión de frenos", "Mantenimiento preventivo", "Reparación correctiva", "Cambio de llantas", "Otro"];
export const TIPOS_MANT_CARRO = ["Cambio de aceite", "Cambio de pastillas", "Cambio de llantas", "Revisión técnico-mecánica", "Seguro", "Reparación", "Otro"];
export const TIPOS_EVID = ["Novedad", "Observación del día", "Daño o falla", "Incidente", "Remisión", "Otro"];

export const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export function calcHoras(a, b) {
  if (!a || !b) return 0;
  const [h1, m1] = a.split(":").map(Number), [h2, m2] = b.split(":").map(Number);
  let min = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (min < 0) min += 24 * 60; // turno de noche: termina al día siguiente (ej. 18:00 a 02:00 = 8 h)
  return min / 60;
}

// Filtro de periodo: "YYYY-MM" (mes) o { desde, hasta } (fechas YYYY-MM-DD).
export function enPeriodo(fecha, periodo) {
  if (!fecha) return false;
  if (typeof periodo === "string") return fecha.slice(0, 7) === periodo;
  return fecha >= periodo.desde && fecha <= periodo.hasta;
}

// Periodo del arqueo del carro: semanal (domingo a hoy), quincenal (1–15 o
// 16–fin de mes; por defecto la quincena en la que va hoy) o mensual.
export function periodoArqueo(tipo, mes, hoy, mitad) {
  if (tipo === "semanal") {
    const d = new Date(hoy + "T12:00:00"); d.setDate(d.getDate() - d.getDay());
    return { desde: d.toISOString().slice(0, 10), hasta: hoy };
  }
  if (tipo === "quincenal") {
    const m = mitad || (hoy.slice(0, 7) === mes && Number(hoy.slice(8, 10)) > 15 ? 2 : 1);
    if (m === 1) return { desde: `${mes}-01`, hasta: `${mes}-15` };
    const [y, mm] = mes.split("-").map(Number);
    const ultimo = new Date(Date.UTC(y, mm, 0)).getUTCDate();
    return { desde: `${mes}-16`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
  }
  return mes;
}

export function gananciasEquipo(eq, registros, config, periodo) {
  const de = t => registros.filter(r => r.tipo === t && r.equipo_id === eq.id && enPeriodo(r.fecha, periodo));
  const viajes = de("viaje"), jornadas = de("jornada");
  const tarifas = config.tarifas_material || {};
  const horas = jornadas.reduce((a, j) => a + calcHoras(j.datos?.horaInicio, j.datos?.horaFin), 0);
  const facturado = eq.tipo === "volqueta"
    ? viajes.reduce((a, v) => a + num(tarifas[v.datos?.material]), 0)
    : horas * num(eq.tarifa_hora);
  const dias = new Set(viajes.map(v => v.fecha)).size;
  const costoCond = eq.tipo === "volqueta" ? dias * num(config.pago_dia_conductor) : 0;
  const costoOp = eq.tipo === "maquinaria" ? horas * num(eq.pago_hora_operador) : 0;
  const costoComb = de("combustible").reduce((a, r) => a + num(r.costo), 0);
  const costoMant = de("mantenimiento").filter(m => (m.datos?.estado || "Ejecutado") === "Ejecutado").reduce((a, r) => a + num(r.costo), 0);
  const costoImp = de("imprevisto").reduce((a, r) => a + num(r.costo), 0);
  const totalCostos = costoCond + costoOp + costoComb + costoMant + costoImp;
  return { eq, facturado, costoCond, costoOp, costoComb, costoMant, costoImp, totalCostos, utilidad: facturado - totalCostos, viajes: viajes.length, horas };
}

// Totales por socio: suma la utilidad de cada equipo por su porcentaje.
export function totalesPorSocio(ganancias, sociedades) {
  const acc = {};
  for (const g of ganancias) for (const s of sociedades.filter(x => x.equipo_id === g.eq.id)) {
    acc[s.socio_nombre] = (acc[s.socio_nombre] || 0) + g.utilidad * num(s.pct) / 100;
  }
  return acc;
}

export function arqueoCarro(carro, registros, periodo) {
  const de = t => registros.filter(r => r.tipo === t && r.equipo_id === carro.id && enPeriodo(r.fecha, periodo));
  const diasReg = de("dia_carro");
  const dias = diasReg.length;
  const cobrado = diasReg.reduce((a, t) => a + num(t.datos?.montoPagado), 0);
  const esperado = dias * num(carro.tarifa_diaria);
  const gastos = de("mantenimiento").filter(m => (m.datos?.estado || "Ejecutado") === "Ejecutado").reduce((a, r) => a + num(r.costo), 0)
    + de("imprevisto").reduce((a, r) => a + num(r.costo), 0);
  return { dias, cobrado, esperado, porCobrar: esperado - cobrado, gastos, utilidad: cobrado - gastos };
}

const diasEntre = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);

// Alertas: documentos vencidos o por vencer (30 días) y mantenimientos
// pendientes o programados con fecha próxima (15 días) o pasada.
export function alertasItai(equipos, registros, hoy) {
  const out = [];
  for (const e of equipos) {
    for (const [campo, nombre] of [["soat_vence", "SOAT"], ["tecno_vence", "Tecnomecánica"], ["seguro_vence", "Seguro"]]) {
      if (!e[campo]) continue;
      const d = diasEntre(hoy, e[campo]);
      if (d < 0) out.push({ nivel: "alta", equipo: e.nombre, texto: `${nombre} vencido hace ${-d} día(s)` });
      else if (d <= 30) out.push({ nivel: "media", equipo: e.nombre, texto: `${nombre} vence en ${d} día(s) (${e[campo]})` });
    }
  }
  for (const m of registros.filter(r => r.tipo === "mantenimiento")) {
    const eq = equipos.find(e => e.id === m.equipo_id);
    if (!eq) continue;
    const estado = m.datos?.estado || "Ejecutado";
    const prox = m.datos?.proximaFecha;
    if (estado !== "Ejecutado") out.push({ nivel: "media", equipo: eq.nombre, texto: `${m.datos?.tipo || "Mantenimiento"} ${estado.toLowerCase()}${prox ? ` → ${prox}` : ""}` });
    else if (prox && diasEntre(hoy, prox) <= 15) {
      // Solo si no hay uno más reciente del mismo tipo en el mismo equipo.
      const posterior = registros.some(r => r.tipo === "mantenimiento" && r.equipo_id === m.equipo_id && r.datos?.tipo === m.datos?.tipo && r.fecha > m.fecha);
      if (!posterior) {
        const d = diasEntre(hoy, prox);
        out.push({ nivel: d < 0 ? "alta" : "media", equipo: eq.nombre, texto: `${m.datos?.tipo} ${d < 0 ? `atrasado ${-d} día(s)` : `toca en ${d} día(s)`} (${prox})` });
      }
    }
  }
  return out.sort((a, b) => (a.nivel === "alta" ? 0 : 1) - (b.nivel === "alta" ? 0 : 1));
}
