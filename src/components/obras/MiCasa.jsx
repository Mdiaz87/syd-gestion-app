import { useState, useEffect } from "react";
import { C, INP, BTN_SM } from "../../lib/constants.js";
import { loadCasas, loadClientes, guardar, borrar, obraDeCasa } from "../../lib/obrasApi.js";
import { estadoCasa, planConEstado, generarCuotas, fechaCO } from "../../lib/obrasCalc.js";
import { Registros, Pill, Kpi, Alertas, Modal, Campo, $, pct, hoyCol, n, btnPrimario, btnSec } from "./comunes.jsx";

// ── MI CASA CON SYD ───────────────────────────────────────────────────────────
// Casas que SYD construye a clientes de sus lotes, financiadas al 0% (pedido
// de Miguel, 2026-12-04). La construcción arranca cuando el cliente paga el %
// pactado del contrato (lote + casa). Aquí se lleva el plan de pagos, lo que ha
// pagado, la mora y la fecha en que llegará al %. Un mes antes sale la alerta.
// El inicio lo aprueba un Directivo y de ahí se crea la obra en Obras externas.

export const ESTADOS_CASA = {
  recaudo: { label: "Recaudando", color: C.blueMid },
  lista: { label: "Lista para aprobar", color: C.warn },
  aprobada: { label: "Inicio aprobado", color: C.green },
  construccion: { label: "En construcción", color: C.blue },
  entregada: { label: "Entregada", color: C.green },
  desistida: { label: "Desistida", color: C.muted },
};
const COLOR_CUOTA = { pagada: C.green, parcial: C.warn, vencida: C.danger, pendiente: C.muted };
const fechaLarga = (iso) => iso ? new Date(`${fechaCO(iso)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
// Valores que mueven el % pagado que ve el Directivo al aprobar el inicio: solo los cambia un Directivo.
const SOLO_DIRECTIVO = ["valor_lote", "lote_pagado", "valor_casa", "valor_casa_actualizado", "umbral_pct"];

const CAMPOS_CASA = [
  { k: "proyecto", label: "Proyecto", req: true, placeholder: "Vivante Parque Residencial" },
  { k: "lote", label: "Lote", req: true, placeholder: "Lote 14 Mz R" },
  { k: "tipologia", label: "Tipología", placeholder: "2 pisos" },
  { k: "responsable_nombre", label: "Quién lleva el recaudo", placeholder: "Mary Sierra" },
  { k: "valor_lote", label: "Valor del lote", tipo: "money" },
  { k: "lote_pagado", label: "Pagado del lote", tipo: "money" },
  { k: "valor_casa", label: "Valor de la casa (contrato)", tipo: "money" },
  { k: "valor_casa_actualizado", label: "Valor de la casa actualizado (IPC)", tipo: "money" },
  { k: "umbral_pct", label: "% del contrato para iniciar", tipo: "number" },
  { k: "plazo_meses", label: "Plazo de construcción (meses)", tipo: "number" },
  { k: "fecha_promesa", label: "Fecha de la promesa", tipo: "date" },
  { k: "fecha_otrosi", label: "Fecha del otrosí", tipo: "date" },
  { k: "fecha_escritura", label: "Fecha límite de escritura", tipo: "date" },
  { k: "dia_pago", label: "Día de pago de la cuota", tipo: "number" },
  { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 },
];

function Barra({ pctPagado, umbral }) {
  return (
    <div style={{ position: "relative", height: 12, background: C.bgCard2, borderRadius: 8, margin: "8px 0 16px" }}>
      <div style={{ width: `${Math.min(100, pctPagado)}%`, height: "100%", background: pctPagado >= umbral ? C.green : C.blueMid, borderRadius: 8 }} />
      <div style={{ position: "absolute", left: `${umbral}%`, top: -4, bottom: -4, width: 2, background: C.danger }} />
      <div style={{ position: "absolute", left: `${umbral}%`, top: 14, fontSize: 10.5, color: C.danger, transform: "translateX(-50%)", whiteSpace: "nowrap" }}>inicio {umbral}%</div>
    </div>
  );
}

function TarjetaCasa({ casa, ec, cliente, onClick }) {
  const est = ESTADOS_CASA[casa.estado];
  return (
    <div onClick={onClick} style={{ background: C.bgCard, border: `1px solid ${ec.alertas.some((a) => a.nivel === "alta") ? C.danger + "66" : C.border}`, borderRadius: 12, padding: "12px 14px", cursor: "pointer" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div><b style={{ color: C.text }}>{casa.lote} · {casa.proyecto}</b> <Pill texto={est.label} color={est.color} /><div style={{ color: C.muted, fontSize: 12 }}>{cliente || "Sin cliente"} · {casa.tipologia || ""} · recaudo: {casa.responsable_nombre || "sin responsable"}</div></div>
        <div style={{ textAlign: "right", fontSize: 12.5 }}><b style={{ color: C.blue }}>{pct(ec.pctPagado)} pagado</b><div style={{ color: C.muted }}>contrato {$(ec.totalContrato)}</div></div>
      </div>
      <Barra pctPagado={ec.pctPagado} umbral={ec.umbral} />
      <div style={{ display: "flex", gap: 14, fontSize: 12, color: C.muted, flexWrap: "wrap" }}>
        {ec.faltaUmbral > 0 ? <span>Le falta {$(ec.faltaUmbral)} para el {ec.umbral}%</span> : <span style={{ color: C.green }}>Ya llegó al {ec.umbral}%</span>}
        {ec.fechaPlan && ec.faltaUmbral > 0 && <span>Al día llegaría: {fechaLarga(ec.fechaPlan)}</span>}
        {ec.fechaRitmo && ec.faltaUmbral > 0 && <span>A su ritmo: <b>{fechaLarga(ec.fechaRitmo)}</b></span>}
        {ec.cuotasMora.length > 0 && <span style={{ color: C.danger }}>{ec.cuotasMora.length} cuota(s) vencida(s) · {$(ec.vencido)}</span>}
      </div>
      {ec.alertas.length > 0 && <div style={{ marginTop: 6 }}><Alertas alertas={ec.alertas} max={3} /></div>}
    </div>
  );
}

// Alertas de todas las casas, para el panel de Obras externas y el Dashboard.
export function alertasCasas(data, clientePor = {}) {
  const hoy = hoyCol();
  return (data?.casas || []).flatMap((c) => estadoCasa(c, data.porCasa[c.id], hoy).alertas
    .map((a) => ({ ...a, texto: `🏠 ${c.lote} ${c.proyecto}${clientePor[c.cliente_id] ? ` (${clientePor[c.cliente_id]})` : ""}: ${a.texto}` })));
}

function EditorPlan({ plan, onGuardar, onClose }) {
  const [filas, setFilas] = useState(() => plan.map((c) => ({ ...c })));
  const [gen, setGen] = useState({ cantidad: 12, valor: "", desde: hoyCol(), concepto: "Cuota" });
  const set = (i, k, v) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const total = filas.reduce((s, c) => s + n(c.valor), 0);
  const inp = { ...INP, padding: "4px 6px", fontSize: 12.5 };
  return (
    <Modal titulo="Plan de pagos de la casa" onClose={onClose} ancho={820}>
      <div style={{ color: C.muted, fontSize: 12, marginBottom: 8 }}>Las cuotas de la casa como quedaron en el otrosí o en el estado de cuenta. Total: <b>{$(total)}</b></div>
      <div style={{ background: C.bgCard2, borderRadius: 10, padding: 10, marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", fontSize: 12 }}>
        <label>Cuántas<input style={{ ...inp, width: 70 }} type="number" value={gen.cantidad} onChange={(e) => setGen({ ...gen, cantidad: e.target.value })} /></label>
        <label>Valor<input style={{ ...inp, width: 120 }} type="number" value={gen.valor} onChange={(e) => setGen({ ...gen, valor: e.target.value })} /></label>
        <label>Primera<input style={inp} type="date" value={gen.desde} onChange={(e) => setGen({ ...gen, desde: e.target.value })} /></label>
        <label>Concepto<input style={{ ...inp, width: 110 }} value={gen.concepto} onChange={(e) => setGen({ ...gen, concepto: e.target.value })} /></label>
        <button style={btnSec()} onClick={() => { if (n(gen.cantidad) > 0 && n(gen.valor) > 0) setFilas((f) => [...f, ...generarCuotas({ cantidad: n(gen.cantidad), valor: n(gen.valor), desde: gen.desde, concepto: gen.concepto, numeroInicial: f.length + 1 })]); }}>+ Generar cuotas mensuales</button>
      </div>
      <div style={{ maxHeight: "50vh", overflowY: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
          <thead><tr>{["#", "Concepto", "Fecha", "Valor", ""].map((h) => <th key={h} style={{ textAlign: "left", color: C.muted, padding: 4 }}>{h}</th>)}</tr></thead>
          <tbody>{filas.map((c, i) => (
            <tr key={i}>
              <td style={{ padding: 3 }}>{i + 1}</td>
              <td style={{ padding: 3 }}><input style={inp} value={c.concepto || ""} onChange={(e) => set(i, "concepto", e.target.value)} /></td>
              <td style={{ padding: 3 }}><input style={inp} type="date" value={c.fecha || ""} onChange={(e) => set(i, "fecha", e.target.value)} /></td>
              <td style={{ padding: 3 }}><input style={{ ...inp, width: 130 }} type="number" value={c.valor ?? ""} onChange={(e) => set(i, "valor", e.target.value)} /></td>
              <td style={{ padding: 3 }}><button style={{ ...BTN_SM, padding: "2px 8px", color: C.danger }} onClick={() => setFilas((f) => f.filter((_, j) => j !== i))}>✕</button></td>
            </tr>))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
        <button style={btnSec()} onClick={() => setFilas((f) => [...f, { concepto: `Cuota ${f.length + 1}`, fecha: hoyCol(), valor: 0 }])}>+ Una cuota</button>
        <button style={btnPrimario()} onClick={() => {
          if (filas.some((c) => !c.fecha || !(n(c.valor) > 0))) { alert("Cada cuota necesita fecha y valor"); return; }
          onGuardar([...filas].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((c, i) => ({ n: i + 1, concepto: c.concepto || `Cuota ${i + 1}`, fecha: c.fecha, valor: n(c.valor) })));
        }}>Guardar plan</button>
      </div>
    </Modal>
  );
}

export function CasaDetalle({ casa, pagos, cliente, clientes, usuario, onVolver, recargar, onIrObra }) {
  const [modal, setModal] = useState(null);
  const [nota, setNota] = useState("");
  const [verPlan, setVerPlan] = useState(false);
  const hoy = hoyCol();
  const ec = estadoCasa(casa, pagos, hoy);
  const plan = planConEstado(casa.plan, ec.pagadoCasa, hoy);
  const esDirectivo = usuario.rol === "Directivo";
  const est = ESTADOS_CASA[casa.estado];
  const upd = async (cambios) => { const g = await guardar("oe_casas", { id: casa.id, ...cambios }); if (g) recargar(); return !!g; };
  const anotar = (texto) => upd({ bitacora: [...(casa.bitacora || []), { fecha: hoy, texto, autor: usuario.nombre }] });

  const aprobar = async () => {
    const motivo = ec.cuotasMora.length ? prompt(`Tiene ${ec.cuotasMora.length} cuota(s) vencida(s) por ${$(ec.vencido)}. Escribe por qué se aprueba igual:`) : (prompt("Nota de la aprobación (opcional):") ?? null);
    if (motivo === null) return;
    if (await upd({ estado: "aprobada", inicio_aprobado_nota: motivo || null })) await anotar(`Inicio de la construcción aprobado con ${pct(ec.pctPagado)} pagado${motivo ? `. ${motivo}` : ""}`);
  };
  // La casa queda "Inicio aprobado" con su obra enlazada; pasa a "En construcción"
  // cuando la obra arranca (con la OC aprobada). Si ya hay una obra de esta casa
  // (un intento anterior que no alcanzó a enlazarse), se reutiliza en vez de duplicarla.
  const [creando, setCreando] = useState(false);
  const crearObra = async () => {
    if (creando) return;
    setCreando(true);
    try {
      const nombre = `Mi Casa con SYD · ${casa.lote} · ${casa.proyecto}`;
      let obra = await obraDeCasa(casa, nombre);
      if (obra === undefined) return;
      if (!obra) obra = await guardar("oe_obras", {
        cliente_id: casa.cliente_id, nombre, direccion: `${casa.lote}, ${casa.proyecto}`, estado: "por_iniciar",
        responsable_id: usuario.id, responsable_nombre: usuario.nombre, forma_precio: "final",
        notas: `Casa ${casa.tipologia || ""} financiada por SYD. Contrato ${$(ec.totalContrato)} (casa ${$(ec.valorCasa)}). Plazo ${casa.plazo_meses} meses. La orden de compra se registra con el otrosí firmado como soporte.`,
      });
      if (!obra) return;
      if (!(await upd({ obra_id: obra.id }))) { alert("La obra quedó creada, pero no se pudo enlazar con la casa. Vuelve a darle \"Crear la obra\": no se duplica."); return; }
      await anotar("Se creó la obra en Obras externas (pasa a construcción cuando la obra inicie con la OC aprobada)");
      onIrObra(obra.id);
    } finally { setCreando(false); }
  };

  return (
    <div>
      <button onClick={onVolver} style={{ ...BTN_SM, marginBottom: 10 }}>← Volver a las casas</button>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
        <div>
          <h3 style={{ color: C.blue, margin: 0 }}>🏠 {casa.lote} · {casa.proyecto} <Pill texto={est.label} color={est.color} /></h3>
          <div style={{ color: C.muted, fontSize: 12.5 }}>{cliente?.nombre || "Sin cliente"}{cliente?.telefono ? ` · ${cliente.telefono}` : ""}{cliente?.email ? ` · ${cliente.email}` : ""} · {casa.tipologia || ""} · recaudo: {casa.responsable_nombre || "—"}</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button style={btnSec()} onClick={() => setModal({ t: "datos", fila: { ...casa } })}>✏️ Datos del contrato</button>
          {esDirectivo && ["recaudo", "lista"].includes(casa.estado) && <button style={btnPrimario(ec.faltaUmbral <= 0, C.green)} disabled={ec.faltaUmbral > 0} title={ec.faltaUmbral > 0 ? `Le falta ${$(ec.faltaUmbral)} para el ${ec.umbral}%` : ""} onClick={aprobar}>✅ Aprobar inicio de la construcción</button>}
          {casa.estado === "aprobada" && !casa.obra_id && <button style={btnPrimario(!creando, C.green)} disabled={creando} onClick={() => { if (confirm("Se crea la obra en Obras externas para llevar el presupuesto, la orden de compra, el diario y los gastos. La casa pasa a construcción cuando la obra inicie. ¿Seguir?")) crearObra(); }}>{creando ? "Creando..." : "🏗️ Crear la obra"}</button>}
          {casa.obra_id && <button style={btnPrimario(true, C.green)} onClick={() => onIrObra(casa.obra_id)}>Ver la obra →</button>}
          {esDirectivo && casa.estado === "construccion" && <button style={btnSec(C.green)} onClick={async () => { if (confirm("¿Marcar la casa como entregada?") && await upd({ estado: "entregada" })) anotar("Casa entregada"); }}>Entregada</button>}
          {esDirectivo && ["recaudo", "lista"].includes(casa.estado) && <button style={btnSec(C.muted)} onClick={async () => { const m = prompt("¿Por qué desiste el cliente?"); if (m && await upd({ estado: "desistida" })) anotar(`Desistió: ${m}`); }}>Desistió</button>}
        </div>
      </div>

      <Barra pctPagado={ec.pctPagado} umbral={ec.umbral} />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Kpi label="Valor total del contrato" valor={$(ec.totalContrato)} sub={`lote ${$(casa.valor_lote)} + casa ${$(ec.valorCasa)}`} />
        <Kpi label="Ha pagado" valor={$(ec.pagadoTotal)} sub={`${pct(ec.pctPagado)} · casa ${$(ec.pagadoCasa)}`} color={C.blueMid} />
        <Kpi label={`Le falta para el ${ec.umbral}%`} valor={ec.faltaUmbral > 0 ? $(ec.faltaUmbral) : "Ya llegó"} sub={`meta ${$(ec.umbralValor)}`} color={ec.faltaUmbral > 0 ? C.warn : C.green} />
        <Kpi label="Vencido" valor={$(ec.vencido)} sub={`${ec.cuotasMora.length} cuota(s) · último pago ${fechaLarga(ec.ultimoPago)}`} color={ec.vencido > 0 ? C.danger : C.green} />
        <Kpi label={`Llega al ${ec.umbral}%`} valor={ec.faltaUmbral > 0 ? fechaLarga(ec.fechaRitmo) : "Ya"} sub={ec.faltaUmbral > 0 ? `a su ritmo · al día: ${fechaLarga(ec.fechaPlan)} · aviso ${fechaLarga(ec.fechaAlerta)}` : ""} />
        <Kpi label="Casa terminada hacia" valor={fechaLarga(ec.finConstruccion)} sub={`escritura pactada ${fechaLarga(casa.fecha_escritura)}`} color={casa.fecha_escritura && ec.finConstruccion > casa.fecha_escritura ? C.warn : C.blue} />
      </div>
      <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
        <div style={{ color: C.blue, fontWeight: 800, marginBottom: 6 }}>Alertas</div>
        <Alertas alertas={ec.alertas} vacio="Al día" />
        {casa.inicio_aprobado_at && <div style={{ fontSize: 12.5, color: C.green, marginTop: 6 }}>✅ Inicio aprobado por {casa.inicio_aprobado_por_nombre} el {fechaLarga(casa.inicio_aprobado_at)}{casa.inicio_aprobado_nota ? ` — ${casa.inicio_aprobado_nota}` : ""}</div>}
      </div>

      <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ color: C.blue, fontWeight: 800 }}>Plan de pagos de la casa ({plan.length} cuotas · {$(plan.reduce((s, c) => s + n(c.valor), 0))})</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button style={btnSec()} onClick={() => setVerPlan(!verPlan)}>{verPlan ? "Ver resumen" : "Ver todas las cuotas"}</button>
            <button style={btnSec()} onClick={() => setModal({ t: "plan" })}>✏️ Editar plan</button>
          </div>
        </div>
        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead><tr>{["#", "Concepto", "Fecha", "Valor", "Acumulado", "Estado"].map((h) => <th key={h} style={{ textAlign: "left", color: C.muted, fontWeight: 600, padding: "5px 6px", borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr></thead>
            <tbody>{plan.filter((c, i) => verPlan || c.estado !== "pagada" || i === plan.findLastIndex((x) => x.estado === "pagada")).slice(0, verPlan ? undefined : 10).map((c) => (
              <tr key={c.n} style={{ borderBottom: `1px solid ${C.border}`, background: n(ec.umbralValor) - n(casa.lote_pagado) <= c.acumulado && n(ec.umbralValor) - n(casa.lote_pagado) > c.acumulado - n(c.valor) ? C.green + "14" : undefined }}>
                <td style={{ padding: "4px 6px" }}>{c.n}</td><td style={{ padding: "4px 6px" }}>{c.concepto}</td><td style={{ padding: "4px 6px" }}>{fechaLarga(c.fecha)}</td>
                <td style={{ padding: "4px 6px" }}>{$(c.valor)}</td><td style={{ padding: "4px 6px", color: C.muted }}>{$(c.acumulado)}</td>
                <td style={{ padding: "4px 6px", color: COLOR_CUOTA[c.estado], fontWeight: 600 }}>{c.estado}{c.estado === "parcial" ? ` (${$(c.cubierto)})` : ""}</td>
              </tr>))}
            </tbody>
          </table>
          <div style={{ color: C.muted, fontSize: 11.5, marginTop: 4 }}>En verde, la cuota con la que llega al {ec.umbral}% si paga según el plan.</div>
        </div>
      </div>

      <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
        <Registros titulo="Pagos recibidos de la casa" ayuda="Cada consignación del cliente para la casa (lo del lote va en “Pagado del lote”)."
          campos={[{ k: "fecha", label: "Fecha", tipo: "date", req: true }, { k: "valor", label: "Valor", tipo: "money", req: true }, { k: "concepto", label: "Concepto", placeholder: "Cuota nov-26" }, { k: "soporte_url", label: "Enlace al soporte", ancho: 2 }]}
          nuevo={{ fecha: hoy, casa_id: casa.id }} filas={[...pagos].reverse()}
          columnas={[{ label: "Fecha", v: (f) => fechaLarga(f.fecha) }, { label: "Valor", v: (f) => $(f.valor), der: true }, { label: "Concepto", v: (f) => f.concepto || "—" },
            { label: "Soporte", v: (f) => f.soporte_url ? <a href={f.soporte_url} target="_blank" rel="noreferrer">ver</a> : "—" }, { label: "Registró", v: (f) => <span style={{ color: C.muted }}>{f.creado_nombre || ""}</span> }]}
          onGuardar={async (f) => { const g = await guardar("oe_casa_pagos", { ...f, casa_id: casa.id }); if (g) recargar(); return !!g; }}
          onBorrar={esDirectivo ? async (id) => { if (await borrar("oe_casa_pagos", id)) recargar(); } : undefined} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 14 }}>
        <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14 }}>
          <div style={{ color: C.blue, fontWeight: 800, marginBottom: 6 }}>Bitácora</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            <input style={{ ...INP, flex: 1 }} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Llamada, acuerdo de pago, carta enviada..." />
            <button style={btnPrimario(!!nota.trim())} disabled={!nota.trim()} onClick={async () => { if (await anotar(nota.trim())) setNota(""); }}>Anotar</button>
          </div>
          {[...(casa.bitacora || [])].reverse().map((b, i) => <div key={i} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: `1px solid ${C.border}` }}><span style={{ color: C.muted }}>{fechaLarga(b.fecha)} · {b.autor}</span><br />{b.texto}</div>)}
        </div>
        <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <div style={{ color: C.blue, fontWeight: 800 }}>Documentos</div>
            <button style={btnSec()} onClick={() => setModal({ t: "doc", fila: { nombre: "", url: "" } })}>+ Agregar</button>
          </div>
          {(casa.documentos || []).map((d, i) => <div key={i} style={{ fontSize: 12.5, padding: "3px 0" }}>📄 {d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.nombre}</a> : d.nombre}</div>)}
          {!(casa.documentos || []).length && <div style={{ color: C.muted, fontSize: 12.5 }}>Promesa, otrosí, estado de cuenta, cartas al cliente.</div>}
          {casa.notas && <div style={{ marginTop: 10, fontSize: 12.5, whiteSpace: "pre-wrap", background: C.bgCard2, borderRadius: 8, padding: 8 }}>{casa.notas}</div>}
        </div>
      </div>

      {modal?.t === "plan" && <EditorPlan plan={casa.plan || []} onClose={() => setModal(null)} onGuardar={async (p) => { if (await upd({ plan: p })) setModal(null); }} />}
      {modal?.t === "doc" && (
        <Modal titulo="Documento" onClose={() => setModal(null)} ancho={520}>
          <div style={{ display: "grid", gap: 10 }}>
            <Campo c={{ label: "Nombre", req: true }} valor={modal.fila.nombre} onChange={(v) => setModal((m) => ({ ...m, fila: { ...m.fila, nombre: v } }))} />
            <Campo c={{ label: "Enlace (Drive)" }} valor={modal.fila.url} onChange={(v) => setModal((m) => ({ ...m, fila: { ...m.fila, url: v } }))} />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
            <button style={btnPrimario(!!modal.fila.nombre)} disabled={!modal.fila.nombre} onClick={async () => { if (await upd({ documentos: [...(casa.documentos || []), modal.fila] })) setModal(null); }}>Guardar</button>
          </div>
        </Modal>
      )}
      {modal?.t === "datos" && (
        <Modal titulo="Datos del contrato" onClose={() => setModal(null)}>
          {!esDirectivo && <div style={{ color: C.warn, fontSize: 12, marginBottom: 8 }}>🔒 Los valores del contrato, lo pagado del lote y el % de inicio solo los cambia un Directivo.</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Cliente", tipo: "select", opciones: clientes.map((c) => [c.id, c.nombre]) }} valor={modal.fila.cliente_id} onChange={(v) => setModal((m) => ({ ...m, fila: { ...m.fila, cliente_id: v || null } }))} />
            {CAMPOS_CASA.map((c) => !esDirectivo && SOLO_DIRECTIVO.includes(c.k)
              ? <div key={c.k}><div style={{ color: C.muted, fontSize: 11.5, marginBottom: 3 }}>{c.label} 🔒</div><div style={{ fontSize: 13, padding: "8px 0" }}>{c.tipo === "money" ? $(modal.fila[c.k]) : (modal.fila[c.k] ?? "—")}</div></div>
              : <Campo key={c.k} c={c} valor={modal.fila[c.k]} onChange={(v) => setModal((m) => ({ ...m, fila: { ...m.fila, [c.k]: v } }))} />)}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
            <button style={btnPrimario()} onClick={async () => {
              const f = {}; CAMPOS_CASA.forEach((c) => { if (!esDirectivo && SOLO_DIRECTIVO.includes(c.k)) return; let v = modal.fila[c.k]; if (v === "") v = null; if (v != null && ["money", "number"].includes(c.tipo)) v = +v; f[c.k] = v; });
              ["valor_lote", "lote_pagado", "valor_casa"].forEach((k) => { if (k in f) f[k] = f[k] ?? 0; });
              if (await upd({ ...f, cliente_id: modal.fila.cliente_id || null })) setModal(null);
            }}>Guardar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function MiCasa({ usuario, onIrObra, onCambio }) {
  const [data, setData] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [abierta, setAbierta] = useState(null);
  const [nueva, setNueva] = useState(null);
  const [verCerradas, setVerCerradas] = useState(false);
  const cargar = async () => { const [d, cl] = await Promise.all([loadCasas(), loadClientes()]); setData(d || { casas: [], porCasa: {} }); setClientes(cl || []); onCambio?.(); };
  useEffect(() => { cargar(); }, []);
  if (!data) return <div style={{ color: C.muted }}>Cargando...</div>;
  const hoy = hoyCol();
  const clientePor = Object.fromEntries(clientes.map((c) => [c.id, c]));
  const casa = data.casas.find((c) => c.id === abierta);
  if (casa) return <CasaDetalle casa={casa} pagos={data.porCasa[casa.id] || []} cliente={clientePor[casa.cliente_id]} clientes={clientes} usuario={usuario} onVolver={() => setAbierta(null)} recargar={cargar} onIrObra={onIrObra} />;

  const filas = data.casas.map((c) => ({ casa: c, ec: estadoCasa(c, data.porCasa[c.id] || [], hoy) }));
  const vivas = filas.filter((x) => !["entregada", "desistida"].includes(x.casa.estado));
  const crear = async () => {
    let clienteId = nueva.cliente_id || null;
    if (!clienteId && nueva.cliente_nombre?.trim()) { const cl = await guardar("oe_clientes", { nombre: nueva.cliente_nombre.trim(), telefono: nueva.telefono || null, email: nueva.email || null }); if (!cl) return; clienteId = cl.id; }
    const g = await guardar("oe_casas", { proyecto: nueva.proyecto, lote: nueva.lote, tipologia: nueva.tipologia || null, cliente_id: clienteId, valor_lote: n(nueva.valor_lote), lote_pagado: n(nueva.lote_pagado), valor_casa: n(nueva.valor_casa), umbral_pct: n(nueva.umbral_pct) || 56, responsable_nombre: nueva.responsable_nombre || null, bitacora: [{ fecha: hoy, texto: "Casa registrada", autor: usuario.nombre }] });
    if (g) { setNueva(null); await cargar(); setAbierta(g.id); }
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ color: C.muted, fontSize: 12.5, maxWidth: 640 }}>Casas que SYD construye a sus clientes de lotes. La construcción arranca cuando el cliente paga el % pactado del contrato (lote + casa). La app avisa un mes antes de la fecha en que llegaría, y el inicio lo aprueba un Directivo.</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label style={{ fontSize: 12, color: C.muted, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={verCerradas} onChange={(e) => setVerCerradas(e.target.checked)} /> Ver entregadas</label>
          <button style={btnPrimario()} onClick={() => setNueva({ proyecto: "", lote: "", umbral_pct: 56 })}>+ Registrar casa</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Kpi label="Casas en recaudo" valor={vivas.filter((x) => ["recaudo", "lista"].includes(x.casa.estado)).length} />
        <Kpi label="En construcción" valor={vivas.filter((x) => ["aprobada", "construccion"].includes(x.casa.estado)).length} color={C.green} />
        <Kpi label="Valor de las casas" valor={$(vivas.reduce((s, x) => s + x.ec.valorCasa, 0))} color={C.blueMid} />
        <Kpi label="Cartera vencida" valor={$(vivas.reduce((s, x) => s + x.ec.vencido, 0))} color={C.danger} />
      </div>
      <div style={{ display: "grid", gap: 8 }}>{(verCerradas ? filas : vivas).map((x) => <TarjetaCasa key={x.casa.id} casa={x.casa} ec={x.ec} cliente={clientePor[x.casa.cliente_id]?.nombre} onClick={() => setAbierta(x.casa.id)} />)}</div>
      {!filas.length && <div style={{ color: C.muted, fontSize: 13 }}>Todavía no hay casas registradas.</div>}
      {nueva && (
        <Modal titulo="Registrar casa" onClose={() => setNueva(null)}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            <Campo c={{ label: "Cliente existente", tipo: "select", vacio: "— cliente nuevo —", opciones: clientes.map((c) => [c.id, c.nombre]) }} valor={nueva.cliente_id} onChange={(v) => setNueva({ ...nueva, cliente_id: v })} />
            {!nueva.cliente_id && <>
              <Campo c={{ label: "Nombre del cliente nuevo" }} valor={nueva.cliente_nombre} onChange={(v) => setNueva({ ...nueva, cliente_nombre: v })} />
              <Campo c={{ label: "Teléfono" }} valor={nueva.telefono} onChange={(v) => setNueva({ ...nueva, telefono: v })} />
              <Campo c={{ label: "Correo" }} valor={nueva.email} onChange={(v) => setNueva({ ...nueva, email: v })} />
            </>}
            {CAMPOS_CASA.slice(0, 9).map((c) => <Campo key={c.k} c={c} valor={nueva[c.k]} onChange={(v) => setNueva({ ...nueva, [c.k]: v })} />)}
          </div>
          <div style={{ color: C.muted, fontSize: 12, marginTop: 8 }}>Después de crearla, carga el plan de pagos y los pagos recibidos.</div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
            <button style={btnPrimario(!!(nueva.proyecto && nueva.lote))} disabled={!(nueva.proyecto && nueva.lote)} onClick={crear}>Crear</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
