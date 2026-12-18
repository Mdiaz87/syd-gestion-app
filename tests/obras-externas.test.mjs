import assert from "node:assert";
import { costoUnitario, precioVenta, totalesSobreBase, totalesCotizacion, itemsParaObra, valorContrato, avanceObra, calcularActa, finanzasObra, alertasObra, aNumero, parsePegado, cobradoPorItem, precioAprobadoPorItem, generarCuotas, addMeses, hoyCO, fechaCO, proponerDesdeTexto, programadoPct, autorizadoPorItem, tieneOC, pendientePorOC, totalesOC, estadoCasa } from "../src/lib/obrasCalc.js";

// Costos y precio de venta
const it = { costo_mo: 10000, costo_material: 5000, cantidad: 100, capitulo: "Pañetes", descripcion: "Pañete" };
assert.equal(costoUnitario(it, "mano_obra"), 10000);
assert.equal(costoUnitario(it, "todo_costo"), 15000);
const aiu = { modalidad: "todo_costo", forma_precio: "aiu", admin_pct: 10, imprev_pct: 5, util_pct: 10, iva_pct: 19 };
const fin = { ...aiu, forma_precio: "final" };
assert.equal(precioVenta(it, aiu), 15000);
assert.equal(precioVenta(it, fin), 18750);

// AIU: IVA solo sobre la utilidad
const t = totalesSobreBase(1000000, aiu);
assert.deepEqual([t.admin, t.imprev, t.util, t.iva, t.total], [100000, 50000, 100000, 19000, 1269000]);
// Precio final: IVA sobre todo
const tf = totalesSobreBase(1000000, fin);
assert.deepEqual([tf.iva, tf.total], [190000, 1190000]);

// Cotización completa
const items = [it, { costo_mo: 2000, costo_material: 0, cantidad: 10, capitulo: "Aseo", descripcion: "Aseo" }];
const tc = totalesCotizacion(aiu, items);
assert.equal(tc.directo, 1520000); assert.equal(tc.base, 1520000);
assert.equal(tc.total, 1520000 * 1.25 + 152000 * 0.19);
assert.equal(tc.margen, 1520000 * 0.25);
assert.equal(tc.porCapitulo.length, 2);
const tcf = totalesCotizacion({ ...fin, modalidad: "mano_obra" }, items);
assert.equal(tcf.base, 100 * 12500 + 10 * 2500); assert.equal(tcf.directo, 1020000);
assert.equal(tcf.margen, 1275000 - 1020000);

// Obra: ítems, contrato, avance
const oi = itemsParaObra(fin, items).map((x, i) => ({ ...x, id: "i" + i }));
assert.equal(oi[0].precio_unitario, 18750); assert.equal(oi[0].costo_unitario, 15000);
const obra = { ...aiu, anticipo_pct: 30, retencion_pct: 5, anticipo_recibido_at: "2026-11-01", estado: "en_ejecucion" };
const oItems = [{ id: "a", descripcion: "Pañete", cantidad: 100, precio_unitario: 15000, costo_unitario: 15000, fecha_inicio: "2026-11-01", fecha_fin: "2026-11-10" },
                { id: "b", descripcion: "Aseo", cantidad: 10, precio_unitario: 2000, costo_unitario: 2000 }];
assert.equal(valorContrato(obra, oItems), 1520000 * 1.25 + 152000 * 0.19);
assert.equal(programadoPct(oItems[0], "2026-11-05"), 50);
assert.equal(programadoPct(oItems[0], "2026-10-05"), 0);
const diarios = [{ fecha: "2026-11-03", actividades: [{ item_id: "a", cantidad: 20 }] }, { fecha: "2026-11-05", actividades: [{ item_id: "a", cantidad: 10 }, { item_id: "b", cantidad: 5 }] }];
const av = avanceObra(oItems, diarios, "2026-11-05");
assert.equal(av.filas[0].pct, 30); assert.equal(av.filas[0].atrasado, true);
assert.equal(Math.round(av.fisico * 100) / 100, Math.round(((1500000 * 0.3 + 20000 * 0.5) / 1520000) * 10000) / 100);

// Acta: amortiza el anticipo sin pasarse
const acta1 = calcularActa(obra, oItems, [{ item_id: "a", cantidad: 30 }], []);
assert.equal(acta1.base, 450000); assert.equal(acta1.total, 450000 * 1.25 + 45000 * 0.19);
assert.equal(acta1.amortizacion, Math.round(acta1.total * 0.3)); assert.equal(acta1.retencion, Math.round(acta1.total * 0.05));
assert.equal(acta1.neto, acta1.total - acta1.amortizacion - acta1.retencion);
const anticipo = Math.round(valorContrato(obra, oItems) * 0.3);
const actaFinal = calcularActa(obra, oItems, [{ item_id: "a", cantidad: 70 }, { item_id: "b", cantidad: 10 }], [{ amortizacion: anticipo - 1000 }]);
assert.equal(actaFinal.amortizacion, 1000);
const sinAnticipo = calcularActa({ ...obra, anticipo_recibido_at: null }, oItems, [{ item_id: "a", cantidad: 30 }], []);
assert.equal(sinAnticipo.amortizacion, 0);

// Finanzas
const actas = [{ estado: "pagada", total: acta1.total, neto: acta1.neto, amortizacion: acta1.amortizacion, retencion: acta1.retencion, items: [{ item_id: "a", cantidad: 30 }] }];
const gastos = [{ valor: 300000, item_id: "a", tipo: "mano_obra" }, { valor: 50000, tipo: "material" }];
const f = finanzasObra(obra, oItems, gastos, actas);
assert.equal(f.costoPresupuestado, 1520000); assert.equal(f.gastado, 350000);
assert.equal(f.cobrado, acta1.total); assert.equal(f.pagado, acta1.neto + anticipo);
assert.equal(f.utilidadPresupuestada, f.ingresoSinIva - 1520000);
assert.equal(f.gastoPorItem.a, 300000);

// Alertas
const al = alertasObra({ ...obra, fecha_fin: "2026-11-20" }, {
  items: oItems, diarios, actas: [{ estado: "enviada", items: [{ item_id: "b", cantidad: 8 }] }], gastos: [{ valor: 2000000, item_id: "a" }],
  rfi: [{ estado: "abierta", numero: 1, fecha_limite: "2026-11-01" }],
  subcontratos: [{ estado: "activo", subcontratista: "Pañetes JR", poliza_vence: "2026-11-15" }],
  personal: [{ activo: true, nombre: "Pedro", arl_hasta: "2026-12-31", pila_mes: "2026-08" }, { activo: true, nombre: "Juan", arl_hasta: "2026-10-01" }],
  reuniones: [{ compromisos: [{ texto: "Enviar planos", fecha: "2026-11-02", hecho: false }] }],
  pedidos: [{ estado: "solicitado", material: "Cemento" }],
}, "2026-11-05");
const tipos = al.map((a) => a.tipo);
for (const tp of ["rfi", "poliza", "arl", "compromiso", "pedido", "atraso", "cobro", "sobrecosto"]) assert.ok(tipos.includes(tp), "falta alerta " + tp);
assert.equal(al.filter((a) => a.tipo === "arl").length, 2);
assert.ok(!tipos.includes("diario"));
assert.deepEqual(alertasObra({ estado: "terminada" }, {}, "2026-11-05"), []);

// Números y pegado desde Excel
assert.equal(aNumero("$ 12.500"), 12500); assert.equal(aNumero("12.500,50"), 12500.5); assert.equal(aNumero("12,500.50"), 12500.5);
assert.equal(aNumero("1.5"), 1.5); assert.equal(aNumero("1,5"), 1.5); assert.equal(aNumero("1.250.000"), 1250000); assert.equal(aNumero(""), null);
const p = parsePegado("Capítulo\tCódigo\tDescripción\tUnidad\tMO\tMaterial\nPañetes\tPA-9\tPañete fachada\tm²\t$ 18.000\t11.500\n\nX\t\t\tm²\t1\t2\nY\tY1\tSin precio\tm²\t\t");
assert.equal(p.filas.length, 1); assert.equal(p.filas[0].costo_mo, 18000); assert.equal(p.filas[0].costo_material, 11500);
assert.equal(p.errores.length, 2);
assert.equal(parsePegado("Pisos;PE;Piso cerámico;m2;22000;52000").filas[0].costo_material, 52000);

// Proponer desde texto
const cat = [{ descripcion: "Pañete liso en muros interiores", unidad: "m²", palabras: "pañete revoque muro pared" },
             { descripcion: "Enchape de muro en baño", unidad: "m²", palabras: "enchape baño ceramica pared" },
             { descripcion: "Punto eléctrico", unidad: "und", palabras: "toma interruptor" }];
const prop = proponerDesdeTexto("Remodelación de baño de 3x2: enchapar pared con cerámica y pañetar muros", cat);
assert.ok(prop.some((x) => x.catalogo.descripcion.startsWith("Enchape")));
assert.equal(prop.find((x) => x.catalogo.descripcion.startsWith("Enchape")).cantidad, 6);
assert.ok(!prop.some((x) => x.catalogo.descripcion.startsWith("Punto")));
assert.ok(prop.some((x) => x.catalogo.descripcion.startsWith("Pañete")));
// Órdenes de compra del cliente
const itsOC = [{ id: "a", descripcion: "Pañete", cantidad: 100, precio_unitario: 15000 }, { id: "b", descripcion: "Enchape", cantidad: 20, precio_unitario: 50000 }];
const compras = [
  { estado: "aprobada", items: [{ item_id: "a", cantidad: 60 }] },
  { estado: "enviada", items: [{ item_id: "a", cantidad: 40 }] },
  { estado: "rechazada", items: [{ item_id: "b", cantidad: 20 }] },
  { estado: "anulada", items: [{ item_id: "b", cantidad: 5 }] },
];
assert.deepEqual(autorizadoPorItem(compras), { a: 60 });
assert.ok(tieneOC(compras));
assert.ok(!tieneOC(compras.slice(1)));
assert.deepEqual(pendientePorOC(itsOC, compras).map((x) => [x.item.id, x.cantidad]), [["b", 20]]);
assert.equal(totalesOC(aiu, [{ cantidad: 10, precio_unitario: 100000 }]).total, 1269000);
const obraSinOC = { estado: "por_iniciar", forma_precio: "aiu" };
assert.ok(alertasObra(obraSinOC, { items: itsOC, compras: [] }, "2026-12-03").some((a) => a.tipo === "oc" && a.nivel === "alta"));
assert.ok(alertasObra({ estado: "en_ejecucion", forma_precio: "aiu" }, { items: itsOC, compras }, "2026-12-03").some((a) => a.tipo === "oc" && a.texto.includes("2 actividad")));
// Mi Casa con SYD: caso real Vivante Lote 14 Mz R (estado de cuenta 1-dic-2026)
const planR14 = [{ fecha: "2024-12-12", valor: 5000000 }, { fecha: "2025-01-15", valor: 10333333 }, { fecha: "2025-02-15", valor: 10333333 }, { fecha: "2025-03-15", valor: 10333333 }];
for (let i = 0; i < 57; i++) { const d = new Date(Date.UTC(2025, 3 + i, 15)); planR14.push({ fecha: d.toISOString().slice(0, 10), valor: i === 56 ? 5684241 : 5684210 }); }
const casaR14 = { valor_lote: 42750000, lote_pagado: 42750000, valor_casa: 360000000, umbral_pct: 56, plazo_meses: 6, estado: "recaudo", fecha_escritura: "2027-09-05", plan: planR14 };
const pagosR14 = [{ fecha: "2026-11-10", valor: 126947359 }];
const ec = estadoCasa(casaR14, pagosR14, "2026-12-04");
assert.equal(ec.totalContrato, 402750000);
assert.equal(ec.umbralValor, 225540000);
assert.equal(ec.vencido, 22736840);
assert.equal(ec.cuotasMora.length, 4);
assert.equal(ec.pctPagado.toFixed(2), "42.13");
assert.equal(ec.fechaPlan, "2027-05-15");      // al día con el plan
assert.equal(ec.fechaRitmo, "2027-09-15");     // sin ponerse al día
assert.equal(ec.fechaAlerta, "2027-08-16");
assert.ok(ec.alertas.some((a) => a.tipo === "mora" && a.nivel === "alta"));
assert.ok(ec.alertas.some((a) => a.tipo === "escritura"));
assert.ok(!ec.alertas.some((a) => a.tipo === "inicio"));
// Sigue pagando una cuota al mes (dic-26 a ago-27): el 20-ago-2027 ya debe salir la alerta de inicio.
const pagosRitmo = [...pagosR14, ...Array.from({ length: 9 }, (_, i) => ({ fecha: new Date(Date.UTC(2026, 11 + i, 10)).toISOString().slice(0, 10), valor: 5684210 }))];
const ecAgo = estadoCasa(casaR14, pagosRitmo, "2027-08-20");
assert.equal(ecAgo.fechaRitmo, "2027-09-15");
assert.ok(ecAgo.alertas.some((a) => a.tipo === "inicio"));
assert.ok(!estadoCasa(casaR14, pagosRitmo, "2027-08-10").alertas.some((a) => a.tipo === "inicio"));
assert.ok(estadoCasa(casaR14, [{ fecha: "2026-12-01", valor: 182790000 }], "2026-12-04").alertas.some((a) => a.texto.startsWith("Ya pagó")));

// Auditoría 17-dic (P1): miles con coma o punto, decimales y símbolo.
for (const [txt, v] of [["1,250,000", 1250000], ["12,500", 12500], ["1.250.000", 1250000], ["1.250.000,50", 1250000.5], ["1,250,000.50", 1250000.5],
  ["2,5", 2.5], ["2.5", 2.5], ["$ 1.250.000", 1250000], ["$ 1,250,000", 1250000], ["$12,500", 12500], ["0,500", 0.5], ["12500", 12500], ["abc", null]]) assert.equal(aNumero(txt), v, txt);
const pe = parsePegado("General\tC1\tPintura\tm²\t12,500\t1,250,000");
assert.equal(pe.filas[0].costo_mo, 12500); assert.equal(pe.filas[0].costo_material, 1250000);

// P7: el acta cobra al precio aprobado en la OC, no al del presupuesto si se cambió después.
const ocAprob = [{ estado: "aprobada", items: [{ item_id: "a", cantidad: 100, precio_unitario: 15000 }] }, { estado: "anulada", items: [{ item_id: "a", cantidad: 5, precio_unitario: 1 }] }];
assert.deepEqual(precioAprobadoPorItem(ocAprob), { a: 15000 });
const itemsCambiados = [{ ...oItems[0], precio_unitario: 30000 }, oItems[1]];
assert.equal(calcularActa(obra, itemsCambiados, [{ item_id: "a", cantidad: 30 }], [], ocAprob).base, 450000);
assert.equal(calcularActa(obra, itemsCambiados, [{ item_id: "b", cantidad: 1 }], [], ocAprob).base, 2000);  // sin OC: precio del presupuesto
assert.equal(precioAprobadoPorItem([{ estado: "aprobada", items: [{ item_id: "a", cantidad: 10, precio_unitario: 100 }] }, { estado: "aprobada", items: [{ item_id: "a", cantidad: 30, precio_unitario: 200 }] }]).a, 175);

// Actas en borrador no cuentan como cobradas ni como amortización anterior.
const actasMix = [{ id: 1, estado: "enviada", amortizacion: 1000, items: [{ item_id: "a", cantidad: 10 }] }, { id: 2, estado: "borrador", amortizacion: 5000, items: [{ item_id: "a", cantidad: 7 }] }];
assert.deepEqual(cobradoPorItem(actasMix), { a: 10 });
assert.deepEqual(cobradoPorItem(actasMix, null, true), { a: 17 });
const conBorrador = calcularActa(obra, oItems, [{ item_id: "a", cantidad: 70 }, { item_id: "b", cantidad: 10 }], [{ estado: "enviada", amortizacion: anticipo - 1000 }, { estado: "borrador", amortizacion: 999999 }]);
assert.equal(conBorrador.amortizacion, 1000);

// F3: cuotas que empiezan el 31 no se saltan febrero.
assert.deepEqual(generarCuotas({ cantidad: 4, valor: 100, desde: "2027-01-31" }).map((c) => c.fecha), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
assert.deepEqual(generarCuotas({ cantidad: 3, valor: 100, desde: "2027-12-30" }).map((c) => c.fecha), ["2027-12-30", "2028-01-30", "2028-02-29"]);
assert.equal(addMeses("2026-08-31", 6), "2027-02-28"); assert.equal(addMeses("2026-11-15", 3), "2027-02-15");

// Fechas en hora de Colombia.
assert.equal(hoyCO(Date.parse("2026-12-01T01:00:00Z")), "2026-11-30");
assert.equal(hoyCO(Date.parse("2026-12-01T05:00:00Z")), "2026-12-01");
assert.equal(fechaCO("2026-12-01T01:00:00+00:00"), "2026-11-30");
assert.equal(fechaCO("2026-12-01"), "2026-12-01"); assert.equal(fechaCO(null), null);
console.log("obras-externas: OK");
