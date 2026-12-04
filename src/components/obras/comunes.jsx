import { useState } from "react";
import { C, INP, BTN_SM } from "../../lib/constants.js";
import { pesos } from "../../lib/obrasPdf.js";

// Piezas de interfaz compartidas por las pantallas de Obras externas.

export const hoyCol = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
export const n = (v) => (v === "" || v == null ? 0 : +v || 0);
export const $ = (v) => pesos(v);
export const pct = (v) => `${(+v || 0).toFixed(1)}%`;
export const UNIDADES_OE = ["m²", "ml", "m³", "und", "kg", "gl", "día", "viaje", "punto"];

export const btnPrimario = (activo = true, color = C.blue) => ({ background: activo ? color : C.border, color: "#fff", border: "none", borderRadius: 12, padding: "9px 16px", fontWeight: 700, fontSize: 13, cursor: activo ? "pointer" : "default", boxShadow: activo ? "0 1px 2px rgba(0,0,0,0.18)" : "none" });
export const btnSec = (color = C.blueMid) => ({ ...BTN_SM, padding: "7px 12px", color, borderColor: color, fontWeight: 600 });

export function Pill({ texto, color }) {
  return <span style={{ background: color + "18", color, borderRadius: 20, padding: "2px 10px", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>{texto}</span>;
}

export function Kpi({ label, valor, sub, color = C.blue }) {
  return (
    <div style={{ background: C.bgCard2, borderRadius: 10, padding: "10px 14px", minWidth: 140, flex: "1 1 140px" }}>
      <div style={{ color: C.muted, fontSize: 11.5 }}>{label}</div>
      <div style={{ color, fontWeight: 800, fontSize: 17 }}>{valor}</div>
      {sub && <div style={{ color: C.muted, fontSize: 11 }}>{sub}</div>}
    </div>
  );
}

export function Modal({ titulo, children, onClose, ancho = 760 }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "flex-start", justifyContent: "center", zIndex: 1100, padding: "4vh 12px", overflowY: "auto" }}>
      <div style={{ background: C.bgCard, borderRadius: 16, padding: 22, maxWidth: ancho, width: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 10 }}>
          <h3 style={{ color: C.blue, margin: 0 }}>{titulo}</h3>
          <button onClick={onClose} style={{ ...BTN_SM, padding: "4px 10px" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Alertas({ alertas, max = 8, vacio = "Sin alertas" }) {
  if (!alertas.length) return <div style={{ color: C.green, fontSize: 13 }}>✅ {vacio}</div>;
  const ico = { rfi: "❓", poliza: "📄", arl: "🦺", compromiso: "🤝", pedido: "📦", atraso: "⏰", cobro: "💸", sobrecosto: "🔴", diario: "📝", inicio: "🚧", mora: "💰", escritura: "📜", obra: "🏗️" };
  return (
    <div style={{ display: "grid", gap: 3 }}>
      {alertas.slice(0, max).map((a, i) => <div key={i} style={{ fontSize: 12.5, color: a.nivel === "alta" ? C.danger : C.warn }}>{ico[a.tipo] || "⚠️"} {a.texto}</div>)}
      {alertas.length > max && <div style={{ fontSize: 12, color: C.muted }}>…y {alertas.length - max} más</div>}
    </div>
  );
}

// Campo de formulario según su tipo.
export function Campo({ c, valor, onChange }) {
  const st = { ...INP };
  let control;
  if (c.tipo === "textarea") control = <textarea style={{ ...st, minHeight: 70, resize: "vertical" }} value={valor ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={c.placeholder} />;
  else if (c.tipo === "select") control = (
    <select style={st} value={valor ?? ""} onChange={(e) => onChange(e.target.value)}>
      {c.vacio !== false && <option value="">{c.vacio || "—"}</option>}
      {c.opciones.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>)}
    </select>);
  else if (c.tipo === "bool") control = <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={!!valor} onChange={(e) => onChange(e.target.checked)} /> {c.texto || "Sí"}</label>;
  else control = <input style={st} type={c.tipo === "date" ? "date" : c.tipo === "month" ? "month" : (c.tipo === "number" || c.tipo === "money") ? "number" : "text"} step="any" min={c.tipo === "money" ? 0 : undefined}
    value={valor ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={c.placeholder} />;
  return (
    <label style={{ display: "block", gridColumn: c.ancho === 2 ? "1 / -1" : undefined }}>
      <div style={{ color: C.muted, fontSize: 11.5, marginBottom: 3 }}>{c.label}{c.req ? " *" : ""}</div>
      {control}
      {c.tipo === "money" && n(valor) > 0 && <div style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>{$(valor)}</div>}
    </label>
  );
}

// Lista genérica con formulario: la usan subcontratistas, pedidos, gastos,
// consultas técnicas, seguridad, personal y clientes.
export function Registros({ titulo, ayuda, campos, filas, columnas, nuevo = {}, onGuardar, onBorrar, acciones, puedeEditar = () => true, vacio = "Todavía no hay registros.", bloqueado = null }) {
  const [editando, setEditando] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    const falta = campos.find((c) => c.req && (editando[c.k] === "" || editando[c.k] == null));
    if (falta) { alert(`Falta: ${falta.label}`); return; }
    const fila = { ...editando };
    campos.forEach((c) => { if ((c.tipo === "number" || c.tipo === "money") && fila[c.k] !== "" && fila[c.k] != null) fila[c.k] = +fila[c.k]; if (fila[c.k] === "") fila[c.k] = null; });
    setGuardando(true); const ok = await onGuardar(fila); setGuardando(false);
    if (ok) setEditando(null);
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: C.blue, fontWeight: 800, fontSize: 15 }}>{titulo}</div>
          {ayuda && <div style={{ color: C.muted, fontSize: 12 }}>{ayuda}</div>}
        </div>
        {bloqueado ? <span style={{ color: C.danger, fontSize: 12, fontWeight: 700 }}>🔒 {bloqueado}</span> : <button onClick={() => setEditando({ ...nuevo })} style={btnPrimario()}>+ Agregar</button>}
      </div>
      {!filas?.length ? <div style={{ color: C.muted, fontSize: 13, padding: "10px 0" }}>{vacio}</div> : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead><tr>{columnas.map((col) => <th key={col.label} style={{ textAlign: col.der ? "right" : "left", color: C.muted, fontWeight: 600, padding: "6px 8px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{col.label}</th>)}<th style={{ borderBottom: `1px solid ${C.border}` }} /></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  {columnas.map((col) => <td key={col.label} style={{ padding: "6px 8px", textAlign: col.der ? "right" : "left", verticalAlign: "top" }}>{col.v(f)}</td>)}
                  <td style={{ padding: "4px 6px", whiteSpace: "nowrap", textAlign: "right" }}>
                    {acciones && acciones(f)}
                    {puedeEditar(f) && <button onClick={() => setEditando({ ...f })} style={{ ...BTN_SM, padding: "2px 8px", marginLeft: 4 }}>✏️</button>}
                    {onBorrar && puedeEditar(f) && <button onClick={() => { if (confirm("¿Borrar este registro?")) onBorrar(f.id); }} style={{ ...BTN_SM, padding: "2px 8px", marginLeft: 4, color: C.danger }}>✕</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editando && (
        <Modal titulo={`${editando.id ? "Editar" : "Agregar"} · ${titulo}`} onClose={() => setEditando(null)}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            {campos.map((c) => <Campo key={c.k} c={c} valor={editando[c.k]} onChange={(v) => setEditando((e) => ({ ...e, [c.k]: v }))} />)}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "flex-end" }}>
            <button onClick={() => setEditando(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardar} disabled={guardando} style={btnPrimario(!guardando)}>{guardando ? "Guardando..." : "Guardar"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function SubTabs({ tabs, activo, onChange }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
      {tabs.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)} style={{ background: activo === id ? C.blue : C.bgCard, color: activo === id ? "#fff" : C.text, border: `1px solid ${activo === id ? C.blue : C.border}`, borderRadius: 20, padding: "6px 14px", fontSize: 12.5, fontWeight: activo === id ? 700 : 500, cursor: "pointer" }}>{label}</button>
      ))}
    </div>
  );
}
