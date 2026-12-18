// Documentos PDF del módulo "Obras externas": cotización, acta de cobro e
// informe para el cliente. Se generan en el navegador y se descargan; quien
// los envía al cliente es la persona (correo o WhatsApp), después de revisarlos.

import { fechaCO, hoyCO, preciosParaCobro } from "./obrasCalc.js";

const LOGO = `<svg width="190" height="41" viewBox="0 0 300 64" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M 9.48 19.00 A 26 26 0 0 1 54.52 19.00" stroke="#2445a0" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M 54.52 19.00 A 26 26 0 0 1 32.00 58.00" stroke="#f5c400" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M 32.00 58.00 A 26 26 0 0 1 9.48 19.00" stroke="#4bb86a" stroke-width="7" stroke-linecap="round" fill="none"/><text x="72" y="38" font-family="Arial Black,Helvetica Neue,Arial,sans-serif" font-weight="900" font-size="30" fill="#2d3142" letter-spacing="-0.5">SYD</text><text x="72" y="58" font-family="Arial Black,Helvetica Neue,Arial,sans-serif" font-weight="700" font-size="18" fill="#2d3142" letter-spacing="1.5">INVERSIONES</text></svg>`;
export const EMPRESA = { nombre: "SYD Inversiones S.A.S.", ciudad: "Barranquilla, Colombia" };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const pesos = (v) => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Math.round(+v || 0));
const cant = (v) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(+v || 0);
// Fecha en hora de Colombia: un timestamp de las 8 p. m. del 30-nov no sale como 1-dic.
const fechaLarga = (d) => new Date(`${fechaCO(d) || hoyCO()}T12:00:00Z`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const marco = (titulo, subtitulo, cuerpo) => `
<div style="font-family:Arial,Helvetica,sans-serif;color:#1a2540;background:#fff;padding:34px 38px;font-size:12px;line-height:1.45">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1b3a6b;padding-bottom:12px;margin-bottom:16px">
    <div>${LOGO}<div style="color:#7a90b0;font-size:10.5px;margin-top:4px">${EMPRESA.nombre} · ${EMPRESA.ciudad}</div></div>
    <div style="text-align:right"><div style="color:#1b3a6b;font-weight:800;font-size:18px">${esc(titulo)}</div><div style="color:#7a90b0;font-size:11px;margin-top:2px">${subtitulo}</div></div>
  </div>
  ${cuerpo}
</div>`;
const th = `padding:6px 7px;color:#1b3a6b;text-align:left;border-bottom:2px solid #dde3ee;font-size:10.5px;background:#f0f3f8`;
const td = `padding:5px 7px;border-bottom:1px solid #eef1f6;font-size:11px;vertical-align:top`;
const filaTotal = (label, valor, fuerte) => `<tr><td style="padding:4px 8px;text-align:right;${fuerte ? "font-weight:800;font-size:13px;color:#1b3a6b" : "color:#4a5a78"}">${label}</td><td style="padding:4px 8px;text-align:right;width:150px;${fuerte ? "font-weight:800;font-size:13px;color:#1b3a6b;border-top:2px solid #1b3a6b" : ""}">${pesos(valor)}</td></tr>`;

// ── COTIZACIÓN ────────────────────────────────────────────────────────────────
export function htmlCotizacion(cot, cliente, tot) {
  const pre = cot.tipo === "pre";
  const numero = `${pre ? "PC" : "COT"}-${String(cot.consecutivo).padStart(4, "0")}${cot.version > 1 ? ` v${cot.version}` : ""}`;
  const modalidad = cot.modalidad === "mano_obra" ? "Solo mano de obra (los materiales los suministra el cliente)" : "A todo costo (mano de obra, materiales, equipos y transporte)";
  const filas = tot.porCapitulo.map((c, ci) => `
    <tr><td colspan="6" style="${td};background:#f7f9fc;font-weight:700;color:#1b3a6b">${ci + 1}. ${esc(c.capitulo)}</td></tr>
    ${c.filas.map((f, fi) => `<tr><td style="${td};color:#7a90b0">${ci + 1}.${fi + 1}</td><td style="${td}">${esc(f.descripcion)}</td><td style="${td};text-align:center">${esc(f.unidad)}</td><td style="${td};text-align:right">${cant(f.cantidad)}</td><td style="${td};text-align:right">${pesos(f.pu)}</td><td style="${td};text-align:right">${pesos(f.valor)}</td></tr>`).join("")}
    <tr><td colspan="5" style="${td};text-align:right;color:#7a90b0">Subtotal ${esc(c.capitulo)}</td><td style="${td};text-align:right;font-weight:700">${pesos(c.valor)}</td></tr>`).join("");
  const totales = cot.forma_precio === "aiu"
    ? filaTotal("Costo directo", tot.base) + filaTotal(`Administración (${cot.admin_pct}%)`, tot.admin) + filaTotal(`Imprevistos (${cot.imprev_pct}%)`, tot.imprev) + filaTotal(`Utilidad (${cot.util_pct}%)`, tot.util) + filaTotal(`IVA ${cot.iva_pct}% sobre la utilidad`, tot.iva) + filaTotal("VALOR TOTAL", tot.total, true)
    : filaTotal("Subtotal", tot.base) + (+cot.iva_pct ? filaTotal(`IVA (${cot.iva_pct}%)`, tot.iva) : "") + filaTotal("VALOR TOTAL", tot.total, true);
  const anticipo = Math.round(tot.total * (+cot.anticipo_pct || 0) / 100);
  const cuerpo = `
  <table style="width:100%;margin-bottom:14px;font-size:11.5px"><tr>
    <td style="vertical-align:top;width:55%"><div style="color:#7a90b0;font-size:10px;text-transform:uppercase;letter-spacing:1px">Cliente</div>
      <div style="font-weight:700;font-size:13px">${esc(cliente?.nombre || "—")}</div>
      ${cliente?.nit ? `<div>NIT / C.C. ${esc(cliente.nit)}</div>` : ""}${cliente?.contacto ? `<div>Atención: ${esc(cliente.contacto)}</div>` : ""}
      ${cliente?.telefono ? `<div>${esc(cliente.telefono)}${cliente?.email ? ` · ${esc(cliente.email)}` : ""}</div>` : ""}</td>
    <td style="vertical-align:top;text-align:right"><div style="color:#7a90b0;font-size:10px;text-transform:uppercase;letter-spacing:1px">Obra</div>
      <div style="font-weight:700;font-size:13px">${esc(cot.titulo)}</div>${cot.lugar ? `<div>${esc(cot.lugar)}</div>` : ""}
      <div>Fecha: ${fechaLarga(cot.enviada_at || cot.created_at)}</div></td></tr></table>
  ${cot.descripcion ? `<div style="background:#f7f9fc;border-left:3px solid #2d5fa6;padding:8px 12px;margin-bottom:12px">${esc(cot.descripcion).replace(/\n/g, "<br/>")}</div>` : ""}
  <div style="margin-bottom:10px"><b>Modalidad:</b> ${modalidad}</div>
  <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th};width:34px">Ítem</th><th style="${th}">Descripción</th><th style="${th};text-align:center;width:44px">Und</th><th style="${th};text-align:right;width:62px">Cant.</th><th style="${th};text-align:right;width:96px">Vr. unitario</th><th style="${th};text-align:right;width:104px">Vr. total</th></tr></thead><tbody>${filas}</tbody></table>
  <table style="margin-left:auto;margin-top:10px;border-collapse:collapse">${totales}</table>
  <div style="margin-top:18px;font-size:11px">
    <div style="color:#1b3a6b;font-weight:700;margin-bottom:4px">Condiciones</div>
    <ul style="margin:0;padding-left:18px">
      <li>Validez de la oferta: ${cot.validez_dias} días.</li>
      ${cot.plazo_dias ? `<li>Plazo de ejecución estimado: ${cot.plazo_dias} días calendario.</li>` : ""}
      ${+cot.anticipo_pct ? `<li>Anticipo: ${cot.anticipo_pct}% (${pesos(anticipo)}), que se amortiza en las actas de cobro.</li>` : ""}
      ${cot.forma_pago ? `<li>Forma de pago: ${esc(cot.forma_pago)}</li>` : "<li>Forma de pago: actas de avance de obra.</li>"}
      <li>Las cantidades son estimadas; se cobra lo realmente ejecutado y medido en obra.</li>
      ${cot.condiciones ? esc(cot.condiciones).split("\n").filter(Boolean).map((l) => `<li>${l}</li>`).join("") : ""}
    </ul>
  </div>
  ${pre ? `<div style="margin-top:14px;color:#c47a00;font-size:11px">Pre-cotización con valores aproximados, sujeta a visita técnica y medición en obra.</div>` : ""}
  <div style="margin-top:40px;display:flex;justify-content:space-between;font-size:11px">
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">${esc(cot.creado_nombre || "")}<br/>${EMPRESA.nombre}</div>
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">Aceptación del cliente<br/>Nombre y firma</div>
  </div>`;
  return marco(pre ? "PRE-COTIZACIÓN" : "COTIZACIÓN", numero, cuerpo);
}

// ── ACTA DE COBRO ─────────────────────────────────────────────────────────────
export function htmlActa(obra, cliente, items, acta, previas, compras = []) {
  const pu = Object.fromEntries(items.map((i) => [i.id, i]));
  const precio = preciosParaCobro(items, compras);
  const prevCant = {}; previas.filter((a) => a.estado !== "borrador").forEach((a) => (a.items || []).forEach((x) => { prevCant[x.item_id] = (prevCant[x.item_id] || 0) + (+x.cantidad || 0); }));
  const filas = (acta.items || []).filter((x) => +x.cantidad).map((x, i) => {
    const it = pu[x.item_id] || {};
    return `<tr><td style="${td}">${i + 1}</td><td style="${td}">${esc(it.descripcion)}</td><td style="${td};text-align:center">${esc(it.unidad)}</td><td style="${td};text-align:right">${cant(it.cantidad)}</td><td style="${td};text-align:right">${cant(prevCant[x.item_id] || 0)}</td><td style="${td};text-align:right;font-weight:700">${cant(x.cantidad)}</td><td style="${td};text-align:right">${pesos(precio[x.item_id] ?? it.precio_unitario)}</td><td style="${td};text-align:right">${pesos(x.cantidad * (precio[x.item_id] ?? it.precio_unitario))}</td></tr>`;
  }).join("");
  const aiu = obra.forma_precio === "aiu";
  const t = acta;
  const adm = aiu ? Math.round(t.base * obra.admin_pct / 100) : 0, imp = aiu ? Math.round(t.base * obra.imprev_pct / 100) : 0, uti = aiu ? Math.round(t.base * obra.util_pct / 100) : 0;
  const iva = t.total - t.base - adm - imp - uti;
  const totales = filaTotal("Valor ejecutado en este corte", t.base)
    + (aiu ? filaTotal(`Administración (${obra.admin_pct}%)`, adm) + filaTotal(`Imprevistos (${obra.imprev_pct}%)`, imp) + filaTotal(`Utilidad (${obra.util_pct}%)`, uti) : "")
    + (iva ? filaTotal(aiu ? `IVA ${obra.iva_pct}% sobre la utilidad` : `IVA (${obra.iva_pct}%)`, iva) : "")
    + filaTotal("Valor bruto del acta", t.total, true)
    + (t.amortizacion ? filaTotal(`(−) Amortización del anticipo`, -t.amortizacion) : "")
    + (t.retencion ? filaTotal(`(−) Retención de garantía (${obra.retencion_pct}%)`, -t.retencion) : "")
    + filaTotal("VALOR A PAGAR", t.neto, true);
  const cuerpo = `
  <table style="width:100%;margin-bottom:14px;font-size:11.5px"><tr>
    <td><b>Cliente:</b> ${esc(cliente?.nombre || "—")}${cliente?.nit ? ` · NIT ${esc(cliente.nit)}` : ""}<br/><b>Obra:</b> ${esc(obra.nombre)}${obra.direccion ? ` · ${esc(obra.direccion)}` : ""}</td>
    <td style="text-align:right"><b>Fecha:</b> ${fechaLarga(acta.fecha)}${acta.periodo ? `<br/><b>Periodo:</b> ${esc(acta.periodo)}` : ""}</td></tr></table>
  <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">#</th><th style="${th}">Ítem</th><th style="${th};text-align:center">Und</th><th style="${th};text-align:right">Contratado</th><th style="${th};text-align:right">Actas anteriores</th><th style="${th};text-align:right">Este corte</th><th style="${th};text-align:right">Vr. unitario</th><th style="${th};text-align:right">Valor</th></tr></thead><tbody>${filas}</tbody></table>
  <table style="margin-left:auto;margin-top:10px;border-collapse:collapse">${totales}</table>
  ${acta.notas ? `<div style="margin-top:12px">${esc(acta.notas)}</div>` : ""}
  <div style="margin-top:44px;display:flex;justify-content:space-between;font-size:11px">
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">Elaboró<br/>${EMPRESA.nombre}</div>
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">Aprobó por el cliente<br/>Nombre y firma</div>
  </div>`;
  return marco("ACTA DE COBRO", `N.º ${acta.numero} · ${esc(obra.nombre)}`, cuerpo);
}

// ── INFORME SEMANAL PARA EL CLIENTE ───────────────────────────────────────────
export function htmlInformeCliente(obra, cliente, { desde, hasta, avance, diarios, proximos, texto }) {
  const fotos = diarios.flatMap((d) => d.fotos || []).slice(0, 6);
  const filas = avance.filas.map((f) => `<tr><td style="${td}">${esc(f.descripcion)}</td><td style="${td};text-align:right">${cant(f.ejecutado)} / ${cant(f.cantidad)} ${esc(f.unidad)}</td><td style="${td};width:160px"><div style="background:#dde3ee;border-radius:4px;height:8px"><div style="background:#3aaa6e;height:8px;border-radius:4px;width:${Math.min(100, f.pct).toFixed(0)}%"></div></div></td><td style="${td};text-align:right">${f.pct.toFixed(0)}%</td></tr>`).join("");
  const novedades = diarios.filter((d) => d.novedades).map((d) => `<li><b>${d.fecha}:</b> ${esc(d.novedades)}</li>`).join("");
  const cuerpo = `
  <div style="margin-bottom:12px"><b>Cliente:</b> ${esc(cliente?.nombre || "—")} · <b>Obra:</b> ${esc(obra.nombre)} · <b>Semana:</b> ${desde} a ${hasta}</div>
  <div style="display:flex;gap:12px;margin-bottom:14px">
    <div style="flex:1;background:#3aaa6e14;border-radius:8px;padding:10px 14px"><div style="color:#7a90b0;font-size:10px">AVANCE DE LA OBRA</div><div style="color:#3aaa6e;font-size:22px;font-weight:800">${avance.fisico.toFixed(1)}%</div></div>
    ${avance.programado != null ? `<div style="flex:1;background:#f0f3f8;border-radius:8px;padding:10px 14px"><div style="color:#7a90b0;font-size:10px">PROGRAMADO A LA FECHA</div><div style="color:#1b3a6b;font-size:22px;font-weight:800">${avance.programado.toFixed(1)}%</div></div>` : ""}
    <div style="flex:1;background:#f0f3f8;border-radius:8px;padding:10px 14px"><div style="color:#7a90b0;font-size:10px">DÍAS TRABAJADOS EN LA SEMANA</div><div style="color:#1b3a6b;font-size:22px;font-weight:800">${diarios.length}</div></div>
  </div>
  ${texto ? `<div style="margin-bottom:12px;line-height:1.6">${esc(texto).replace(/\n/g, "<br/>")}</div>` : ""}
  <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">Actividad</th><th style="${th};text-align:right">Ejecutado</th><th style="${th}">Avance</th><th style="${th};text-align:right">%</th></tr></thead><tbody>${filas}</tbody></table>
  ${novedades ? `<div style="margin-top:14px"><div style="color:#1b3a6b;font-weight:700">Novedades de la semana</div><ul style="padding-left:18px;margin:4px 0">${novedades}</ul></div>` : ""}
  ${proximos ? `<div style="margin-top:12px"><div style="color:#1b3a6b;font-weight:700">Próximos pasos</div><div>${esc(proximos).replace(/\n/g, "<br/>")}</div></div>` : ""}
  ${fotos.length ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:14px">${fotos.map((p) => `<img src="${esc(p)}" style="width:100%;height:140px;object-fit:cover;border-radius:6px"/>`).join("")}</div>` : ""}`;
  return marco("INFORME DE OBRA", `Semana del ${desde} al ${hasta}`, cuerpo);
}

// Descarga un HTML como PDF tamaño carta.
export async function descargarPDF(html, nombre) {
  const html2pdf = (await import("html2pdf.js")).default;
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;";
  const cont = document.createElement("div");
  cont.style.cssText = "width:794px;background:#fff;";
  cont.innerHTML = html;
  wrapper.appendChild(cont); document.body.appendChild(wrapper);
  await new Promise((r) => setTimeout(r, 250));
  try {
    await html2pdf().set({
      margin: [6, 0, 8, 0], filename: nombre, image: { type: "jpeg", quality: 0.93 },
      html2canvas: { scale: 2, useCORS: true, logging: false, backgroundColor: "#ffffff" },
      jsPDF: { unit: "mm", format: "letter", orientation: "portrait" }, pagebreak: { mode: ["css", "legacy"], avoid: "tr" },
    }).from(cont).save();
  } finally { document.body.removeChild(wrapper); }
}

// ── ORDEN DE COMPRA (para que el cliente la firme o la revise) ────────────────
export function htmlOrdenCompra(obra, cliente, oc) {
  const aiu = obra.forma_precio === "aiu";
  const base = +oc.base || 0;
  const adm = aiu ? Math.round(base * obra.admin_pct / 100) : 0, imp = aiu ? Math.round(base * obra.imprev_pct / 100) : 0, uti = aiu ? Math.round(base * obra.util_pct / 100) : 0;
  const iva = (+oc.total || 0) - base - adm - imp - uti;
  const filas = (oc.items || []).map((x, i) => `<tr><td style="${td}">${i + 1}</td><td style="${td}">${esc(x.descripcion)}</td><td style="${td};text-align:center">${esc(x.unidad)}</td><td style="${td};text-align:right">${cant(x.cantidad)}</td><td style="${td};text-align:right">${pesos(x.precio_unitario)}</td><td style="${td};text-align:right">${pesos(x.cantidad * x.precio_unitario)}</td></tr>`).join("");
  const totales = filaTotal(aiu ? "Costo directo" : "Subtotal", base)
    + (aiu ? filaTotal(`Administración (${obra.admin_pct}%)`, adm) + filaTotal(`Imprevistos (${obra.imprev_pct}%)`, imp) + filaTotal(`Utilidad (${obra.util_pct}%)`, uti) : "")
    + (iva ? filaTotal(aiu ? `IVA ${obra.iva_pct}% sobre la utilidad` : `IVA (${obra.iva_pct}%)`, iva) : "")
    + filaTotal("VALOR DE LA ORDEN", oc.total, true);
  const aprobacion = oc.estado === "aprobada"
    ? `<div style="margin-top:16px;padding:10px;border:1px solid #4bb86a;border-radius:6px;color:#1f6b3a"><b>APROBADA</b> por ${esc(oc.aprobado_por_nombre)}${oc.aprobado_por_documento ? ` (doc. ${esc(oc.aprobado_por_documento)})` : ""}${oc.aprobado_por_cargo ? `, ${esc(oc.aprobado_por_cargo)}` : ""} el ${fechaLarga(oc.aprobado_at)} ${oc.aprobado_medio === "enlace" ? "por el enlace de aprobación" : "con soporte firmado"}.</div>`
    : `<div style="margin-top:44px;display:flex;justify-content:space-between;font-size:11px">
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">Elaboró<br/>${EMPRESA.nombre}</div>
    <div style="border-top:1px solid #1a2540;padding-top:4px;width:220px">Aprueba el cliente<br/>Nombre, documento y firma</div></div>`;
  const cuerpo = `
  <table style="width:100%;margin-bottom:14px;font-size:11.5px"><tr>
    <td><b>Cliente:</b> ${esc(cliente?.nombre || "—")}${cliente?.nit ? ` · NIT ${esc(cliente.nit)}` : ""}<br/><b>Obra:</b> ${esc(obra.nombre)}${obra.direccion ? ` · ${esc(obra.direccion)}` : ""}</td>
    <td style="text-align:right"><b>Fecha:</b> ${fechaLarga(oc.fecha)}${oc.numero_cliente ? `<br/><b>OC del cliente:</b> ${esc(oc.numero_cliente)}` : ""}</td></tr></table>
  ${oc.descripcion ? `<div style="margin-bottom:10px">${esc(oc.descripcion)}</div>` : ""}
  <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${th}">#</th><th style="${th}">Actividad</th><th style="${th};text-align:center">Und</th><th style="${th};text-align:right">Cantidad</th><th style="${th};text-align:right">Vr. unitario</th><th style="${th};text-align:right">Valor</th></tr></thead><tbody>${filas}</tbody></table>
  <table style="margin-left:auto;margin-top:10px;border-collapse:collapse">${totales}</table>
  <div style="margin-top:12px;color:#4a5a78;font-size:11px">Con la aprobación de esta orden de compra el cliente autoriza a ${EMPRESA.nombre} a ejecutar las actividades y cantidades descritas, a los precios indicados. Lo que no esté en una orden de compra aprobada no se ejecuta.</div>
  ${aprobacion}`;
  return marco("ORDEN DE COMPRA", `N.º ${oc.numero} · ${esc(obra.nombre)}`, cuerpo);
}
