import { useState, useEffect, useMemo } from "react";
import { C, INP, BTN_SM } from "../../lib/constants.js";
import { guardar, borrar, insertarVarios, loadObraCompleta, loadClientes, asistenteIA, enviarOC, enlaceOC, casaEnConstruccion } from "../../lib/obrasApi.js";
import { avanceObra, finanzasObra, alertasObra, calcularActa, ejecutadoPorItem, cobradoPorItem, valorContrato, valorAnticipo, autorizadoPorItem, tieneOC, pendientePorOC, totalesOC, preciosParaCobro, fechaCO, addDias } from "../../lib/obrasCalc.js";
import { htmlActa, htmlInformeCliente, htmlOrdenCompra, descargarPDF } from "../../lib/obrasPdf.js";
import { comprimirFoto } from "../ui.jsx";
import { Modal, Campo, Registros, Pill, Kpi, Alertas, SubTabs, btnPrimario, btnSec, $, n, pct, hoyCol, UNIDADES_OE } from "./comunes.jsx";

export const ESTADOS_OBRA = {
  por_iniciar: { label: "Por iniciar", color: C.muted },
  en_ejecucion: { label: "En ejecución", color: C.blueMid },
  suspendida: { label: "Suspendida", color: C.warn },
  terminada: { label: "Terminada", color: C.green },
  liquidada: { label: "Liquidada", color: C.green },
};
const TIPOS_GASTO = [["material", "Materiales"], ["mano_obra", "Mano de obra"], ["subcontrato", "Subcontrato"], ["equipo", "Equipos"], ["transporte", "Transporte"], ["otro", "Otro"]];
const ESTADOS_PEDIDO = { solicitado: ["Solicitado", C.warn], aprobado: ["Aprobado", C.blueMid], comprado: ["Comprado", C.blue], entregado: ["Entregado", C.green], rechazado: ["Rechazado", C.danger] };
const ESTADOS_ACTA = { borrador: ["Borrador", C.muted], enviada: ["Enviada al cliente", C.warn], aprobada: ["Aprobada por el cliente", C.blueMid], pagada: ["Pagada", C.green] };
// Fechas en hora de Colombia (aprobado_at, enviada_at… son timestamps en UTC).
const fecha = (d) => (d ? new Date(`${fechaCO(d)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }) : "—");
const sumarDias = addDias;
const card = { background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 };

// ── RESUMEN ───────────────────────────────────────────────────────────────────
function Resumen({ obra, d, cliente, usuarios, onGuardarObra }) {
  const hoy = hoyCol();
  const av = avanceObra(d.items, d.diarios, hoy);
  const f = finanzasObra(obra, d.items, d.gastos, d.actas);
  const alertas = alertasObra(obra, d, hoy);
  const [editar, setEditar] = useState(null);
  const ingenieros = usuarios.filter((u) => u.activo && ["Ingeniero", "Directivo"].includes(u.rol));
  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Kpi label="Valor del contrato" valor={$(f.contrato)} sub={obra.forma_precio === "aiu" ? "con AIU e IVA" : "precio final con IVA"} />
        <Kpi label="Avance físico" valor={pct(av.fisico)} sub={av.programado != null ? `programado ${pct(av.programado)}` : "sin fechas en el cronograma"} color={av.programado != null && av.programado - av.fisico >= 10 ? C.danger : C.green} />
        <Kpi label="Cobrado al cliente" valor={$(f.cobrado)} sub={`pagado ${$(f.pagado)} · por cobrar ${$(f.porCobrar)}`} color={C.blueMid} />
        <Kpi label="Gastado" valor={$(f.gastado)} sub={`de ${$(f.costoPresupuestado)} presupuestado (${f.costoPresupuestado ? Math.round(f.gastado / f.costoPresupuestado * 100) : 0}%)`} color={f.gastado > f.costoPresupuestado ? C.danger : C.blue} />
        <Kpi label="Utilidad presupuestada" valor={$(f.utilidadPresupuestada)} sub={f.ingresoSinIva ? `${(f.utilidadPresupuestada / f.ingresoSinIva * 100).toFixed(1)}% sin IVA` : ""} color={C.green} />
      </div>
      <div style={card}>
        <div style={{ color: C.blue, fontWeight: 800, marginBottom: 8 }}>Alertas</div>
        <Alertas alertas={alertas} max={20} vacio={obra.estado === "en_ejecucion" ? "Todo en orden" : "La obra no está en ejecución"} />
      </div>
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <div style={{ color: C.blue, fontWeight: 800 }}>Datos de la obra</div>
          <button onClick={() => setEditar({ ...obra })} style={btnSec()}>✏️ Editar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 8, fontSize: 13 }}>
          <div><span style={{ color: C.muted }}>Cliente:</span> {cliente?.nombre || "—"}{cliente?.telefono ? ` · ${cliente.telefono}` : ""}</div>
          <div><span style={{ color: C.muted }}>Dirección:</span> {obra.direccion || "—"}</div>
          <div><span style={{ color: C.muted }}>Responsable:</span> {obra.responsable_nombre || "—"}</div>
          <div><span style={{ color: C.muted }}>Fechas:</span> {fecha(obra.fecha_inicio)} → {fecha(obra.fecha_fin)}</div>
          <div><span style={{ color: C.muted }}>Modalidad:</span> {obra.modalidad === "mano_obra" ? "Mano de obra" : "Todo costo"} · {obra.forma_precio === "aiu" ? `AIU ${obra.admin_pct}/${obra.imprev_pct}/${obra.util_pct}` : "precio final"} · IVA {obra.iva_pct}%</div>
          <div><span style={{ color: C.muted }}>Anticipo:</span> {obra.anticipo_pct}% = {$(valorAnticipo(obra, d.items))} {obra.anticipo_recibido_at ? <Pill texto={`recibido ${fecha(obra.anticipo_recibido_at)}`} color={C.green} /> : <Pill texto="no recibido" color={C.warn} />}</div>
          <div><span style={{ color: C.muted }}>Retención de garantía:</span> {obra.retencion_pct}% · retenido {$(f.retenido)}</div>
          <div><span style={{ color: C.muted }}>Gasto por tipo:</span> {Object.entries(f.gastoPorTipo).map(([k, v]) => `${TIPOS_GASTO.find((t) => t[0] === k)?.[1]} ${$(v)}`).join(" · ") || "—"}</div>
        </div>
        {obra.notas && <div style={{ marginTop: 8, fontSize: 13, color: C.muted }}>{obra.notas}</div>}
      </div>
      {editar && (
        <Modal titulo="Datos de la obra" onClose={() => setEditar(null)}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            {[
              { k: "nombre", label: "Nombre", req: true, ancho: 2 }, { k: "direccion", label: "Dirección" },
              { k: "estado", label: "Estado", tipo: "select", vacio: false, opciones: Object.entries(ESTADOS_OBRA).map(([k, v]) => [k, v.label]) },
              { k: "fecha_inicio", label: "Fecha de inicio", tipo: "date" }, { k: "fecha_fin", label: "Fecha de terminación", tipo: "date" },
              { k: "anticipo_recibido_at", label: "Anticipo recibido el", tipo: "date" }, { k: "retencion_pct", label: "Retención de garantía %", tipo: "number" },
              { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 },
            ].map((c) => <Campo key={c.k} c={c} valor={editar[c.k]} onChange={(v) => setEditar((e) => ({ ...e, [c.k]: v }))} />)}
            <Campo c={{ label: "Responsable", tipo: "select", opciones: ingenieros.map((u) => [u.id, u.nombre]) }} valor={editar.responsable_id} onChange={(v) => setEditar((e) => ({ ...e, responsable_id: v || null, responsable_nombre: ingenieros.find((u) => u.id === v)?.nombre || null }))} />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEditar(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={async () => { const { modalidad, forma_precio, admin_pct, imprev_pct, util_pct, iva_pct, anticipo_pct, ...e } = editar; ["fecha_inicio", "fecha_fin", "anticipo_recibido_at"].forEach((k) => { if (!e[k]) e[k] = null; }); e.retencion_pct = n(e.retencion_pct); if (await onGuardarObra(e)) setEditar(null); }} style={btnPrimario()}>Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── PRESUPUESTO Y CRONOGRAMA ──────────────────────────────────────────────────
function Cronograma({ obra, d, recargar }) {
  const hoy = hoyCol();
  const [items, setItems] = useState(d.items);
  const [sucio, setSucio] = useState(false);
  useEffect(() => { setItems(d.items); setSucio(false); }, [d.items]);
  const av = avanceObra(items, d.diarios, hoy);
  const f = finanzasObra(obra, items, d.gastos, d.actas);
  // Cantidades y precios se ajustan solo antes de que el cliente apruebe una OC:
  // después, lo aprobado es lo que vale y los cambios van por Órdenes de cambio.
  const conOCAprobada = tieneOC(d.compras);
  const libre = obra.estado === "por_iniciar" && !conOCAprobada;
  const set = (i, k, v) => { setItems((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setSucio(true); };
  const guardarItems = async () => {
    for (const it of items) {
      const orig = d.items.find((x) => x.id === it.id);
      const campos = ["fecha_inicio", "fecha_fin", "costo_unitario", ...(libre ? ["cantidad", "precio_unitario"] : [])];
      if (orig && campos.every((k) => String(orig[k] ?? "") === String(it[k] ?? ""))) continue;
      const fila = { id: it.id, fecha_inicio: it.fecha_inicio || null, fecha_fin: it.fecha_fin || null, costo_unitario: n(it.costo_unitario) };
      if (libre) { fila.cantidad = n(it.cantidad); fila.precio_unitario = n(it.precio_unitario); }
      if (!(await guardar("oe_obra_items", fila))) return;
    }
    recargar();
  };
  // Escala del diagrama
  const fechas = items.flatMap((x) => [x.fecha_inicio, x.fecha_fin]).filter(Boolean).concat([obra.fecha_inicio, obra.fecha_fin].filter(Boolean)).sort();
  const ini = fechas[0], fin = fechas[fechas.length - 1];
  const totalDias = ini && fin ? Math.max(1, (new Date(fin) - new Date(ini)) / 86400000 + 1) : null;
  const pos = (x) => ((new Date(x) - new Date(ini)) / 86400000) / totalDias * 100;
  const inp = { ...INP, padding: "4px 6px", fontSize: 12 };
  return (
    <div>
      <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 10 }}>
        Pon las fechas de cada actividad para tener el cronograma y las alertas de atraso. El avance sale de las cantidades que se registran en el diario de obra.
        {!libre && ` Cantidades y precios ya no se cambian aquí${conOCAprobada ? " (el cliente ya aprobó una orden de compra con estos valores)" : ""}: los cambios de alcance van por Órdenes de cambio.`}
      </div>
      <div style={{ overflowX: "auto", ...card, padding: 10 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 980 }}>
          <thead><tr style={{ color: C.muted, fontSize: 11 }}>
            <th style={{ textAlign: "left" }}>Actividad</th><th>Und</th><th>Cant.</th><th>Vr. unit. venta</th><th>Costo unit.</th><th>Inicio</th><th>Fin</th><th style={{ textAlign: "right" }}>Ejecutado</th><th style={{ textAlign: "right" }}>Gastado / ppto.</th><th style={{ width: 220 }}>Cronograma {ini && `(${fecha(ini)} – ${fecha(fin)})`}</th>
          </tr></thead>
          <tbody>
            {av.filas.map((x, i) => {
              const pres = n(x.cantidad) * n(x.costo_unitario), g = f.gastoPorItem[x.id] || 0;
              return (
                <tr key={x.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ padding: "4px" }}>{x.descripcion}{x.orden_cambio_id && <> <Pill texto="orden de cambio" color={C.blueMid} /></>}<div style={{ color: C.muted, fontSize: 10.5 }}>{x.capitulo}</div></td>
                  <td style={{ textAlign: "center" }}>{x.unidad}</td>
                  <td>{libre ? <input style={{ ...inp, width: 70 }} type="number" value={x.cantidad} onChange={(e) => set(i, "cantidad", e.target.value)} /> : x.cantidad}</td>
                  <td>{libre ? <input style={{ ...inp, width: 95 }} type="number" value={x.precio_unitario} onChange={(e) => set(i, "precio_unitario", e.target.value)} /> : $(x.precio_unitario)}</td>
                  <td><input style={{ ...inp, width: 95 }} type="number" value={x.costo_unitario} onChange={(e) => set(i, "costo_unitario", e.target.value)} /></td>
                  <td><input style={inp} type="date" value={x.fecha_inicio || ""} onChange={(e) => set(i, "fecha_inicio", e.target.value)} /></td>
                  <td><input style={inp} type="date" value={x.fecha_fin || ""} min={x.fecha_inicio || undefined} onChange={(e) => set(i, "fecha_fin", e.target.value)} /></td>
                  <td style={{ textAlign: "right", color: x.atrasado ? C.danger : C.text }}>{x.ejecutado} ({x.pct.toFixed(0)}%){x.prog != null && <div style={{ fontSize: 10.5, color: C.muted }}>debería {x.prog.toFixed(0)}%</div>}</td>
                  <td style={{ textAlign: "right", color: pres && g > pres ? C.danger : C.text }}>{$(g)}<div style={{ fontSize: 10.5, color: C.muted }}>{$(pres)}</div></td>
                  <td>
                    {totalDias && x.fecha_inicio && x.fecha_fin ? (
                      <div style={{ position: "relative", height: 14, background: C.bgCard2, borderRadius: 4 }}>
                        <div style={{ position: "absolute", left: `${pos(x.fecha_inicio)}%`, width: `${Math.max(1.5, pos(sumarDias(x.fecha_fin, 1)) - pos(x.fecha_inicio))}%`, top: 0, bottom: 0, background: (x.atrasado ? C.danger : C.blueMid) + "33", borderRadius: 4, overflow: "hidden" }}>
                          <div style={{ width: `${x.pct}%`, height: "100%", background: x.atrasado ? C.danger : C.green }} />
                        </div>
                        {hoy >= ini && hoy <= fin && <div style={{ position: "absolute", left: `${pos(hoy)}%`, top: -2, bottom: -2, width: 2, background: C.warn }} />}
                      </div>
                    ) : <span style={{ color: C.muted, fontSize: 11 }}>sin fechas</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div style={{ fontSize: 13 }}>Avance físico <b>{pct(av.fisico)}</b>{av.programado != null && <> · programado <b>{pct(av.programado)}</b></>} · Costo presupuestado <b>{$(f.costoPresupuestado)}</b> · Contrato <b>{$(valorContrato(obra, items))}</b></div>
        <button onClick={guardarItems} disabled={!sucio} style={btnPrimario(sucio)}>{sucio ? "Guardar cambios" : "Guardado ✓"}</button>
      </div>
    </div>
  );
}

// ── DIARIO DE OBRA ────────────────────────────────────────────────────────────
function Diario({ obra, d, recargar, autorizado = {}, bloqueo = null }) {
  const ejTotal = ejecutadoPorItem(d.diarios);
  const [edit, setEdit] = useState(null);
  const porId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  const nuevo = () => setEdit({ obra_id: obra.id, fecha: hoyCol(), clima: "Soleado", personal: "", actividades: [{ item_id: "", cantidad: "", nota: "" }], novedades: "", fotos: [] });
  const guardarDiario = async () => {
    const acts = edit.actividades.filter((a) => a.item_id && n(a.cantidad) > 0).map((a) => ({ ...a, cantidad: n(a.cantidad) }));
    if (!edit.fecha) { alert("Falta la fecha."); return; }
    if (!acts.length && !edit.novedades?.trim()) { alert("Registra al menos una actividad con su cantidad o una novedad."); return; }
    const g = await guardar("oe_diarios", { ...edit, actividades: acts, personal: edit.personal === "" ? null : +edit.personal });
    if (g) { setEdit(null); recargar(); }
  };
  const fotos = async (files) => {
    const arr = Array.from(files).slice(0, 4 - edit.fotos.length);
    const urls = await Promise.all(arr.map((f) => comprimirFoto(f, 1024, 0.7)));
    setEdit((e) => ({ ...e, fotos: [...e.fotos, ...urls] }));
  };
  const setAct = (i, k, v) => setEdit((e) => ({ ...e, actividades: e.actividades.map((a, j) => (j === i ? { ...a, [k]: v } : a)) }));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ color: C.muted, fontSize: 12.5 }}>Lo que se hizo cada día, con cantidades: de aquí sale el avance de la obra y lo que se puede cobrar.</div>
        {bloqueo ? <span style={{ color: C.danger, fontSize: 12, fontWeight: 700 }}>🔒 {bloqueo}</span> : <button onClick={nuevo} style={btnPrimario()}>+ Diario de hoy</button>}
      </div>
      {!d.diarios.length && <div style={{ color: C.muted, fontSize: 13 }}>Todavía no hay diarios.</div>}
      {d.diarios.map((x) => (
        <div key={x.id} style={{ ...card, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <b style={{ color: C.blue }}>📅 {fecha(x.fecha)}</b>
            <span style={{ color: C.muted, fontSize: 12 }}>{x.clima} · {x.personal ?? "—"} personas · {x.creado_nombre}
              <button onClick={() => setEdit({ ...x, actividades: x.actividades.length ? x.actividades : [{ item_id: "", cantidad: "", nota: "" }] })} style={{ ...BTN_SM, padding: "1px 7px", marginLeft: 6 }}>✏️</button>
              <button onClick={async () => { if (confirm("¿Borrar este diario?") && await borrar("oe_diarios", x.id)) recargar(); }} style={{ ...BTN_SM, padding: "1px 7px", marginLeft: 4, color: C.danger }}>✕</button></span>
          </div>
          {(x.actividades || []).map((a, i) => <div key={i} style={{ fontSize: 12.5, marginTop: 3 }}>• {porId[a.item_id]?.descripcion || "Actividad"}: <b>{a.cantidad} {porId[a.item_id]?.unidad}</b>{a.nota ? ` — ${a.nota}` : ""}</div>)}
          {x.novedades && <div style={{ fontSize: 12.5, marginTop: 6, color: C.warn }}>⚠️ {x.novedades}</div>}
          {x.fotos?.length > 0 && <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>{x.fotos.map((p, i) => <a key={i} href={p} target="_blank" rel="noreferrer"><img src={p} alt="" style={{ width: 90, height: 70, objectFit: "cover", borderRadius: 6 }} /></a>)}</div>}
        </div>
      ))}
      {edit && (
        <Modal titulo="Diario de obra" onClose={() => setEdit(null)} ancho={820}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Fecha", tipo: "date", req: true }} valor={edit.fecha} onChange={(v) => setEdit((e) => ({ ...e, fecha: v }))} />
            <Campo c={{ label: "Clima", tipo: "select", vacio: false, opciones: ["Soleado", "Nublado", "Lluvia", "Lluvia fuerte (se paró la obra)"] }} valor={edit.clima} onChange={(v) => setEdit((e) => ({ ...e, clima: v }))} />
            <Campo c={{ label: "Personal en obra", tipo: "number" }} valor={edit.personal} onChange={(v) => setEdit((e) => ({ ...e, personal: v }))} />
          </div>
          <div style={{ color: C.blue, fontWeight: 700, margin: "12px 0 6px" }}>Actividades ejecutadas hoy</div>
          <div style={{ color: C.muted, fontSize: 11.5, marginBottom: 6 }}>Solo salen las actividades con orden de compra aprobada; no se puede pasar de la cantidad que aprobó el cliente.</div>
          {edit.actividades.map((a, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(200px,2fr) 110px minmax(140px,1fr) 30px", gap: 6, marginBottom: 5 }}>
              <select style={INP} value={a.item_id} onChange={(e) => setAct(i, "item_id", e.target.value)}>
                <option value="">Escoge la actividad...</option>
                {d.items.filter((x) => (autorizado[x.id] || 0) > 0 || x.id === a.item_id).map((x) => <option key={x.id} value={x.id}>{x.descripcion} ({x.unidad}) · OC {autorizado[x.id] || 0}, van {ejTotal[x.id] || 0}</option>)}
              </select>
              <input style={INP} type="number" min="0" step="any" placeholder={`Cantidad ${porId[a.item_id]?.unidad || ""}`} value={a.cantidad} onChange={(e) => setAct(i, "cantidad", e.target.value)} />
              <input style={INP} placeholder="Nota (opcional)" value={a.nota || ""} onChange={(e) => setAct(i, "nota", e.target.value)} />
              <button onClick={() => setEdit((e) => ({ ...e, actividades: e.actividades.filter((_, j) => j !== i) }))} style={{ ...BTN_SM, color: C.danger }}>✕</button>
            </div>
          ))}
          <button onClick={() => setEdit((e) => ({ ...e, actividades: [...e.actividades, { item_id: "", cantidad: "", nota: "" }] }))} style={btnSec()}>+ Actividad</button>
          <div style={{ marginTop: 10 }}><Campo c={{ label: "Novedades (atrasos, faltantes, visitas, lluvias...)", tipo: "textarea" }} valor={edit.novedades} onChange={(v) => setEdit((e) => ({ ...e, novedades: v }))} /></div>
          <div style={{ marginTop: 10 }}>
            {edit.fotos.length < 4 && <label style={{ ...btnSec(), display: "inline-block", cursor: "pointer" }}>📷 Fotos ({edit.fotos.length}/4)<input type="file" accept="image/*" multiple style={{ display: "none" }} onChange={(e) => { fotos(e.target.files); e.target.value = ""; }} /></label>}
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>{edit.fotos.map((p, i) => <div key={i} style={{ position: "relative" }}><img src={p} alt="" style={{ width: 90, height: 70, objectFit: "cover", borderRadius: 6 }} /><button onClick={() => setEdit((e) => ({ ...e, fotos: e.fotos.filter((_, j) => j !== i) }))} style={{ position: "absolute", top: 2, right: 2, background: "#000a", color: "#fff", border: "none", borderRadius: "50%", width: 18, height: 18, fontSize: 10, cursor: "pointer" }}>✕</button></div>)}</div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEdit(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardarDiario} style={btnPrimario()}>Guardar diario</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── ÓRDENES DE COMPRA DEL CLIENTE ─────────────────────────────────────────────
const ESTADOS_OC = { borrador: ["Borrador", C.muted], enviada: ["Esperando aprobación del cliente", C.warn], aprobada: ["Aprobada por el cliente", C.green], rechazada: ["Rechazada por el cliente", C.danger], anulada: ["Anulada", C.danger] };

function OrdenesCompra({ obra, d, cliente, esDirectivo, recargar }) {
  const [edit, setEdit] = useState(null);
  const [registro, setRegistro] = useState(null);
  const [enlace, setEnlace] = useState(null);
  const porId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  const aut = autorizadoPorItem(d.compras);
  const ej = ejecutadoPorItem(d.diarios);
  const siguiente = (d.compras.reduce((m, o) => Math.max(m, o.numero), 0) || 0) + 1;
  const nueva = () => {
    const pend = pendientePorOC(d.items, d.compras);
    if (!pend.length) { alert("Todas las actividades ya están cubiertas por órdenes de compra (aprobadas o en trámite)."); return; }
    setEdit({ obra_id: obra.id, numero: siguiente, numero_cliente: "", fecha: hoyCol(), descripcion: d.compras.length ? "" : `Ejecución de la obra ${obra.nombre}`,
      lineas: pend.map((p) => ({ item_id: p.item.id, sel: true, cantidad: p.cantidad })) });
  };
  const editar = (oc) => setEdit({ ...oc, lineas: d.items.map((it) => { const x = (oc.items || []).find((y) => y.item_id === it.id); return { item_id: it.id, sel: !!x, cantidad: x ? x.cantidad : "" }; }) });
  const lineasOC = (e) => e.lineas.filter((l) => l.sel && n(l.cantidad) > 0 && porId[l.item_id]).map((l) => {
    const it = porId[l.item_id];
    return { item_id: it.id, descripcion: it.descripcion, unidad: it.unidad, cantidad: n(l.cantidad), precio_unitario: n(it.precio_unitario) };
  });
  const guardarOC = async () => {
    const items = lineasOC(edit);
    if (!items.length) { alert("Escoge al menos una actividad con su cantidad."); return; }
    const t = totalesOC(obra, items);
    const { lineas, ...resto } = edit;
    if (await guardar("oe_ordenes_compra", { ...resto, numero: n(resto.numero) || siguiente, numero_cliente: resto.numero_cliente || null, items, base: t.base, total: t.total })) { setEdit(null); recargar(); }
  };
  const enviar = async (oc) => {
    if (!confirm(`Se genera el enlace para que el cliente revise y apruebe la OC ${oc.numero}. Después de enviada ya no se puede modificar. ¿Seguir?`)) return;
    const token = await enviarOC(oc.id);
    if (token) { setEnlace({ oc: { ...oc, estado: "enviada" }, url: enlaceOC(token) }); recargar(); }
  };
  const mensaje = (oc, url) => `Hola${cliente?.contacto ? ` ${cliente.contacto}` : cliente?.nombre ? ` ${cliente.nombre}` : ""}. Le enviamos la orden de compra N.º ${oc.numero} de la obra ${obra.nombre}, por ${$(oc.total)}. Por favor revísela y apruébela en este enlace: ${url}\nHasta que la orden de compra esté aprobada no podemos iniciar los trabajos.\nSYD Inversiones`;
  const pdf = async (oc) => { try { await descargarPDF(htmlOrdenCompra(obra, cliente, oc), `Orden de compra ${oc.numero} - ${obra.nombre}.pdf`.replace(/[\\/:*?"<>|]/g, "-")); } catch (e) { alert("No se pudo generar el PDF: " + e.message); } };
  const anular = async (oc) => {
    const motivo = prompt(`¿Por qué se anula la OC ${oc.numero}? Las actividades que cubría quedan sin autorización.`);
    if (!motivo?.trim()) return;
    if (await guardar("oe_ordenes_compra", { id: oc.id, estado: "anulada", anulada_motivo: motivo.trim() })) recargar();
  };
  const subirSoporte = async (file) => { if (!file) return; const url = await comprimirFoto(file, 1400, 0.75); setRegistro((r) => ({ ...r, soporte_url: url })); };
  const guardarRegistro = async () => {
    const r = registro;
    if (!r.aprobado_por_nombre?.trim()) { alert("Falta el nombre de quien aprobó por el cliente."); return; }
    if (!r.soporte_url?.trim()) { alert("Adjunta el soporte: foto de la OC firmada o enlace al correo / PDF del cliente."); return; }
    if (r.estado === "rechazada" && !r.motivo_rechazo?.trim()) { alert("Escribe el motivo del rechazo."); return; }
    if (await guardar("oe_ordenes_compra", { id: r.id, estado: r.estado, aprobado_por_nombre: r.aprobado_por_nombre.trim(), aprobado_por_documento: r.aprobado_por_documento || null, aprobado_por_cargo: r.aprobado_por_cargo || null, soporte_url: r.soporte_url.trim(), motivo_rechazo: r.estado === "rechazada" ? r.motivo_rechazo.trim() : null })) { setRegistro(null); recargar(); }
  };
  const tot = edit ? totalesOC(obra, lineasOC(edit)) : null;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
        <div style={{ color: C.muted, fontSize: 12.5, maxWidth: 720 }}>
          Nada se ejecuta sin una <b>orden de compra aprobada por el cliente</b>. Arma la OC con las actividades y cantidades, envíale el enlace al cliente para que la apruebe (o, si la firmó en papel o mandó su propia OC, un Directivo la registra con el soporte). Mientras no esté aprobada, la app no deja iniciar la obra ni registrar diarios, pedidos, gastos ni subcontratos, y en el diario no se puede pasar de la cantidad aprobada.
        </div>
        <button onClick={nueva} style={btnPrimario()}>+ Orden de compra</button>
      </div>

      <div style={{ ...card, padding: 10, overflowX: "auto" }}>
        <div style={{ color: C.blue, fontWeight: 800, marginBottom: 6 }}>Lo que el cliente ha autorizado</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 620 }}>
          <thead><tr style={{ color: C.muted, fontSize: 11 }}><th style={{ textAlign: "left" }}>Actividad</th><th>Und</th><th style={{ textAlign: "right" }}>Presupuesto</th><th style={{ textAlign: "right" }}>Autorizado (OC aprobadas)</th><th style={{ textAlign: "right" }}>Ejecutado</th><th /></tr></thead>
          <tbody>{d.items.map((it) => {
            const a = aut[it.id] || 0, e = ej[it.id] || 0;
            return (
              <tr key={it.id} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: 4 }}>{it.descripcion}</td><td style={{ textAlign: "center" }}>{it.unidad}</td>
                <td style={{ textAlign: "right" }}>{it.cantidad}</td>
                <td style={{ textAlign: "right", fontWeight: 700, color: a <= 0 ? C.danger : a + 1e-9 < n(it.cantidad) ? C.warn : C.green }}>{a}</td>
                <td style={{ textAlign: "right" }}>{e}</td>
                <td style={{ textAlign: "right" }}>{a <= 0 ? <Pill texto="🔒 sin OC" color={C.danger} /> : e >= a - 1e-9 ? <Pill texto="tope de la OC" color={C.warn} /> : <Pill texto="autorizada" color={C.green} />}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>

      {!d.compras.length && <div style={{ color: C.muted, fontSize: 13 }}>Todavía no hay órdenes de compra.</div>}
      {[...d.compras].reverse().map((oc) => {
        const [lbl, col] = ESTADOS_OC[oc.estado];
        return (
          <div key={oc.id} style={{ ...card, padding: 12, borderColor: oc.estado === "aprobada" ? C.green + "66" : C.border }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div><b style={{ color: C.blue }}>OC {oc.numero}</b>{oc.numero_cliente ? <span style={{ color: C.muted }}> · OC del cliente {oc.numero_cliente}</span> : ""} · {fecha(oc.fecha)} <Pill texto={lbl} color={col} /></div>
              <b>{$(oc.total)}</b>
            </div>
            {oc.descripcion && <div style={{ fontSize: 12.5, color: C.muted }}>{oc.descripcion}</div>}
            {(oc.items || []).map((x, i) => <div key={i} style={{ fontSize: 12.5 }}>• {x.descripcion}: {x.cantidad} {x.unidad} × {$(x.precio_unitario)}</div>)}
            {["aprobada", "rechazada"].includes(oc.estado) && (
              <div style={{ fontSize: 12, marginTop: 6, color: oc.estado === "aprobada" ? C.green : C.danger }}>
                {oc.estado === "aprobada" ? "✅ Aprobó" : "❌ Rechazó"}: <b>{oc.aprobado_por_nombre}</b>{oc.aprobado_por_documento ? ` (doc. ${oc.aprobado_por_documento})` : ""}{oc.aprobado_por_cargo ? `, ${oc.aprobado_por_cargo}` : ""} · {fecha(oc.aprobado_at)} · {oc.aprobado_medio === "enlace" ? "por el enlace" : `con soporte registrado por ${oc.registrado_por_nombre}`}
                {oc.soporte_url && <> · <a href={oc.soporte_url} target="_blank" rel="noreferrer">📎 soporte</a></>}
                {oc.motivo_rechazo && <div>Motivo: {oc.motivo_rechazo}</div>}
              </div>
            )}
            {oc.estado === "anulada" && <div style={{ fontSize: 12, color: C.danger, marginTop: 6 }}>Anulada: {oc.anulada_motivo}</div>}
            {oc.estado === "enviada" && oc.token_vence && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 6 }}>Enviada el {fecha(oc.enviada_at)} · el enlace vence el {fecha(oc.token_vence)}</div>}
            <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button onClick={() => pdf(oc)} style={btnSec(C.muted)}>📄 PDF</button>
              {oc.estado === "borrador" && <>
                <button onClick={async () => { if (confirm("¿Borrar esta orden de compra?") && await borrar("oe_ordenes_compra", oc.id)) recargar(); }} style={btnSec(C.danger)}>Borrar</button>
                <button onClick={() => editar(oc)} style={btnSec(C.muted)}>✏️ Editar</button>
                <button onClick={() => enviar(oc)} style={btnPrimario()}>📤 Enviar al cliente</button>
              </>}
              {oc.estado === "enviada" && <>
                <button onClick={async () => { if (confirm("El enlace actual deja de funcionar y la OC vuelve a borrador. ¿Seguir?") && await guardar("oe_ordenes_compra", { id: oc.id, estado: "borrador" })) recargar(); }} style={btnSec(C.muted)}>Retirar envío</button>
                <button onClick={() => setEnlace({ oc, url: enlaceOC(oc.token) })} style={btnSec()}>🔗 Ver enlace</button>
              </>}
              {["borrador", "enviada"].includes(oc.estado) && esDirectivo && <button onClick={() => setRegistro({ id: oc.id, numero: oc.numero, estado: "aprobada", aprobado_por_nombre: cliente?.contacto || "", aprobado_por_documento: "", aprobado_por_cargo: "", soporte_url: "", motivo_rechazo: "" })} style={btnSec(C.green)}>📎 Registrar respuesta con soporte</button>}
              {oc.estado === "aprobada" && esDirectivo && <button onClick={() => anular(oc)} style={btnSec(C.danger)}>Anular</button>}
            </div>
          </div>
        );
      })}

      {edit && (
        <Modal titulo={`Orden de compra ${edit.numero}`} onClose={() => setEdit(null)} ancho={880}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Fecha", tipo: "date" }} valor={edit.fecha} onChange={(v) => setEdit((e) => ({ ...e, fecha: v }))} />
            <Campo c={{ label: "N.º de OC del cliente (si tiene)" }} valor={edit.numero_cliente} onChange={(v) => setEdit((e) => ({ ...e, numero_cliente: v }))} />
            <Campo c={{ label: "Descripción", ancho: 2 }} valor={edit.descripcion} onChange={(v) => setEdit((e) => ({ ...e, descripcion: v }))} />
          </div>
          <div style={{ color: C.blue, fontWeight: 700, margin: "12px 0 6px" }}>Actividades y cantidades que autoriza el cliente</div>
          {edit.lineas.map((l, i) => {
            const it = porId[l.item_id]; if (!it) return null;
            return (
              <div key={l.item_id} style={{ display: "grid", gridTemplateColumns: "24px minmax(200px,2fr) 110px 130px", gap: 6, alignItems: "center", marginBottom: 4, fontSize: 12.5 }}>
                <input type="checkbox" checked={l.sel} onChange={(e) => setEdit((x) => ({ ...x, lineas: x.lineas.map((y, j) => (j === i ? { ...y, sel: e.target.checked } : y)) }))} />
                <span>{it.descripcion} <span style={{ color: C.muted }}>({it.cantidad} {it.unidad} en el presupuesto)</span></span>
                <input style={INP} type="number" min="0" step="any" value={l.cantidad} disabled={!l.sel} onChange={(e) => setEdit((x) => ({ ...x, lineas: x.lineas.map((y, j) => (j === i ? { ...y, cantidad: e.target.value } : y)) }))} />
                <span style={{ textAlign: "right" }}>{l.sel ? $(n(l.cantidad) * n(it.precio_unitario)) : "—"}</span>
              </div>
            );
          })}
          <div style={{ textAlign: "right", fontWeight: 800, color: C.blue, marginTop: 8 }}>Valor de la OC: {$(tot.total)} <span style={{ color: C.muted, fontWeight: 400, fontSize: 12 }}>({obra.forma_precio === "aiu" ? "con AIU e IVA" : "con IVA"})</span></div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEdit(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardarOC} style={btnPrimario()}>Guardar borrador</button>
          </div>
        </Modal>
      )}

      {enlace && (
        <Modal titulo={`Enlace de aprobación — OC ${enlace.oc.numero}`} onClose={() => setEnlace(null)}>
          <div style={{ fontSize: 13, marginBottom: 8 }}>Mándale este enlace al cliente. Ahí ve la orden de compra y la aprueba con su nombre y documento; apenas lo haga, la obra queda habilitada. El enlace vence en 30 días.</div>
          <div style={{ ...INP, wordBreak: "break-all", fontSize: 12, background: C.bgCard2 }}>{enlace.url}</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12, flexWrap: "wrap" }}>
            <button onClick={() => pdf(enlace.oc)} style={btnSec(C.muted)}>📄 PDF</button>
            <button onClick={() => { navigator.clipboard.writeText(mensaje(enlace.oc, enlace.url)); alert("Mensaje con el enlace copiado. Pégalo en el correo o en WhatsApp."); }} style={btnSec()}>📋 Copiar mensaje</button>
            <a href={`https://wa.me/${String(cliente?.telefono || "").replace(/\D/g, "").replace(/^(?=3\d{9}$)/, "57")}?text=${encodeURIComponent(mensaje(enlace.oc, enlace.url))}`} target="_blank" rel="noreferrer" style={{ ...btnPrimario(true, C.green), textDecoration: "none" }}>WhatsApp</a>
          </div>
        </Modal>
      )}

      {registro && (
        <Modal titulo={`Respuesta del cliente a la OC ${registro.numero} (con soporte)`} onClose={() => setRegistro(null)}>
          <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 8 }}>Úsalo cuando el cliente firmó la OC en papel o mandó su propia orden de compra por correo. Queda registrado quién la registró.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Respuesta", tipo: "select", vacio: false, opciones: [["aprobada", "El cliente la aprobó"], ["rechazada", "El cliente la rechazó"]] }} valor={registro.estado} onChange={(v) => setRegistro((r) => ({ ...r, estado: v }))} />
            <Campo c={{ label: "Nombre de quien firmó", req: true }} valor={registro.aprobado_por_nombre} onChange={(v) => setRegistro((r) => ({ ...r, aprobado_por_nombre: v }))} />
            <Campo c={{ label: "Documento" }} valor={registro.aprobado_por_documento} onChange={(v) => setRegistro((r) => ({ ...r, aprobado_por_documento: v }))} />
            <Campo c={{ label: "Cargo" }} valor={registro.aprobado_por_cargo} onChange={(v) => setRegistro((r) => ({ ...r, aprobado_por_cargo: v }))} />
            {registro.estado === "rechazada" && <Campo c={{ label: "Motivo del rechazo", tipo: "textarea", ancho: 2 }} valor={registro.motivo_rechazo} onChange={(v) => setRegistro((r) => ({ ...r, motivo_rechazo: v }))} />}
            <Campo c={{ label: "Soporte: enlace al correo o PDF (Drive)", ancho: 2 }} valor={registro.soporte_url?.startsWith("data:") ? "" : registro.soporte_url} onChange={(v) => setRegistro((r) => ({ ...r, soporte_url: v }))} />
          </div>
          <label style={{ ...btnSec(), display: "inline-block", cursor: "pointer", marginTop: 8 }}>📷 o sube la foto de la OC firmada<input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { subirSoporte(e.target.files[0]); e.target.value = ""; }} /></label>
          {registro.soporte_url?.startsWith("data:") && <img src={registro.soporte_url} alt="" style={{ display: "block", maxWidth: 200, marginTop: 8, borderRadius: 6 }} />}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setRegistro(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardarRegistro} style={btnPrimario(true, registro.estado === "aprobada" ? C.green : C.danger)}>Guardar respuesta</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── ÓRDENES DE CAMBIO ─────────────────────────────────────────────────────────
function OrdenesCambio({ obra, d, recargar }) {
  const [edit, setEdit] = useState(null);
  const [aprobando, setAprobando] = useState(null);
  const valor = (o) => (o.items || []).reduce((s, x) => s + n(x.cantidad) * n(x.precio_unitario), 0);
  const nueva = () => setEdit({ obra_id: obra.id, numero: (d.ordenes.reduce((m, o) => Math.max(m, o.numero), 0) || 0) + 1, descripcion: "", motivo: "", dias_adicionales: 0, items: [{ capitulo: "Obra adicional", descripcion: "", unidad: "m²", cantidad: "", precio_unitario: "", costo_unitario: "" }], estado: "propuesta" });
  const setIt = (i, k, v) => setEdit((e) => ({ ...e, items: e.items.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  const aprobar = async (o) => {
    if (aprobando) return;
    const quien = prompt("¿Quién aprobó el cambio por parte del cliente? (nombre)");
    if (!quien) return;
    setAprobando(o.id);
    try {
      // Primero los ítems y solo si quedaron guardados se marca aprobada. Si un
      // intento anterior ya los insertó (y falló al marcarla), no se repiten.
      if (!d.items.some((x) => x.orden_cambio_id === o.id)) {
        const base = d.items.length;
        const ok = await insertarVarios("oe_obra_items", o.items.filter((x) => x.descripcion && n(x.cantidad)).map((x, i) => ({ obra_id: obra.id, orden: base + i, capitulo: x.capitulo || "Obra adicional", descripcion: `${x.descripcion} (cambio ${o.numero})`, unidad: x.unidad, cantidad: n(x.cantidad), precio_unitario: n(x.precio_unitario), costo_unitario: n(x.costo_unitario), orden_cambio_id: o.id })));
        if (!ok) return;
      }
      const g = await guardar("oe_ordenes_cambio", { id: o.id, estado: "aprobada", aprobado_cliente_por: quien, aprobado_at: new Date().toISOString() });
      if (!g) { recargar(); alert("Los ítems del cambio quedaron guardados, pero no se pudo marcar el cambio como aprobado. Vuelve a darle \"El cliente la aprobó\" (no se duplican)."); return; }
      if (n(o.dias_adicionales) && obra.fecha_fin && !(await guardar("oe_obras", { id: obra.id, fecha_fin: sumarDias(obra.fecha_fin, n(o.dias_adicionales)) }))) alert("El cambio quedó aprobado, pero no se pudo correr la fecha de terminación. Ajústala en Resumen → Editar.");
      recargar();
      alert("Cambio aprobado: sus ítems quedaron en el presupuesto. Para poder ejecutarlos, haz la orden de compra y envíasela al cliente (pestaña Órdenes de compra).");
    } finally { setAprobando(null); }
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
        <div style={{ color: C.muted, fontSize: 12.5 }}>Obra adicional o cambios que pide el cliente. Al aprobarlos se suman al presupuesto y al plazo, y se ejecutan solo cuando el cliente aprueba su orden de compra.</div>
        <button onClick={nueva} style={btnPrimario()}>+ Orden de cambio</button>
      </div>
      {!d.ordenes.length && <div style={{ color: C.muted, fontSize: 13 }}>No hay órdenes de cambio.</div>}
      {d.ordenes.map((o) => (
        <div key={o.id} style={{ ...card, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div><b style={{ color: C.blue }}>Cambio {o.numero}</b> · {o.descripcion} <Pill texto={o.estado === "propuesta" ? "Esperando al cliente" : o.estado === "aprobada" ? `Aprobada por ${o.aprobado_cliente_por}` : "Rechazada"} color={o.estado === "propuesta" ? C.warn : o.estado === "aprobada" ? C.green : C.danger} /></div>
            <div><b>{$(valor(o))}</b> {obra.forma_precio === "aiu" && <span style={{ color: C.muted, fontSize: 11 }}>+ AIU</span>}{n(o.dias_adicionales) ? ` · +${o.dias_adicionales} días` : ""}</div>
          </div>
          {o.motivo && <div style={{ fontSize: 12.5, color: C.muted }}>Motivo: {o.motivo}</div>}
          {(o.items || []).map((x, i) => <div key={i} style={{ fontSize: 12.5 }}>• {x.descripcion}: {x.cantidad} {x.unidad} × {$(x.precio_unitario)}</div>)}
          {o.estado === "propuesta" && <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
            <button onClick={() => setEdit({ ...o })} style={btnSec(C.muted)}>✏️ Editar</button>
            <button onClick={async () => { if (await guardar("oe_ordenes_cambio", { id: o.id, estado: "rechazada" })) recargar(); }} style={btnSec(C.danger)}>El cliente la rechazó</button>
            <button onClick={() => aprobar(o)} disabled={!!aprobando} style={btnPrimario(!aprobando, C.green)}>{aprobando === o.id ? "Guardando..." : "✅ El cliente la aprobó"}</button>
          </div>}
        </div>
      ))}
      {edit && (
        <Modal titulo={`Orden de cambio ${edit.numero}`} onClose={() => setEdit(null)} ancho={880}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Descripción", req: true, ancho: 2 }} valor={edit.descripcion} onChange={(v) => setEdit((e) => ({ ...e, descripcion: v }))} />
            <Campo c={{ label: "Motivo (quién lo pidió y por qué)" }} valor={edit.motivo} onChange={(v) => setEdit((e) => ({ ...e, motivo: v }))} />
            <Campo c={{ label: "Días adicionales de plazo", tipo: "number" }} valor={edit.dias_adicionales} onChange={(v) => setEdit((e) => ({ ...e, dias_adicionales: v }))} />
          </div>
          <div style={{ color: C.blue, fontWeight: 700, margin: "12px 0 6px" }}>Ítems</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(180px,2fr) 70px 80px 110px 110px 30px", gap: 6, fontSize: 11, color: C.muted }}><span>Descripción</span><span>Und</span><span>Cantidad</span><span>Vr. unit. venta</span><span>Costo unit.</span><span /></div>
          {edit.items.map((x, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(180px,2fr) 70px 80px 110px 110px 30px", gap: 6, marginBottom: 4 }}>
              <input style={INP} value={x.descripcion} onChange={(e) => setIt(i, "descripcion", e.target.value)} />
              <select style={INP} value={x.unidad} onChange={(e) => setIt(i, "unidad", e.target.value)}>{UNIDADES_OE.map((u) => <option key={u}>{u}</option>)}</select>
              <input style={INP} type="number" value={x.cantidad} onChange={(e) => setIt(i, "cantidad", e.target.value)} />
              <input style={INP} type="number" value={x.precio_unitario} onChange={(e) => setIt(i, "precio_unitario", e.target.value)} />
              <input style={INP} type="number" value={x.costo_unitario} onChange={(e) => setIt(i, "costo_unitario", e.target.value)} />
              <button onClick={() => setEdit((e) => ({ ...e, items: e.items.filter((_, j) => j !== i) }))} style={{ ...BTN_SM, color: C.danger }}>✕</button>
            </div>
          ))}
          <button onClick={() => setEdit((e) => ({ ...e, items: [...e.items, { capitulo: "Obra adicional", descripcion: "", unidad: "m²", cantidad: "", precio_unitario: "", costo_unitario: "" }] }))} style={btnSec()}>+ Ítem</button>
          <div style={{ textAlign: "right", fontWeight: 800, color: C.blue, marginTop: 8 }}>Valor: {$(valor(edit))}{obra.forma_precio === "aiu" ? " + AIU" : ""}</div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEdit(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={async () => { if (!edit.descripcion.trim()) { alert("Falta la descripción."); return; } const g = await guardar("oe_ordenes_cambio", { ...edit, dias_adicionales: n(edit.dias_adicionales), items: edit.items.map((x) => ({ ...x, cantidad: n(x.cantidad), precio_unitario: n(x.precio_unitario), costo_unitario: n(x.costo_unitario) })) }); if (g) { setEdit(null); recargar(); } }} style={btnPrimario()}>Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── ACTAS DE COBRO ────────────────────────────────────────────────────────────
function ActasCobro({ obra, d, cliente, recargar }) {
  const [edit, setEdit] = useState(null);
  const ej = ejecutadoPorItem(d.diarios);
  const precio = preciosParaCobro(d.items, d.compras);
  const nueva = () => {
    const cob = cobradoPorItem(d.actas, null, true);  // incluye borradores para no proponer dos veces lo mismo
    setEdit({ obra_id: obra.id, numero: (d.actas.reduce((m, a) => Math.max(m, a.numero), 0) || 0) + 1, fecha: hoyCol(), periodo: "", notas: "", estado: "borrador",
      items: d.items.map((it) => ({ item_id: it.id, cantidad: Math.max(0, Math.round(((ej[it.id] || 0) - (cob[it.id] || 0)) * 100) / 100) })) });
  };
  const previas = (a) => d.actas.filter((x) => x.id !== a.id && x.numero < a.numero);
  const calc = edit ? calcularActa(obra, d.items, edit.items, previas(edit), d.compras) : null;
  const guardarActa = async () => {
    const c = calcularActa(obra, d.items, edit.items, previas(edit), d.compras);
    const g = await guardar("oe_actas_cobro", { ...edit, items: edit.items.filter((x) => n(x.cantidad) > 0).map((x) => ({ item_id: x.item_id, cantidad: n(x.cantidad) })), base: c.base, total: c.total, amortizacion: c.amortizacion, retencion: c.retencion, neto: c.neto });
    if (g) { setEdit(null); recargar(); }
  };
  const pdf = async (a) => { try { await descargarPDF(htmlActa(obra, cliente, d.items, a, previas(a), d.compras), `Acta ${a.numero} - ${obra.nombre}.pdf`.replace(/[\\/:*?"<>|]/g, "-")); } catch (e) { alert("No se pudo generar el PDF: " + e.message); } };
  // Al enviarla se recalcula con las actas anteriores ya enviadas (la amortización
  // del anticipo pudo cambiar si había otras en borrador).
  const cambiar = async (a, estado) => {
    let extra = estado === "pagada" ? { pagada_at: hoyCol() } : {};
    if (estado === "enviada") { const c = calcularActa(obra, d.items, a.items || [], previas(a), d.compras); extra = { base: c.base, total: c.total, amortizacion: c.amortizacion, retencion: c.retencion, neto: c.neto }; }
    if (await guardar("oe_actas_cobro", { id: a.id, estado, ...extra })) recargar();
  };
  const porId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
        <div style={{ color: C.muted, fontSize: 12.5 }}>Cortes de obra para cobrarle al cliente. La app propone lo ejecutado según los diarios que falta por cobrar, descuenta la amortización del anticipo ({obra.anticipo_pct}%{obra.anticipo_recibido_at ? "" : ", aún no recibido"}) y la retención de garantía ({obra.retencion_pct}%).</div>
        <button onClick={nueva} style={btnPrimario()}>+ Acta de cobro</button>
      </div>
      {!d.actas.length && <div style={{ color: C.muted, fontSize: 13 }}>No hay actas todavía.</div>}
      {d.actas.map((a) => (
        <div key={a.id} style={{ ...card, padding: 12, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <div>
            <b style={{ color: C.blue }}>Acta {a.numero}</b> · {fecha(a.fecha)}{a.periodo ? ` · ${a.periodo}` : ""} <Pill texto={ESTADOS_ACTA[a.estado][0]} color={ESTADOS_ACTA[a.estado][1]} />
            <div style={{ fontSize: 12, color: C.muted }}>Bruto {$(a.total)} · anticipo −{$(a.amortizacion)} · retención −{$(a.retencion)}</div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <b style={{ fontSize: 15 }}>{$(a.neto)}</b>
            <button onClick={() => pdf(a)} style={btnSec()}>📄 PDF</button>
            {a.estado === "borrador" && <>
              <button onClick={() => setEdit({ ...a, items: d.items.map((it) => ({ item_id: it.id, cantidad: (a.items || []).find((x) => x.item_id === it.id)?.cantidad || 0 })) })} style={btnSec(C.muted)}>✏️</button>
              <button onClick={async () => { if (confirm("¿Borrar esta acta?") && await borrar("oe_actas_cobro", a.id)) recargar(); }} style={btnSec(C.danger)}>✕</button>
              <button onClick={() => cambiar(a, "enviada")} style={btnPrimario(true, C.warn)}>Enviada al cliente</button></>}
            {a.estado === "enviada" && <button onClick={() => cambiar(a, "aprobada")} style={btnPrimario(true, C.blueMid)}>La aprobó el cliente</button>}
            {a.estado === "aprobada" && <button onClick={() => cambiar(a, "pagada")} style={btnPrimario(true, C.green)}>💰 Pagada</button>}
          </div>
        </div>
      ))}
      {edit && (
        <Modal titulo={`Acta de cobro ${edit.numero}`} onClose={() => setEdit(null)} ancho={920}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginBottom: 10 }}>
            <Campo c={{ label: "Fecha", tipo: "date" }} valor={edit.fecha} onChange={(v) => setEdit((e) => ({ ...e, fecha: v }))} />
            <Campo c={{ label: "Periodo", placeholder: "1 al 15 de diciembre" }} valor={edit.periodo} onChange={(v) => setEdit((e) => ({ ...e, periodo: v }))} />
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 12.5, borderCollapse: "collapse" }}>
              <thead><tr style={{ color: C.muted, fontSize: 11 }}><th style={{ textAlign: "left" }}>Ítem</th><th>Contratado</th><th>Ejecutado</th><th>Cobrado antes</th><th>Cobrar ahora</th><th style={{ textAlign: "right" }}>Valor</th></tr></thead>
              <tbody>
                {edit.items.map((x, i) => {
                  const it = porId[x.item_id]; if (!it) return null;
                  const antes = cobradoPorItem(previas(edit))[x.item_id] || 0;
                  const pasa = antes + n(x.cantidad) > (ej[x.item_id] || 0) + 1e-9;
                  return (
                    <tr key={x.item_id} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td>{it.descripcion} <span style={{ color: C.muted }}>({it.unidad})</span></td>
                      <td style={{ textAlign: "center" }}>{it.cantidad}</td><td style={{ textAlign: "center" }}>{ej[x.item_id] || 0}</td><td style={{ textAlign: "center" }}>{antes}</td>
                      <td><input type="number" min="0" step="any" style={{ ...INP, padding: "3px 6px", width: 90, borderColor: pasa ? C.danger : C.border }} value={x.cantidad} onChange={(e) => setEdit((ed) => ({ ...ed, items: ed.items.map((y, j) => (j === i ? { ...y, cantidad: e.target.value } : y)) }))} />{pasa && <div style={{ color: C.danger, fontSize: 10.5 }}>más de lo ejecutado</div>}</td>
                      <td style={{ textAlign: "right" }}>{$(n(x.cantidad) * (precio[x.item_id] ?? n(it.precio_unitario)))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ marginLeft: "auto", maxWidth: 360, marginTop: 10, fontSize: 13 }}>
            {[["Valor ejecutado", calc.base], ...(obra.forma_precio === "aiu" ? [["Administración", calc.admin], ["Imprevistos", calc.imprev], ["Utilidad", calc.util]] : []), ["IVA", calc.iva], ["Valor bruto", calc.total], ["(−) Amortización anticipo", -calc.amortizacion], ["(−) Retención de garantía", -calc.retencion]].map(([l, v]) => <div key={l} style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.muted }}>{l}</span><span>{$(v)}</span></div>)}
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, color: C.blue, fontSize: 15, borderTop: `2px solid ${C.blue}`, marginTop: 4, paddingTop: 4 }}><span>A pagar</span><span>{$(calc.neto)}</span></div>
          </div>
          <Campo c={{ label: "Notas", tipo: "textarea" }} valor={edit.notas} onChange={(v) => setEdit((e) => ({ ...e, notas: v }))} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEdit(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardarActa} disabled={!calc.base} style={btnPrimario(!!calc.base)}>Guardar acta</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── ACTAS DE REUNIÓN ──────────────────────────────────────────────────────────
function Reuniones({ obra, d, recargar }) {
  const [edit, setEdit] = useState(null);
  const [notasIA, setNotasIA] = useState("");
  const [pensando, setPensando] = useState(false);
  const setComp = (i, k, v) => setEdit((e) => ({ ...e, compromisos: e.compromisos.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));
  const armarIA = async () => {
    setPensando(true);
    const r = await asistenteIA("acta", notasIA);
    setPensando(false);
    if (!r) { alert("El asistente con IA no está activado todavía. Escribe el acta a mano."); return; }
    setEdit((e) => ({ ...e, temas: r.temas || e.temas, asistentes: r.asistentes || e.asistentes, compromisos: (r.compromisos || []).map((c) => ({ texto: c.texto, responsable: c.responsable || "", fecha: c.fecha || "", hecho: false })) }));
  };
  const marcar = async (r, i, hecho) => { if (await guardar("oe_actas_reunion", { id: r.id, compromisos: r.compromisos.map((c, j) => (j === i ? { ...c, hecho } : c)) })) recargar(); };
  const hoy = hoyCol();
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ color: C.muted, fontSize: 12.5 }}>Lo que se habló en cada reunión de obra y los compromisos con responsable y fecha. Los vencidos salen en las alertas.</div>
        <button onClick={() => { setNotasIA(""); setEdit({ obra_id: obra.id, fecha: hoy, asistentes: "", temas: "", compromisos: [] }); }} style={btnPrimario()}>+ Acta de reunión</button>
      </div>
      {!d.reuniones.length && <div style={{ color: C.muted, fontSize: 13 }}>No hay actas de reunión.</div>}
      {d.reuniones.map((r) => (
        <div key={r.id} style={{ ...card, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><b style={{ color: C.blue }}>🤝 {fecha(r.fecha)}</b>
            <span><button onClick={() => setEdit({ ...r })} style={{ ...BTN_SM, padding: "1px 7px" }}>✏️</button><button onClick={async () => { if (confirm("¿Borrar esta acta?") && await borrar("oe_actas_reunion", r.id)) recargar(); }} style={{ ...BTN_SM, padding: "1px 7px", marginLeft: 4, color: C.danger }}>✕</button></span></div>
          {r.asistentes && <div style={{ fontSize: 12, color: C.muted }}>Asistentes: {r.asistentes}</div>}
          {r.temas && <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap", marginTop: 4 }}>{r.temas}</div>}
          {(r.compromisos || []).map((c, i) => (
            <label key={i} style={{ display: "flex", gap: 6, fontSize: 12.5, marginTop: 3, color: !c.hecho && c.fecha && c.fecha < hoy ? C.danger : C.text, textDecoration: c.hecho ? "line-through" : "none" }}>
              <input type="checkbox" checked={!!c.hecho} onChange={(e) => marcar(r, i, e.target.checked)} /> {c.texto}{c.responsable ? ` — ${c.responsable}` : ""}{c.fecha ? ` (${fecha(c.fecha)})` : ""}
            </label>
          ))}
        </div>
      ))}
      {edit && (
        <Modal titulo="Acta de reunión" onClose={() => setEdit(null)} ancho={820}>
          {!edit.id && <div style={{ background: C.green + "10", borderRadius: 10, padding: 10, marginBottom: 10 }}>
            <div style={{ fontSize: 12.5, marginBottom: 4 }}>✨ Pega tus notas sueltas (o la transcripción de una nota de voz) y la IA arma el acta con los compromisos:</div>
            <textarea style={{ ...INP, minHeight: 60 }} value={notasIA} onChange={(e) => setNotasIA(e.target.value)} />
            <button onClick={armarIA} disabled={!notasIA.trim() || pensando} style={{ ...btnSec(C.green), marginTop: 6 }}>{pensando ? "Armando..." : "Armar el acta"}</button>
          </div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Fecha", tipo: "date" }} valor={edit.fecha} onChange={(v) => setEdit((e) => ({ ...e, fecha: v }))} />
            <Campo c={{ label: "Asistentes" }} valor={edit.asistentes} onChange={(v) => setEdit((e) => ({ ...e, asistentes: v }))} />
            <Campo c={{ label: "Temas tratados", tipo: "textarea", ancho: 2 }} valor={edit.temas} onChange={(v) => setEdit((e) => ({ ...e, temas: v }))} />
          </div>
          <div style={{ color: C.blue, fontWeight: 700, margin: "10px 0 6px" }}>Compromisos</div>
          {edit.compromisos.map((c, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(200px,2fr) 150px 140px 30px", gap: 6, marginBottom: 4 }}>
              <input style={INP} placeholder="Qué" value={c.texto} onChange={(e) => setComp(i, "texto", e.target.value)} />
              <input style={INP} placeholder="Responsable" value={c.responsable} onChange={(e) => setComp(i, "responsable", e.target.value)} />
              <input style={INP} type="date" value={c.fecha} onChange={(e) => setComp(i, "fecha", e.target.value)} />
              <button onClick={() => setEdit((e) => ({ ...e, compromisos: e.compromisos.filter((_, j) => j !== i) }))} style={{ ...BTN_SM, color: C.danger }}>✕</button>
            </div>
          ))}
          <button onClick={() => setEdit((e) => ({ ...e, compromisos: [...e.compromisos, { texto: "", responsable: "", fecha: "", hecho: false }] }))} style={btnSec()}>+ Compromiso</button>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setEdit(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={async () => { const g = await guardar("oe_actas_reunion", { ...edit, compromisos: edit.compromisos.filter((c) => c.texto.trim()).map((c) => ({ ...c, fecha: c.fecha || null })) }); if (g) { setEdit(null); recargar(); } }} style={btnPrimario()}>Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ── INFORME PARA EL CLIENTE ───────────────────────────────────────────────────
function InformeCliente({ obra, d, cliente }) {
  const hoy = hoyCol();
  const [desde, setDesde] = useState(sumarDias(hoy, -6));
  const [hasta, setHasta] = useState(hoy);
  const diariosSemana = d.diarios.filter((x) => x.fecha >= desde && x.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const av = avanceObra(d.items, d.diarios.filter((x) => x.fecha <= hasta), hasta);
  const porId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  const hecho = {}; diariosSemana.forEach((x) => (x.actividades || []).forEach((a) => { hecho[a.item_id] = (hecho[a.item_id] || 0) + n(a.cantidad); }));
  const resumenAuto = useMemo(() => {
    const lineas = Object.entries(hecho).map(([id, c]) => `• ${porId[id]?.descripcion}: ${c} ${porId[id]?.unidad}`);
    return `Esta semana se trabajaron ${diariosSemana.length} días en la obra. La obra va en ${av.fisico.toFixed(1)}% de avance${av.programado != null ? ` (programado ${av.programado.toFixed(1)}%)` : ""}.\n${lineas.length ? `Se ejecutó:\n${lineas.join("\n")}` : ""}`;
  }, [desde, hasta, d.diarios]);
  const [texto, setTexto] = useState(null);
  const [proximos, setProximos] = useState("");
  useEffect(() => { setTexto(null); }, [desde, hasta]);
  const txt = texto ?? resumenAuto;
  const copiar = () => { navigator.clipboard.writeText(`*Informe de obra — ${obra.nombre}*\nSemana del ${desde} al ${hasta}\n\n${txt}${proximos ? `\n\n*Próximos pasos:*\n${proximos}` : ""}\n\nSYD Inversiones`); alert("Texto copiado. Pégalo en WhatsApp o en el correo al cliente."); };
  return (
    <div>
      <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 10 }}>Resumen semanal para el cliente con avance, fotos y próximos pasos. Revísalo, ajústalo y luego descárgalo o cópialo para mandarlo tú.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginBottom: 10 }}>
        <Campo c={{ label: "Desde", tipo: "date" }} valor={desde} onChange={setDesde} />
        <Campo c={{ label: "Hasta", tipo: "date" }} valor={hasta} onChange={setHasta} />
      </div>
      <Campo c={{ label: "Resumen (puedes editarlo)", tipo: "textarea" }} valor={txt} onChange={setTexto} />
      <div style={{ marginTop: 8 }}><Campo c={{ label: "Próximos pasos", tipo: "textarea", placeholder: "La próxima semana: enchape de baños y pintura de alcobas." }} valor={proximos} onChange={setProximos} /></div>
      <div style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>Incluye {diariosSemana.flatMap((x) => x.fotos || []).length} fotos de los diarios de la semana (máximo 6).</div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
        <button onClick={copiar} style={btnSec()}>📋 Copiar texto</button>
        <button onClick={async () => { try { await descargarPDF(htmlInformeCliente(obra, cliente, { desde, hasta, avance: av, diarios: diariosSemana, proximos, texto: txt }), `Informe ${obra.nombre} ${hasta}.pdf`.replace(/[\\/:*?"<>|]/g, "-")); } catch (e) { alert("No se pudo generar el PDF: " + e.message); } }} style={btnPrimario()}>📄 Descargar PDF</button>
      </div>
    </div>
  );
}

// ── OBRA ──────────────────────────────────────────────────────────────────────
export function ObraDetalle({ obraId, usuario, usuarios, onVolver, onCambio }) {
  const [obra, setObra] = useState(null);
  const [d, setD] = useState(null);
  const [cliente, setCliente] = useState(null);
  const [tab, setTab] = useState("resumen");
  const [error, setError] = useState(null);
  const [iniciando, setIniciando] = useState(false);
  // Si algo no carga se muestra el error con "Reintentar": nunca listas vacías
  // que parezcan "no hay datos" ni un "Cargando" infinito.
  const cargar = async () => {
    setError(null);
    try {
      const { supabase } = await import("../../supabase.js");
      const [{ data: o, error: eo }, datos, clientes] = await Promise.all([supabase.from("oe_obras").select("*").eq("id", obraId).single(), loadObraCompleta(obraId), loadClientes()]);
      if (eo || !o) { setError(eo?.message || "No se encontró la obra."); return; }
      const fallaron = Object.entries(datos).filter(([, v]) => v == null).map(([k]) => k);
      if (fallaron.length || !clientes) { setError(`No se pudo cargar: ${[...fallaron, ...(clientes ? [] : ["clientes"])].join(", ")}.`); return; }
      setObra(o); setD(datos);
      setCliente(clientes.find((c) => c.id === o.cliente_id) || null);
    } catch (e) { setError(e.message || String(e)); }
  };
  useEffect(() => { setObra(null); setD(null); cargar(); }, [obraId]);
  if (error) return (
    <div>
      <button onClick={onVolver} style={{ ...BTN_SM, padding: "6px 12px", marginBottom: 12 }}>← Obras</button>
      <div style={{ background: C.danger + "10", border: `1px solid ${C.danger}55`, borderRadius: 10, padding: "12px 14px", fontSize: 13 }}>
        ⚠️ No se pudo cargar la obra. {error}
        <div style={{ marginTop: 8 }}><button onClick={cargar} style={btnPrimario()}>Reintentar</button></div>
      </div>
    </div>
  );
  if (!obra || !d) return <div style={{ color: C.muted }}>Cargando obra...</div>;
  const recargar = () => { cargar(); onCambio?.(); };
  const guardarYRecargar = (tabla, extra = {}) => async (f) => { const g = await guardar(tabla, { obra_id: obra.id, ...extra, ...f }); if (g) recargar(); return !!g; };
  const borrarYRecargar = (tabla) => async (id) => { if (await borrar(tabla, id)) recargar(); };
  const conOC = tieneOC(d.compras);
  const aut = autorizadoPorItem(d.compras);
  const bloqueo = conOC ? null : "Falta la orden de compra aprobada por el cliente";
  const itemsOpc = d.items.filter((x) => (aut[x.id] || 0) > 0).map((x) => [x.id, x.descripcion]);
  const porItem = Object.fromEntries(d.items.map((x) => [x.id, x.descripcion]));
  const pagadoSub = {}; d.gastos.forEach((g) => { if (g.subcontrato_id) pagadoSub[g.subcontrato_id] = (pagadoSub[g.subcontrato_id] || 0) + n(g.valor); });
  const esDirectivo = usuario.rol === "Directivo";
  const alertas = alertasObra(obra, d, hoyCol());
  const est = ESTADOS_OBRA[obra.estado];
  const tabs = [["resumen", `📊 Resumen${alertas.length ? ` (${alertas.length})` : ""}`], ["compras", `🧾 Órdenes de compra${conOC ? "" : " 🔒"}`], ["cronograma", "📐 Presupuesto y cronograma"], ["diario", "📝 Diario"], ["pedidos", "📦 Pedidos"], ["gastos", "💸 Gastos"],
    ["subcontratos", "🤝 Subcontratistas"], ["cambios", "🔁 Órdenes de cambio"], ["actas", "💰 Actas de cobro"], ["rfi", "❓ Consultas técnicas"], ["reuniones", "🗣️ Reuniones"], ["sst", "🦺 Seguridad y personal"], ["informe", "📨 Informe al cliente"]];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <button onClick={onVolver} style={{ ...BTN_SM, padding: "6px 12px" }}>← Obras</button>
        <div style={{ textAlign: "right" }}>
          <div style={{ color: C.blue, fontWeight: 800, fontSize: 17 }}>{obra.nombre} <Pill texto={est.label} color={est.color} /></div>
          <div style={{ color: C.muted, fontSize: 12 }}>{cliente?.nombre || "Sin cliente"} · responsable {obra.responsable_nombre || "—"}</div>
        </div>
      </div>
      {!conOC && !["terminada", "liquidada"].includes(obra.estado) && (
        <div style={{ background: C.danger + "10", border: `1px solid ${C.danger}55`, borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span>🔒 <b>Sin orden de compra aprobada por el cliente.</b> {d.compras.some((o) => o.estado === "enviada") ? "Ya se le envió; en cuanto la apruebe se habilita la obra." : "Arma la OC y envíasela al cliente."} Mientras tanto no se puede iniciar la obra ni registrar diarios, pedidos, gastos ni subcontratos.</span>
          {tab !== "compras" && <button onClick={() => setTab("compras")} style={btnPrimario()}>🧾 Ir a órdenes de compra</button>}
        </div>
      )}
      {obra.estado === "por_iniciar" && conOC && (
        <div style={{ background: C.blueMid + "10", border: `1px solid ${C.blueMid}44`, borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span>Para arrancar: pon las fechas de cada actividad en <b>Presupuesto y cronograma</b>, registra el <b>anticipo</b> cuando llegue y al <b>personal con su ARL</b>.</span>
          <button disabled={iniciando} onClick={async () => { setIniciando(true); if (await guardar("oe_obras", { id: obra.id, estado: "en_ejecucion", fecha_inicio: obra.fecha_inicio || hoyCol() })) { await casaEnConstruccion(obra.id); recargar(); } setIniciando(false); }} style={btnPrimario(!iniciando, C.green)}>{iniciando ? "Iniciando..." : "▶️ Iniciar obra"}</button>
        </div>
      )}
      <SubTabs tabs={tabs} activo={tab} onChange={setTab} />
      {tab === "resumen" && <Resumen obra={obra} d={d} cliente={cliente} usuarios={usuarios} onGuardarObra={async (e) => { const g = await guardar("oe_obras", e); if (g && g.estado === "en_ejecucion" && obra.estado !== "en_ejecucion") await casaEnConstruccion(obra.id); if (g) recargar(); return !!g; }} />}
      {tab === "compras" && <OrdenesCompra obra={obra} d={d} cliente={cliente} esDirectivo={esDirectivo} recargar={recargar} />}
      {tab === "cronograma" && <Cronograma obra={obra} d={d} recargar={recargar} />}
      {tab === "diario" && <Diario obra={obra} d={d} recargar={recargar} autorizado={aut} bloqueo={bloqueo} />}
      {tab === "pedidos" && (
        <Registros titulo="Pedidos de materiales" ayuda="El ingeniero pide, un Directivo aprueba y luego se marca comprado (queda como gasto) y entregado."
          campos={[{ k: "material", label: "Material", req: true }, { k: "item_id", label: "Para la actividad", tipo: "select", opciones: itemsOpc }, { k: "cantidad", label: "Cantidad", tipo: "number" }, { k: "unidad", label: "Unidad" },
            { k: "proveedor", label: "Proveedor" }, { k: "valor_estimado", label: "Valor estimado", tipo: "money" }, { k: "fecha_necesaria", label: "Se necesita para", tipo: "date" }, { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 }]}
          nuevo={{ material: "", estado: "solicitado" }} filas={d.pedidos} bloqueado={bloqueo}
          puedeEditar={(f) => f.estado === "solicitado"}
          columnas={[{ label: "Material", v: (f) => <>{f.material}<div style={{ color: C.muted, fontSize: 11 }}>{porItem[f.item_id] || ""}</div></> }, { label: "Cantidad", v: (f) => `${f.cantidad ?? ""} ${f.unidad || ""}` },
            { label: "Para", v: (f) => fecha(f.fecha_necesaria) }, { label: "Valor", der: true, v: (f) => f.valor_real != null ? $(f.valor_real) : f.valor_estimado ? `~${$(f.valor_estimado)}` : "—" },
            { label: "Estado", v: (f) => <><Pill texto={ESTADOS_PEDIDO[f.estado][0]} color={ESTADOS_PEDIDO[f.estado][1]} />{f.aprobado_por_nombre && <div style={{ color: C.muted, fontSize: 10.5 }}>{f.aprobado_por_nombre}</div>}</> }]}
          acciones={(f) => <>
            {f.estado === "solicitado" && esDirectivo && <><button onClick={async () => { if (await guardar("oe_pedidos", { id: f.id, estado: "aprobado" })) recargar(); }} style={{ ...BTN_SM, padding: "2px 8px", color: C.green }}>✅ Aprobar</button><button onClick={async () => { if (await guardar("oe_pedidos", { id: f.id, estado: "rechazado" })) recargar(); }} style={{ ...BTN_SM, padding: "2px 8px", color: C.danger, marginLeft: 4 }}>Rechazar</button></>}
            {f.estado === "aprobado" && <button onClick={async () => { const v = prompt("¿Cuánto costó la compra? (queda como gasto de la obra)", f.valor_estimado || ""); if (v === null || !+v) return; if (await guardar("oe_pedidos", { id: f.id, estado: "comprado", valor_real: +v }) && await guardar("oe_gastos", { obra_id: obra.id, tipo: "material", item_id: f.item_id, pedido_id: f.id, descripcion: `${f.material}${f.cantidad ? ` (${f.cantidad} ${f.unidad || ""})` : ""}`, proveedor: f.proveedor, valor: +v, fecha: hoyCol() })) recargar(); }} style={{ ...BTN_SM, padding: "2px 8px", color: C.blue }}>🛒 Comprado</button>}
            {f.estado === "comprado" && <button onClick={async () => { if (await guardar("oe_pedidos", { id: f.id, estado: "entregado" })) recargar(); }} style={{ ...BTN_SM, padding: "2px 8px", color: C.green }}>📦 Entregado</button>}
          </>}
          onGuardar={guardarYRecargar("oe_pedidos")} onBorrar={borrarYRecargar("oe_pedidos")} />
      )}
      {tab === "gastos" && (
        <Registros titulo="Gastos reales de la obra" ayuda="Todo lo que se paga: materiales, nómina, subcontratos, equipos. Con esto se calcula la utilidad real, actividad por actividad."
          campos={[{ k: "fecha", label: "Fecha", tipo: "date", req: true }, { k: "tipo", label: "Tipo", tipo: "select", vacio: false, opciones: TIPOS_GASTO }, { k: "descripcion", label: "Descripción", req: true, ancho: 2 },
            { k: "valor", label: "Valor", tipo: "money", req: true }, { k: "proveedor", label: "Proveedor / a quién" }, { k: "item_id", label: "Actividad", tipo: "select", opciones: itemsOpc, vacio: "General de la obra" },
            { k: "subcontrato_id", label: "Pago a subcontratista", tipo: "select", opciones: d.subcontratos.map((s) => [s.id, s.subcontratista]), vacio: "No" }, { k: "soporte_url", label: "Enlace al soporte (Drive)" }]}
          nuevo={{ fecha: hoyCol(), tipo: "material", descripcion: "", valor: "" }} filas={d.gastos} bloqueado={bloqueo}
          columnas={[{ label: "Fecha", v: (f) => fecha(f.fecha) }, { label: "Tipo", v: (f) => TIPOS_GASTO.find((t) => t[0] === f.tipo)?.[1] }, { label: "Descripción", v: (f) => <>{f.descripcion}{f.soporte_url && <> <a href={f.soporte_url} target="_blank" rel="noreferrer">📎</a></>}<div style={{ color: C.muted, fontSize: 11 }}>{[f.proveedor, porItem[f.item_id]].filter(Boolean).join(" · ")}</div></> },
            { label: "Valor", der: true, v: (f) => $(f.valor) }, { label: "Registró", v: (f) => <span style={{ color: C.muted, fontSize: 11 }}>{f.creado_nombre}</span> }]}
          onGuardar={guardarYRecargar("oe_gastos")} onBorrar={borrarYRecargar("oe_gastos")} />
      )}
      {tab === "subcontratos" && (
        <Registros titulo="Subcontratistas" ayuda="Contrato, póliza (avisa 15 días antes de vencerse) y retención de garantía. Los pagos se registran en Gastos escogiendo el subcontratista."
          campos={[{ k: "subcontratista", label: "Subcontratista", req: true }, { k: "nit", label: "NIT / C.C." }, { k: "telefono", label: "Teléfono" }, { k: "objeto", label: "Objeto (qué hace)", ancho: 2 },
            { k: "valor", label: "Valor del contrato", tipo: "money" }, { k: "retencion_pct", label: "Retención de garantía %", tipo: "number" },
            { k: "poliza_numero", label: "Póliza N.º" }, { k: "poliza_aseguradora", label: "Aseguradora" }, { k: "poliza_vence", label: "Póliza vence", tipo: "date" },
            { k: "estado", label: "Estado", tipo: "select", vacio: false, opciones: [["activo", "Activo"], ["terminado", "Terminado"], ["liquidado", "Liquidado"]] }, { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 }]}
          nuevo={{ subcontratista: "", retencion_pct: 5, estado: "activo" }} filas={d.subcontratos} bloqueado={bloqueo}
          columnas={[{ label: "Subcontratista", v: (f) => <>{f.subcontratista}<div style={{ color: C.muted, fontSize: 11 }}>{f.objeto}</div></> }, { label: "Contrato", der: true, v: (f) => $(f.valor) },
            { label: "Pagado", der: true, v: (f) => <>{$(pagadoSub[f.id] || 0)}<div style={{ color: C.muted, fontSize: 11 }}>saldo {$(n(f.valor) - (pagadoSub[f.id] || 0))}</div></> },
            { label: "Retención", der: true, v: (f) => $((pagadoSub[f.id] || 0) * n(f.retencion_pct) / 100) },
            { label: "Póliza", v: (f) => !f.poliza_vence ? <Pill texto="sin póliza" color={C.warn} /> : <Pill texto={`vence ${fecha(f.poliza_vence)}`} color={f.poliza_vence < hoyCol() ? C.danger : f.poliza_vence <= sumarDias(hoyCol(), 15) ? C.warn : C.green} /> },
            { label: "Estado", v: (f) => f.estado }]}
          onGuardar={guardarYRecargar("oe_subcontratos")} onBorrar={borrarYRecargar("oe_subcontratos")} />
      )}
      {tab === "cambios" && <OrdenesCambio obra={obra} d={d} recargar={recargar} />}
      {tab === "actas" && <ActasCobro obra={obra} d={d} cliente={cliente} recargar={recargar} />}
      {tab === "rfi" && (
        <Registros titulo="Consultas técnicas (RFI)" ayuda="Preguntas al cliente, al diseñador o a la interventoría, con fecha límite. Si se vence sin respuesta, sale en las alertas."
          campos={[{ k: "numero", label: "N.º", tipo: "number", req: true }, { k: "pregunta", label: "Pregunta", tipo: "textarea", req: true, ancho: 2 }, { k: "dirigido_a", label: "Dirigida a" }, { k: "responsable", label: "Responsable de hacer el seguimiento" },
            { k: "fecha_limite", label: "Fecha límite de respuesta", tipo: "date" }, { k: "estado", label: "Estado", tipo: "select", vacio: false, opciones: [["abierta", "Abierta"], ["respondida", "Respondida"], ["cerrada", "Cerrada"]] },
            { k: "respuesta", label: "Respuesta", tipo: "textarea", ancho: 2 }, { k: "adjunto_url", label: "Enlace a planos o soporte" }]}
          nuevo={{ numero: (d.rfi.reduce((m, r) => Math.max(m, r.numero), 0) || 0) + 1, pregunta: "", estado: "abierta" }} filas={d.rfi}
          columnas={[{ label: "N.º", v: (f) => f.numero }, { label: "Pregunta", v: (f) => <>{f.pregunta}{f.respuesta && <div style={{ color: C.green, fontSize: 11.5 }}>↳ {f.respuesta}</div>}</> }, { label: "A", v: (f) => f.dirigido_a },
            { label: "Límite", v: (f) => <span style={{ color: f.estado === "abierta" && f.fecha_limite && f.fecha_limite < hoyCol() ? C.danger : C.text }}>{fecha(f.fecha_limite)}</span> }, { label: "Estado", v: (f) => f.estado }]}
          onGuardar={guardarYRecargar("oe_rfi")} onBorrar={borrarYRecargar("oe_rfi")} />
      )}
      {tab === "reuniones" && <Reuniones obra={obra} d={d} recargar={recargar} />}
      {tab === "sst" && (
        <div style={{ display: "grid", gap: 20 }}>
          <Registros titulo="Personal en obra" ayuda="Nadie trabaja sin ARL vigente y seguridad social del mes anterior pagada: si falta, sale una alerta roja."
            campos={[{ k: "nombre", label: "Nombre", req: true }, { k: "cedula", label: "Cédula" }, { k: "cargo", label: "Cargo", placeholder: "Oficial, ayudante..." }, { k: "empresa", label: "Empresa", placeholder: "SYD o el subcontratista" },
              { k: "arl_hasta", label: "ARL vigente hasta", tipo: "date" }, { k: "pila_mes", label: "Último mes de seguridad social pagado", tipo: "month" }, { k: "activo", label: "En obra", tipo: "bool", texto: "Trabajando en la obra" }]}
            nuevo={{ nombre: "", activo: true }} filas={d.personal}
            columnas={[{ label: "Nombre", v: (f) => <>{f.nombre}<div style={{ color: C.muted, fontSize: 11 }}>{[f.cargo, f.empresa].filter(Boolean).join(" · ")}</div></> }, { label: "Cédula", v: (f) => f.cedula },
              { label: "ARL", v: (f) => <Pill texto={f.arl_hasta ? `hasta ${fecha(f.arl_hasta)}` : "sin ARL"} color={!f.arl_hasta || f.arl_hasta < hoyCol() ? C.danger : C.green} /> }, { label: "Seg. social", v: (f) => f.pila_mes || "—" }, { label: "Estado", v: (f) => f.activo ? "En obra" : "Retirado" }]}
            onGuardar={guardarYRecargar("oe_personal")} onBorrar={borrarYRecargar("oe_personal")} />
          <Registros titulo="Registros de seguridad (SST)" ayuda="Charlas de seguridad, inspecciones, entrega de EPP e incidentes."
            campos={[{ k: "fecha", label: "Fecha", tipo: "date", req: true }, { k: "tipo", label: "Tipo", tipo: "select", vacio: false, opciones: [["charla", "Charla de seguridad"], ["inspeccion", "Inspección"], ["entrega_epp", "Entrega de EPP"], ["incidente", "Incidente / accidente"]] },
              { k: "descripcion", label: "Descripción", tipo: "textarea", req: true, ancho: 2 }, { k: "asistentes", label: "Asistentes / involucrados", ancho: 2 }, { k: "acciones", label: "Acciones tomadas", tipo: "textarea", ancho: 2 }]}
            nuevo={{ fecha: hoyCol(), tipo: "charla", descripcion: "" }} filas={d.sst}
            columnas={[{ label: "Fecha", v: (f) => fecha(f.fecha) }, { label: "Tipo", v: (f) => <span style={{ color: f.tipo === "incidente" ? C.danger : C.text }}>{({ charla: "Charla", inspeccion: "Inspección", entrega_epp: "Entrega EPP", incidente: "Incidente" })[f.tipo]}</span> }, { label: "Descripción", v: (f) => f.descripcion }, { label: "Asistentes", v: (f) => f.asistentes }]}
            onGuardar={guardarYRecargar("oe_sst")} onBorrar={borrarYRecargar("oe_sst")} />
        </div>
      )}
      {tab === "informe" && <InformeCliente obra={obra} d={d} cliente={cliente} />}
    </div>
  );
}
