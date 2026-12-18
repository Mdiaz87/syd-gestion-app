import assert from "node:assert";
import * as H from "../src/lib/helpers.js";

// ── esc ──
assert.equal(H.esc(`<img src=x onerror="alert(1)">'&`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;");
assert.equal(H.esc(null), ""); assert.equal(H.esc(0), "0");

// ── parseNumeroCO ──
const casos = [
  ["$ 2.500.000,00", 2500000], ["2.500.000", 2500000], ["1.234.567", 1234567], ["1.234.567,89", 1234567.89],
  ["2,5", 2.5], ["1500", 1500], ["1.500", 1500], ["1,250,000", 1250000], ["1,250,000.50", 1250000.5],
  ["2.5", 2.5], ["0.500", 0.5], ["1,250", 1.25], [" 350 000 ", 350000], ["COP 12.000", 12000], ["-1.500", -1500],
  [",5", 0.5], [12.5, 12.5],
];
for (const [e, v] of casos) assert.equal(H.parseNumeroCO(e), v, `parseNumeroCO(${JSON.stringify(e)})`);
for (const e of ["", "  ", null, undefined, "abc", "1.2.3,4,5", "$", "."]) assert.equal(H.parseNumeroCO(e), null, `inválido ${JSON.stringify(e)}`);
assert.equal(H.numCO("2,5"), 2.5); assert.equal(H.numCO(""), 0);

// ── hoyCO: 1-dic 00:30 UTC = 30-nov 7:30 p.m. en Colombia ──
assert.equal(H.hoyCO(new Date("2026-12-01T00:30:00Z")), "2026-11-30");
assert.equal(H.hoyCO(new Date("2026-12-01T05:00:00Z")), "2026-12-01");

// ── periodos del informe de Ingeniero ──
assert.equal(H.periodoInforme({ mes: "Diciembre 2026" }), "2026-12");
assert.equal(H.periodoInforme({ mes: "septiembre 2026" }), "2026-09");
assert.equal(H.periodoInforme({ date: "2026-11-30" }), "2026-11");
assert.deepEqual(H.mesesCubiertos({ mes: "Febrero 2027", type: "trimestral" }), ["2026-12", "2027-01", "2027-02"]);

const fin = (v) => [{ item: "Vías", ejecutado: String(v) }];
const ing = (id, mes, v, type = "mensual", project = "P") => ({ id, role: "Ingeniero", project, mes, type, financiero: fin(v) });
const reps = [
  ing(1, "Septiembre 2026", 10),
  ing(2, "Octubre 2026", 20),
  ing(3, "Octubre 2026", 25),          // corrección/duplicado de octubre: gana el más reciente
  ing(4, "Noviembre 2026", 30, "trimestral"), // se cruza con sep/oct mensuales: no se suma
  ing(5, "Diciembre 2026", 40),
  ing(6, "Enero 2027", 50),            // posterior: no es "anterior" a diciembre
  ing(7, "Octubre 2026", 999, "mensual", "OTRO"),
  { id: 8, role: "Coordinador", project: "P", date: "2026-10-05", financiero: fin(5000) },
];
// Acumulado anterior al informe de diciembre (id 5): sep 10 + oct 25.
assert.deepEqual(H.acumuladoAnterior(reps, reps[4]), { "Vías": 35 });
// Un informe nuevo de diciembre (sin id) también: el de dic ya guardado no es "anterior".
assert.deepEqual(H.acumuladoAnterior(reps, { project: "P", mes: "Diciembre 2026", type: "mensual" }), { "Vías": 35 });
// Editar el de septiembre: nada anterior.
assert.deepEqual(H.acumuladoAnterior(reps, reps[0]), {});
// Total del proyecto: 10 + 25 + 40 + 50.
assert.deepEqual(H.acumuladoProyecto(reps, "P"), { "Vías": 125 });
assert.deepEqual(H.ejecutadoPorPeriodo(reps, "P"), { "2026-09": { "Vías": 10 }, "2026-10": { "Vías": 25 }, "2026-12": { "Vías": 40 }, "2027-01": { "Vías": 50 } });
// Trimestral solo (sin mensuales que se crucen) sí cuenta.
const soloTrim = [ing(1, "Marzo 2026", 100, "trimestral"), ing(2, "Junio 2026", 200, "trimestral"), ing(3, "Julio 2026", 7)];
assert.deepEqual(H.acumuladoAnterior(soloTrim, soloTrim[2]), { "Vías": 300 });
// Un trimestral actual (abr–jun) no cuenta como anterior a un mensual de mayo... ni al revés.
assert.deepEqual(H.acumuladoAnterior(soloTrim, soloTrim[1]), { "Vías": 100 });

// ── último periodo (P5: solo el más reciente actualiza el presupuesto) ──
assert.equal(H.esUltimoPeriodo(reps, reps[5]), true);
assert.equal(H.esUltimoPeriodo(reps, reps[0]), false);
assert.equal(H.esUltimoPeriodo(reps, { project: "P", mes: "Enero 2027" }), true);
assert.equal(H.esUltimoPeriodo(reps, { project: "OTRO", mes: "Octubre 2026", id: 99 }), true);
assert.equal(H.ultimoInformeIng(reps, "P").id, 6);
assert.equal(H.ultimoInformeIng(reps, "NADA"), null);

// ── permisos ──
const dir = { id: "d", rol: "Directivo", nombre: "D" };
const dirP = { id: "d2", rol: "Directivo", nombre: "D2", proyectoAsignado: ["P"] };
const coord = { id: "c", rol: "Coordinador", nombre: "Ana" };
assert(H.puedeGestionar({ project: "X", author: "Z" }, dir));
assert(H.puedeGestionar({ project: "P", author: "Z" }, dirP));
assert(!H.puedeGestionar({ project: "X", author: "Z" }, dirP));
assert(H.puedeGestionar({ project: "X", author: "Ana" }, coord));
assert(H.puedeGestionar({ project: "X", author: "Ana Renombrada", autorId: "c" }, coord));
assert(H.puedeGestionar({ project: "X", author: "Otro", coordinadorId: "c" }, coord));
assert(!H.puedeGestionar({ project: "X", author: "Otro", autorId: "z" }, coord));

console.log("core-helpers: OK");
