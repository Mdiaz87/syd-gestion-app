// Navegación para celular (Miguel, 4-dic-2026, "opción A", igual que en SYD
// Gestión): barra de secciones abajo + lista estilo Ajustes del iPhone +
// botón "‹ Volver" arriba. Solo con pantallas angostas; en computador la app
// sigue con la fila de pestañas de siempre.
import { useEffect, useState } from "react";
import { C } from "../lib/constants.js";

const QUERY = "(max-width: 767px)";

export function useEsCelular() {
  const [es, setEs] = useState(() => typeof window !== "undefined" && window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const f = () => setEs(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return es;
}

// Quita el emoji del inicio ("📝 Nuevo Informe" -> "Nuevo Informe").
export const sinEmoji = l => (l || "").replace(/^[^\p{L}\p{N}]+/u, "");

const SECCIONES = [
  ["inicio", "Inicio", ["dashboard"]],
  ["informes", "Informes", ["nuevo", "informes", "plan"]],
  ["obras", "Obras", ["presupuestos", "obras", "itai", "consultas"]],
  ["pagos", "Pagos", ["pagos", "caja", "nomina"]],
  ["mensajes", "Mensajes", ["mensajes"]],
  ["mas", "Más", ["destinatarios", "equipo"]]
];

// Arma las secciones con las pestañas que la persona sí tiene. "Más" siempre
// existe (ahí están Mi correo, Cambiar mi código y Salir); si quedan más de 5,
// Mensajes pasa a "Más". Una pestaña que no esté en SECCIONES cae en "Más".
export function armarSecciones(tabs) {
  const usados = new Set();
  let secs = SECCIONES.map(([id, nombre, ids]) => {
    const items = ids.map(i => tabs.find(t => t.id === i)).filter(Boolean);
    items.forEach(t => usados.add(t.id));
    return { id, nombre, tabs: items };
  });
  const mas = secs.find(s => s.id === "mas");
  mas.tabs.push(...tabs.filter(t => !usados.has(t.id)));
  secs = secs.filter(s => s.id === "mas" || s.tabs.length);
  if (secs.length > 5) {
    const msj = secs.find(s => s.id === "mensajes");
    mas.tabs.unshift(...msj.tabs);
    secs = secs.filter(s => s.id !== "mensajes");
  }
  return secs;
}

const Chevron = () => (
  <svg width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5l5 5-5 5" stroke={C.border} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

function Fila({ texto, activo, peligro, primera, onClick }) {
  return (
    <button onClick={onClick} style={{
      width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10,
      minHeight: 46, padding: "0 14px", background: "none", border: "none",
      borderTop: primera ? "none" : `1px solid ${C.border}`, textAlign: "left", fontSize: 16,
      color: peligro ? C.danger : activo ? C.blueMid : C.text, fontWeight: activo ? 600 : 400, cursor: "pointer"
    }}>
      <span>{texto}</span>
      {!peligro && <Chevron />}
    </button>
  );
}

function Grupo({ titulo, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      {titulo && <div style={{ fontSize: 12, color: C.muted, textTransform: "uppercase", letterSpacing: 0.4, margin: "0 14px 6px" }}>{titulo}</div>}
      <div style={{ background: C.bgCard, borderRadius: 12, border: `1px solid ${C.border}`, overflow: "hidden" }}>{children}</div>
    </div>
  );
}

export function MenuSeccion({ seccion, tabActivo, onElegir, cuenta }) {
  return (
    <div>
      <h1 style={{ fontSize: 28, fontWeight: 700, color: C.text, margin: "4px 4px 14px" }}>{seccion.nombre}</h1>
      {seccion.tabs.length > 0 && (
        <Grupo>
          {seccion.tabs.map((t, i) => (
            <Fila key={t.id} texto={sinEmoji(t.label)} activo={t.id === tabActivo} primera={!i} onClick={() => onElegir(t.id)} />
          ))}
        </Grupo>
      )}
      {cuenta && (
        <Grupo titulo="Mi cuenta">
          {cuenta.map((a, i) => <Fila key={a.texto} texto={a.texto} peligro={a.peligro} primera={!i} onClick={a.onClick} />)}
        </Grupo>
      )}
    </div>
  );
}

export function BarraVolver({ atras, titulo, onVolver }) {
  return (
    <div style={{
      position: "sticky", top: 0, zIndex: 20, background: C.bgCard, borderBottom: `1px solid ${C.border}`,
      display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,2fr) minmax(0,1fr)", alignItems: "center", gap: 4, minHeight: 44, padding: "0 6px"
    }}>
      {atras ? (
        <button onClick={onVolver} style={{ background: "none", border: "none", color: C.blueMid, fontSize: 16, display: "flex", alignItems: "center", gap: 4, padding: "8px 4px", cursor: "pointer", justifySelf: "start", maxWidth: "100%", minWidth: 0 }}>
          <svg width="10" height="17" viewBox="0 0 10 17" aria-hidden="true" style={{ flexShrink: 0 }}><path d="M8.5 1.5l-7 7 7 7" stroke={C.blueMid} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{atras}</span>
        </button>
      ) : <span />}
      <div style={{ fontSize: 16, fontWeight: 600, color: C.text, textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{titulo}</div>
      <span />
    </div>
  );
}

const ICONOS = {
  inicio: "M3 10l9-6 9 6v10H3z M9 20v-6h6v6",
  informes: "M6 3h9l4 4v14H6z M15 3v4h4 M9 12h7 M9 16h7",
  obras: "M5 21V4h9v17 M14 9h5v12 M8 8h3 M8 12h3 M8 16h3 M3 21h18",
  pagos: "M3 6h18v12H3z M3 10h18 M7 15h3",
  mensajes: "M4 5h16v11H9l-5 4z",
  mas: "M5 12h.01 M12 12h.01 M19 12h.01"
};

export function BarraSecciones({ secciones, activo, onElegir, avisos = {} }) {
  return (
    <nav style={{
      position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 30, background: "rgba(255,255,255,0.96)",
      borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "space-around",
      padding: "6px 4px calc(6px + env(safe-area-inset-bottom))"
    }}>
      {secciones.map(s => {
        const on = s.id === activo;
        const color = on ? C.blueMid : C.muted;
        const n = avisos[s.id] || 0;
        return (
          <button key={s.id} onClick={() => onElegir(s)} style={{ flex: 1, position: "relative", background: "none", border: "none", color, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, fontSize: 11, fontWeight: on ? 600 : 500, padding: "2px 0", cursor: "pointer" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICONOS[s.id] || ICONOS.mas} stroke={color} strokeWidth={s.id === "mas" ? 3.2 : 1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {n > 0 && <span style={{ position: "absolute", top: -2, left: "calc(50% + 6px)", background: C.danger, color: "#fff", borderRadius: 9, fontSize: 10, fontWeight: 700, padding: "1px 5px", minWidth: 16, textAlign: "center" }}>{n}</span>}
            {s.nombre}
          </button>
        );
      })}
    </nav>
  );
}

// ── Computador (4-dic-2026, "opción A" de escritorio) ─────────────────────────
// Barra lateral estilo Ajustes/Finder del Mac con las mismas secciones del
// celular, todas abiertas (son pocas pantallas). Mi correo, Cambiar mi código
// y Salir siguen arriba a la derecha, como siempre.
export function BarraLateral({ secciones, tabActivo, onElegir }) {
  return (
    <aside style={{
      width: 220, flexShrink: 0, position: "sticky", top: 0, height: "100vh", overflowY: "auto",
      background: C.bgCard, borderRight: `1px solid ${C.border}`, padding: "10px 10px 40px", boxSizing: "border-box"
    }}>
      {secciones.filter(s => s.tabs.length).map(s => (
        <div key={s.id} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 0.4, margin: "10px 10px 3px" }}>{s.nombre}</div>
          {s.tabs.map(t => {
            const activo = t.id === tabActivo;
            return (
              <button key={t.id} onClick={() => onElegir(t.id)} style={{
                width: "100%", textAlign: "left", border: "none", borderRadius: 7, padding: "6px 10px", margin: "1px 0",
                background: activo ? `${C.blueMid}1a` : "transparent", color: activo ? C.blueMid : C.text,
                fontSize: 13.5, fontWeight: activo ? 600 : 400, cursor: "pointer", lineHeight: 1.3
              }}>{sinEmoji(t.label)}</button>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
