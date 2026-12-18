import assert from "node:assert";
const { generarHTMLInforme, nombreArchivoInforme } = await import("../src/lib/pdf.js");

const malo = `<img src=x onerror="alert(1)">`;
const rep = {
  id: 1, role: "Coordinador", type: "semanal", project: `P${malo}`, author: malo, date: "2026-12-14", semana: "2026-12-14",
  avanceObra: `50%;"><script>alert(1)</script>`, resumen: malo,
  days: [{ date: "2026-12-07", climaPrincipal: malo, inicioJornada: "7:30", finJornada: "16:30", novelties: malo, photos: [`x" onerror="alert(1)`],
    activities: [{ actividad: "Otro", actividadOtro: malo, equipo: malo, personal: malo, cantidad: malo, unidad: "m³", etapa: malo, observaciones: malo }] }],
  frentes: [{ nombre: malo, descripcion: malo, photos: [], gastos: [{ proveedor: malo, estado: malo, descripcion: malo, valor: "1000", centroCosto: malo }] }],
  financiero: [{ item: malo, presupuesto: "100", ejecutado: "50" }], tramites: [{ tramite: malo, pct: `5"><b>` }],
  history: [{ accion: malo, por: malo, fecha: "2026-12-01T00:30:00Z" }],
};
for (const html of [generarHTMLInforme(rep), generarHTMLInforme(rep, true)]) {
  assert(!html.includes("<img src=x"), "imagen inyectada");
  assert(!html.includes("<script>alert"), "script inyectado");
  assert(!/onerror="alert/.test(html), "atributo inyectado");
  assert(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
}
// Nombre del PDF semanal: semana de los días reportados (lunes 7-dic), no la de creación (14-dic).
assert.equal(nombreArchivoInforme({ ...rep, id: Date.UTC(2026, 11, 20) }).includes("_2026-12-07_"), true);
// Informes de antes del cambio conservan su nombre por "semana" (la corrección reemplaza el mismo PDF).
assert.equal(nombreArchivoInforme({ ...rep, id: Date.UTC(2026, 11, 1), semana: "2026-12-14" }).includes("_2026-12-14_"), true);
// Ingeniero: fijo por periodo, no por fecha de guardado.
const ing = { role: "Ingeniero", type: "mensual", project: "Brisas del Lago", author: "Ana Pérez", mes: "Noviembre 2026", date: "2026-12-03" };
assert.equal(nombreArchivoInforme(ing), "Informe_Brisas_del_Lago_mensual_2026-11_Ana_Pérez.pdf");
assert.equal(nombreArchivoInforme({ ...ing, date: "2026-12-20" }), nombreArchivoInforme(ing));
console.log("core-pdf: OK");
