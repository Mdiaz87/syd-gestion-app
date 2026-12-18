import assert from "node:assert/strict";
import { calcHoras, gananciasEquipo, totalesPorSocio, arqueoCarro, periodoArqueo, alertasItai } from "../src/lib/itaiCalc.js";

const volq = { id: "uaa919", tipo: "volqueta", nombre: "UAA 919" };
const maq = { id: "mini", tipo: "maquinaria", nombre: "Mini", tarifa_hora: 100000, pago_hora_operador: 20000 };
const config = { tarifas_material: { Arena: 300000, Interno: 50000 }, pago_dia_conductor: 100000 };
const R = (tipo, equipo_id, fecha, datos = {}, costo = 0) => ({ tipo, equipo_id, fecha, datos, costo });
const regs = [
  R("viaje", "uaa919", "2026-12-01", { material: "Arena" }),
  R("viaje", "uaa919", "2026-12-01", { material: "Interno" }),
  R("viaje", "uaa919", "2026-12-02", { material: "Arena" }),
  R("viaje", "uaa919", "2026-11-30", { material: "Arena" }),          // otro mes
  R("combustible", "uaa919", "2026-12-02", {}, 200000),
  R("mantenimiento", "uaa919", "2026-12-03", { estado: "Programado" }, 999999), // no cuenta
  R("mantenimiento", "uaa919", "2026-12-03", { estado: "Ejecutado" }, 50000),
  R("imprevisto", "uaa919", "2026-12-04", {}, 10000),
  R("jornada", "mini", "2026-12-01", { horaInicio: "07:00", horaFin: "12:30" }),
];
assert.equal(calcHoras("07:00", "12:30"), 5.5);
const g = gananciasEquipo(volq, regs, config, "2026-12");
assert.equal(g.facturado, 650000);
assert.equal(g.costoCond, 200000);       // 2 días trabajados
assert.equal(g.totalCostos, 200000 + 200000 + 50000 + 10000);
assert.equal(g.utilidad, 650000 - 460000);
const gm = gananciasEquipo(maq, regs, config, "2026-12");
assert.equal(gm.facturado, 550000);
assert.equal(gm.costoOp, 110000);
const soc = totalesPorSocio([g], [{ equipo_id: "uaa919", socio_nombre: "Miguel", pct: 40 }, { equipo_id: "uaa919", socio_nombre: "Iván", pct: 20 }]);
assert.equal(soc.Miguel, 190000 * 0.4);
assert.equal(soc["Iván"], 190000 * 0.2);
const carro = { id: "c", tarifa_diaria: 100000 };
const a = arqueoCarro(carro, [R("dia_carro", "c", "2026-12-01", { montoPagado: 100000 }), R("dia_carro", "c", "2026-12-20", { montoPagado: 50000 }), R("imprevisto", "c", "2026-12-05", {}, 30000)], periodoArqueo("quincenal", "2026-12", "2026-12-17", 1));
assert.deepEqual([a.dias, a.cobrado, a.esperado, a.gastos, a.utilidad], [1, 100000, 100000, 30000, 70000]);
const al = alertasItai([{ id: "x", nombre: "HTJ", soat_vence: "2026-12-10", tecno_vence: "2027-01-05" }], [], "2026-12-17");
assert.equal(al.length, 2);
assert.equal(al[0].nivel, "alta");
// Auditoría 17-dic: turno de noche y segunda quincena.
assert.equal(calcHoras("18:00", "02:00"), 8);
assert.deepEqual(periodoArqueo("quincenal", "2026-12", "2026-12-17"), { desde: "2026-12-16", hasta: "2026-12-31" });
assert.deepEqual(periodoArqueo("quincenal", "2027-02", "2026-12-17", 2), { desde: "2027-02-16", hasta: "2027-02-28" });
const a2 = arqueoCarro(carro, [R("dia_carro", "c", "2026-12-20", { montoPagado: 50000 })], periodoArqueo("quincenal", "2026-12", "2026-12-17"));
assert.equal(a2.dias, 1);
console.log("itai ok");
