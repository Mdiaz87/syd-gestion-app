import { useState, useEffect, useRef } from "react";
import { C, INP, BTN_SM } from "../lib/constants.js";
import { Card, SectionTitle } from "./ui.jsx";
import { loadItai, guardarRegistroItai, actualizarRegistroItai, borrarRegistroItai, guardarConfigItai, guardarEquipoItai } from "../lib/itaiApi.js";
import { MATERIALES, TIPOS_MANT, TIPOS_MANT_CARRO, TIPOS_EVID, num, calcHoras, gananciasEquipo, totalesPorSocio, arqueoCarro, periodoArqueo, alertasItai } from "../lib/itaiCalc.js";

// ── ITAI EQUIPOS · Control de flota y maquinaria ─────────────────────────────
// Viene del artefacto "Itai Equipos — App Oficial v4" (claude.ai, 9-sep).
// Solo lo ven Miguel, Iván y Felipe. Ganancias: Miguel ve todo; Iván y Felipe
// solo su parte en los equipos donde son socios. Plataforma solo Miguel.

const NAR = "#e8930c";
const hoyCol = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const $ = v => `$${Math.round(num(v)).toLocaleString("es-CO")}`;

const Campo = ({ label, children }) => <label style={{ display: "block", fontSize: 11.5, color: C.muted }}>{label}<div style={{ marginTop: 3 }}>{children}</div></label>;
const Grid = ({ cols = 2, children }) => <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`, gap: 10 }}>{children}</div>;
const Tag = ({ color, text }) => <span style={{ fontSize: 11, background: color + "1c", color, padding: "2px 8px", borderRadius: 20, fontWeight: 600, whiteSpace: "nowrap" }}>{text}</span>;
const Btn = ({ onClick, children, disabled }) => <button onClick={onClick} disabled={disabled} style={{ background: NAR, color: "#fff", border: "none", borderRadius: 10, padding: "10px 16px", fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? .6 : 1 }}>{children}</button>;
const Vacio = ({ children }) => <div style={{ textAlign: "center", color: C.muted, padding: 20, fontSize: 13 }}>{children}</div>;

function Plegable({ titulo, abierto: inicial = false, children }) {
  const [abierto, setAbierto] = useState(inicial);
  return (
    <Card style={{ marginBottom: 12, padding: 0 }}>
      <button onClick={() => setAbierto(a => !a)} style={{ width: "100%", background: "none", border: "none", padding: "12px 16px", display: "flex", justifyContent: "space-between", cursor: "pointer", color: NAR, fontWeight: 700, fontSize: 13.5 }}>
        <span>{titulo}</span><span>{abierto ? "▲" : "▼"}</span>
      </button>
      {abierto && <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>{children}</div>}
    </Card>
  );
}

function Kpi({ label, valor, color = C.text }) {
  return (
    <Card style={{ textAlign: "center", padding: 12, marginBottom: 0 }}>
      <div style={{ fontSize: 19, fontWeight: 800, color }}>{valor}</div>
      <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
    </Card>
  );
}

// Fila de un registro con el botón de borrar.
function Fila({ titulo, children, quien, onBorrar, extra }) {
  return (
    <Card style={{ marginBottom: 8, padding: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>{titulo}</div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          {extra}
          {quien && <span style={{ fontSize: 11, color: C.muted }}>👤 {quien.split(" ")[0]}</span>}
          {onBorrar && <button title="Borrar" onClick={onBorrar} style={{ ...BTN_SM, padding: "1px 7px", color: C.danger }}>✕</button>}
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: C.text, marginTop: 4 }}>{children}</div>
    </Card>
  );
}

export function ItaiEquipos({ usuario, acceso }) {
  const admin = !!acceso?.admin;
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState("Dashboard");
  const [fecha, setFecha] = useState(hoyCol());
  const [aviso, setAviso] = useState("");
  const ocupado = useRef(false);
  const recargar = async () => { const d = await loadItai(); if (!d) setError(true); else { setData(d); setError(false); } };
  useEffect(() => { recargar(); }, []);
  const avisar = m => { setAviso(m); setTimeout(() => setAviso(""), 3500); };

  if (error) return <Card><div style={{ color: C.danger }}>No se pudo cargar ITAI Equipos. <button style={BTN_SM} onClick={recargar}>Reintentar</button></div></Card>;
  if (!data) return <div style={{ color: C.muted }}>Cargando...</div>;

  const { equipos, sociedades, config, registros } = data;
  const volquetas = equipos.filter(e => e.tipo === "volqueta");
  const maquinas = equipos.filter(e => e.tipo === "maquinaria");
  const carros = equipos.filter(e => e.tipo === "carro");
  const flota = [...volquetas, ...maquinas];
  const eqN = id => equipos.find(e => e.id === id)?.nombre || id || "—";

  // Un solo guardado a la vez: un doble clic ya no crea el registro dos veces.
  const registrar = async (tipo, equipo_id, f, datos, costo = 0) => {
    if (ocupado.current) return false;
    ocupado.current = true;
    try {
      const r = await guardarRegistroItai({ tipo, equipo_id: equipo_id || null, fecha: f, costo: num(costo), datos, creado_nombre: usuario.nombre });
      if (!r) { avisar("⚠️ No se pudo guardar. Revisa la conexión."); return false; }
      setData(d => ({ ...d, registros: [...d.registros, r] }));
      avisar("✅ Guardado");
      return true;
    } finally { ocupado.current = false; }
  };
  // Marcar un mantenimiento programado o pendiente como ejecutado (con su costo real).
  const marcarEjecutado = async m => {
    if (ocupado.current) return;
    const txt = window.prompt(`Costo real del mantenimiento (${m.datos?.tipo || ""}). Déjalo vacío si fue sin costo:`, num(m.costo) ? String(m.costo) : "");
    if (txt === null) return;
    const costo = num(String(txt).replace(/[$\s.]/g, "").replace(",", "."));
    ocupado.current = true;
    try {
      const r = await actualizarRegistroItai(m.id, { fecha: hoyCol(), costo, datos: { ...m.datos, estado: "Ejecutado", programadoPara: m.fecha } });
      if (!r) { avisar("⚠️ No se pudo actualizar (solo quien lo registró o Miguel pueden cambiarlo)."); return; }
      setData(d => ({ ...d, registros: d.registros.map(x => x.id === r.id ? r : x) }));
      avisar("✅ Mantenimiento marcado como ejecutado");
    } finally { ocupado.current = false; }
  };
  const borrar = async r => {
    if (!window.confirm("¿Borrar este registro?")) return;
    if (await borrarRegistroItai(r.id)) setData(d => ({ ...d, registros: d.registros.filter(x => x.id !== r.id) }));
    else avisar("⚠️ No se pudo borrar (solo quien lo registró o Miguel pueden borrarlo).");
  };

  const tabs = ["Dashboard", "Viajes", "Maquinaria", "Combustible", "Mantenimiento", "Evidencias", "Ganancias", ...(admin && carros.length ? ["Plataforma"] : []), "Equipos"];
  const iconos = { Dashboard: "📊", Viajes: "🚛", Maquinaria: "⚙️", Combustible: "⛽", Mantenimiento: "🔧", Evidencias: "📝", Ganancias: "💰", Plataforma: "🚗", Equipos: "🗂️" };
  const props = { marcarEjecutado, equipos, flota, volquetas, maquinas, carros, sociedades, config, registros, fecha, eqN, registrar, borrar, admin, usuario, recargar, avisar, setData };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 6 }}>
        <h2 style={{ color: C.blue, margin: 0, fontWeight: 800 }}>🚜 ITAI Equipos <span style={{ color: NAR, fontSize: 14, fontWeight: 700 }}>· Control de flota</span></h2>
        <label style={{ fontSize: 12, color: C.muted, display: "flex", gap: 6, alignItems: "center" }}>Día <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={{ ...INP, width: 150, padding: "5px 8px" }} /></label>
      </div>
      <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 12 }}>Volquetas y maquinaria amarilla de ITAI: viajes, horas, combustible, mantenimiento y ganancias. Solo lo ven Miguel, Iván y Felipe.</div>
      <div style={{ display: "flex", overflowX: "auto", gap: 4, borderBottom: `1px solid ${C.border}`, marginBottom: 14 }}>
        {tabs.map(t => (
          <button key={t} onClick={() => setTab(t)} style={{ background: "none", border: "none", padding: "9px 11px", fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap", cursor: "pointer", color: tab === t ? NAR : C.muted, borderBottom: `2px solid ${tab === t ? NAR : "transparent"}` }}>{iconos[t]} {t}</button>
        ))}
      </div>
      {aviso && <div style={{ background: C.bgCard2, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 12px", marginBottom: 12, fontSize: 13 }}>{aviso}</div>}
      {tab === "Dashboard" && <Dashboard {...props} />}
      {tab === "Viajes" && <Viajes {...props} />}
      {tab === "Maquinaria" && <Jornadas {...props} />}
      {tab === "Combustible" && <Combustible {...props} />}
      {tab === "Mantenimiento" && <Mantenimiento {...props} />}
      {tab === "Evidencias" && <Evidencias {...props} />}
      {tab === "Ganancias" && <Ganancias {...props} />}
      {tab === "Plataforma" && admin && <Plataforma {...props} />}
      {tab === "Equipos" && <Equipos {...props} />}
    </div>
  );
}

function Dashboard({ volquetas, maquinas, equipos, registros, fecha }) {
  const delDia = t => registros.filter(r => r.tipo === t && r.fecha === fecha);
  const viajes = delDia("viaje"), jornadas = delDia("jornada");
  const horas = jornadas.reduce((a, j) => a + calcHoras(j.datos?.horaInicio, j.datos?.horaFin), 0);
  const comb = delDia("combustible").reduce((a, r) => a + num(r.costo), 0);
  const alertas = alertasItai(equipos, registros, hoyCol());
  const novedades = registros.filter(r => r.tipo === "evidencia" && r.fecha === fecha);
  const ultimoComb = id => registros.filter(r => r.tipo === "combustible" && r.equipo_id === id).slice(-1)[0];
  return (
    <div>
      <Grid cols={3}>
        <Kpi label="Viajes del día" valor={viajes.length} color={NAR} />
        <Kpi label="Horas de máquina" valor={horas.toFixed(1)} color={C.blueMid} />
        <Kpi label="Combustible" valor={$(comb)} color={C.green} />
      </Grid>
      {alertas.length > 0 && (
        <Card style={{ marginTop: 14, border: `1px solid ${C.warn}` }}>
          <SectionTitle color={C.warn}>⚠️ Alertas</SectionTitle>
          {alertas.map((a, i) => <div key={i} style={{ fontSize: 12.5, marginBottom: 4, color: a.nivel === "alta" ? C.danger : C.text }}>• <b>{a.equipo}</b>: {a.texto}</div>)}
        </Card>
      )}
      <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1, margin: "16px 0 8px" }}>🚛 Volquetas</div>
      {volquetas.map(v => {
        const n = viajes.filter(x => x.equipo_id === v.id).length, uc = ultimoComb(v.id);
        return (
          <Card key={v.id} style={{ marginBottom: 8, padding: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <div><div style={{ fontWeight: 700 }}>{v.nombre}</div><div style={{ fontSize: 11.5, color: C.muted }}>👤 {v.conductor || "—"} · Responsable: <span style={{ color: NAR }}>{v.responsable || "—"}</span></div>
                {uc && <div style={{ fontSize: 11.5, color: C.green, marginTop: 3 }}>⛽ Último tanqueo {uc.fecha}: {uc.datos?.galones} gal · {$(uc.costo)}</div>}</div>
              <div style={{ textAlign: "right" }}><div style={{ fontSize: 24, fontWeight: 900, color: n ? NAR : C.muted }}>{n}</div><div style={{ fontSize: 10.5, color: C.muted }}>{n ? "viajes" : "sin viajes"}</div></div>
            </div>
          </Card>
        );
      })}
      <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1, margin: "16px 0 8px" }}>⚙️ Maquinaria</div>
      {maquinas.map(m => {
        const h = jornadas.filter(x => x.equipo_id === m.id).reduce((a, j) => a + calcHoras(j.datos?.horaInicio, j.datos?.horaFin), 0);
        return (
          <Card key={m.id} style={{ marginBottom: 8, padding: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <div><div style={{ fontWeight: 700 }}>{m.nombre}</div><div style={{ fontSize: 11.5, color: C.muted }}>👤 {m.conductor || "—"} · Responsable: <span style={{ color: NAR }}>{m.responsable || "—"}</span></div></div>
              <div style={{ textAlign: "right" }}><div style={{ fontSize: 24, fontWeight: 900, color: h ? C.blueMid : C.muted }}>{h.toFixed(1)}</div><div style={{ fontSize: 10.5, color: C.muted }}>{h ? "horas" : "parada"}</div></div>
            </div>
          </Card>
        );
      })}
      {novedades.length > 0 && <>
        <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1, margin: "16px 0 8px" }}>📝 Novedades del día</div>
        {novedades.map(e => <Card key={e.id} style={{ marginBottom: 8, padding: 12, fontSize: 12.5 }}><Tag color={C.muted} text={e.datos?.tipo || "Novedad"} /> {e.equipo_id ? <b>{equipos.find(x => x.id === e.equipo_id)?.nombre}</b> : null} — {e.datos?.observacion}</Card>)}
      </>}
    </div>
  );
}

function Viajes({ volquetas, registros, fecha, eqN, registrar, borrar }) {
  const vacio = { equipo_id: "", fecha: hoyCol(), material: "", destino: "", cantidad: "", horaSalida: "", horaLlegada: "", observacion: "" };
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const del = registros.filter(r => r.tipo === "viaje" && r.fecha === fecha);
  const guardar = async () => {
    if (!f.equipo_id || !f.material) return;
    setGuardando(true);
    const { equipo_id, fecha: fe, ...datos } = f;
    if (await registrar("viaje", equipo_id, fe, datos)) setF({ ...vacio, equipo_id, fecha: fe });
    setGuardando(false);
  };
  return (
    <div>
      <Plegable titulo="➕ Registrar viaje" abierto>
        <Grid>
          <Campo label="Volqueta"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Seleccionar…</option>{volquetas.map(v => <option key={v.id} value={v.id}>{v.nombre} ({v.conductor})</option>)}</select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Material"><select style={INP} value={f.material} onChange={e => setF({ ...f, material: e.target.value })}><option value="">Seleccionar…</option>{MATERIALES.map(m => <option key={m}>{m}</option>)}</select></Campo>
          <Campo label="Destino / proyecto"><input style={INP} value={f.destino} onChange={e => setF({ ...f, destino: e.target.value })} /></Campo>
          <Campo label="Cantidad (m³ / ton)"><input style={INP} value={f.cantidad} onChange={e => setF({ ...f, cantidad: e.target.value })} /></Campo>
          <Grid><Campo label="Salida"><input type="time" style={INP} value={f.horaSalida} onChange={e => setF({ ...f, horaSalida: e.target.value })} /></Campo><Campo label="Llegada"><input type="time" style={INP} value={f.horaLlegada} onChange={e => setF({ ...f, horaLlegada: e.target.value })} /></Campo></Grid>
        </Grid>
        {f.material === "Interno" && <div style={{ fontSize: 12, color: NAR }}>ℹ️ Transporte especial: se cobra como Interno.</div>}
        <Campo label="Observación (opcional)"><input style={INP} value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} /></Campo>
        <div><Btn onClick={guardar} disabled={guardando || !f.equipo_id || !f.material}>+ Registrar viaje</Btn></div>
      </Plegable>
      <SectionTitle>Viajes del {fecha} — {del.length}</SectionTitle>
      {!del.length && <Vacio>Sin viajes para esta fecha</Vacio>}
      {del.map(v => (
        <Fila key={v.id} titulo={eqN(v.equipo_id)} quien={v.creado_nombre} onBorrar={() => borrar(v)}>
          <Tag color={v.datos?.material === "Interno" ? C.danger : NAR} text={v.datos?.material} /> {v.datos?.destino}{v.datos?.cantidad ? ` · ${v.datos.cantidad}` : ""}
          {v.datos?.horaSalida && <div style={{ fontSize: 11.5, color: C.muted, marginTop: 3 }}>🕐 {v.datos.horaSalida} → {v.datos.horaLlegada || "—"}</div>}
          {v.datos?.observacion && <div style={{ fontSize: 11.5, color: NAR, marginTop: 3 }}>📝 {v.datos.observacion}</div>}
        </Fila>
      ))}
    </div>
  );
}

function Jornadas({ maquinas, registros, fecha, eqN, registrar, borrar }) {
  const vacio = { equipo_id: "", fecha: hoyCol(), horaInicio: "", horaFin: "", horometro: "", actividad: "", proyecto: "", observacion: "" };
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const del = registros.filter(r => r.tipo === "jornada" && r.fecha === fecha);
  const h = calcHoras(f.horaInicio, f.horaFin);
  const guardar = async () => {
    if (!f.equipo_id) return;
    setGuardando(true);
    const { equipo_id, fecha: fe, ...datos } = f;
    if (await registrar("jornada", equipo_id, fe, datos)) setF({ ...vacio, fecha: fe });
    setGuardando(false);
  };
  return (
    <div>
      <Plegable titulo="➕ Registrar jornada de máquina" abierto>
        <Grid>
          <Campo label="Máquina"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Seleccionar…</option>{maquinas.map(m => <option key={m.id} value={m.id}>{m.nombre} ({m.conductor})</option>)}</select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Hora inicio"><input type="time" style={INP} value={f.horaInicio} onChange={e => setF({ ...f, horaInicio: e.target.value })} /></Campo>
          <Campo label="Hora fin"><input type="time" style={INP} value={f.horaFin} onChange={e => setF({ ...f, horaFin: e.target.value })} /></Campo>
          <Campo label="Actividad"><input style={INP} value={f.actividad} onChange={e => setF({ ...f, actividad: e.target.value })} /></Campo>
          <Campo label="Proyecto"><input style={INP} value={f.proyecto} onChange={e => setF({ ...f, proyecto: e.target.value })} /></Campo>
          <Campo label="Horómetro al terminar (opcional)"><input type="number" style={INP} value={f.horometro} onChange={e => setF({ ...f, horometro: e.target.value })} /></Campo>
          <Campo label="Observación (opcional)"><input style={INP} value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} /></Campo>
        </Grid>
        {h > 0 && <div style={{ fontSize: 12.5, color: C.blueMid }}>⏱ {h.toFixed(1)} horas trabajadas</div>}
        <div><Btn onClick={guardar} disabled={guardando || !f.equipo_id}>+ Registrar jornada</Btn></div>
      </Plegable>
      <SectionTitle>Jornadas del {fecha} — {del.length}</SectionTitle>
      {!del.length && <Vacio>Sin registros para esta fecha</Vacio>}
      {del.map(m => (
        <Fila key={m.id} titulo={eqN(m.equipo_id)} quien={m.creado_nombre} onBorrar={() => borrar(m)}>
          {m.datos?.actividad}{m.datos?.proyecto ? ` · ${m.datos.proyecto}` : ""}
          <div style={{ fontSize: 11.5, color: C.blueMid, marginTop: 3 }}>⏱ {m.datos?.horaInicio} → {m.datos?.horaFin} = {calcHoras(m.datos?.horaInicio, m.datos?.horaFin).toFixed(1)} h{m.datos?.horometro ? ` · Horómetro ${m.datos.horometro}` : ""}</div>
          {m.datos?.observacion && <div style={{ fontSize: 11.5, color: NAR, marginTop: 3 }}>📝 {m.datos.observacion}</div>}
        </Fila>
      ))}
    </div>
  );
}

function Combustible({ flota, registros, eqN, registrar, borrar }) {
  const vacio = { equipo_id: "", fecha: hoyCol(), galones: "", costo: "", kmHoras: "", observacion: "" };
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const ids = new Set(flota.map(e => e.id));
  const lista = registros.filter(r => r.tipo === "combustible" && ids.has(r.equipo_id)).slice().reverse();
  const guardar = async () => {
    if (!f.equipo_id) return;
    setGuardando(true);
    const { equipo_id, fecha: fe, costo, ...datos } = f;
    if (await registrar("combustible", equipo_id, fe, datos, costo)) setF({ ...vacio, fecha: fe });
    setGuardando(false);
  };
  return (
    <div>
      <Plegable titulo="➕ Registrar tanqueo" abierto>
        <Grid>
          <Campo label="Equipo"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Seleccionar…</option>{flota.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Galones"><input type="number" style={INP} value={f.galones} onChange={e => setF({ ...f, galones: e.target.value })} /></Campo>
          <Campo label="Costo ($)"><input type="number" style={INP} value={f.costo} onChange={e => setF({ ...f, costo: e.target.value })} /></Campo>
          <Campo label="Km / horas al tanquear"><input style={INP} value={f.kmHoras} onChange={e => setF({ ...f, kmHoras: e.target.value })} /></Campo>
          <Campo label="Observación"><input style={INP} value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} /></Campo>
        </Grid>
        <div><Btn onClick={guardar} disabled={guardando || !f.equipo_id}>+ Registrar tanqueo</Btn></div>
      </Plegable>
      <SectionTitle>Historial de tanqueos</SectionTitle>
      {!lista.length && <Vacio>Sin tanqueos registrados</Vacio>}
      {lista.map((c, i) => {
        const prev = lista.slice(i + 1).find(x => x.equipo_id === c.equipo_id);
        const vT = prev ? registros.filter(v => v.tipo === "viaje" && v.equipo_id === c.equipo_id && v.fecha >= prev.fecha && v.fecha <= c.fecha).length : null;
        const hT = prev ? registros.filter(m => m.tipo === "jornada" && m.equipo_id === c.equipo_id && m.fecha >= prev.fecha && m.fecha <= c.fecha).reduce((a, m) => a + calcHoras(m.datos?.horaInicio, m.datos?.horaFin), 0) : null;
        return (
          <Fila key={c.id} titulo={eqN(c.equipo_id)} quien={c.creado_nombre} onBorrar={() => borrar(c)}>
            📅 {c.fecha} · ⛽ {c.datos?.galones || "—"} gal · 💰 {$(c.costo)}
            {c.datos?.kmHoras && <div style={{ fontSize: 11.5, color: C.muted }}>Medidor: {c.datos.kmHoras}</div>}
            {vT !== null && <div style={{ fontSize: 11.5, color: NAR, marginTop: 3 }}>Rendimiento desde el tanqueo anterior: {vT} viajes / {hT.toFixed(1)} h</div>}
            {c.datos?.observacion && <div style={{ fontSize: 11.5, color: C.blueMid, marginTop: 3 }}>📝 {c.datos.observacion}</div>}
          </Fila>
        );
      })}
    </div>
  );
}

function Mantenimiento({ flota, registros, eqN, registrar, borrar, marcarEjecutado }) {
  const vacio = { equipo_id: "", fecha: hoyCol(), tipo: "", descripcion: "", proximaFecha: "", costo: "", estado: "Ejecutado" };
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const ids = new Set(flota.map(e => e.id));
  const lista = registros.filter(r => r.tipo === "mantenimiento" && ids.has(r.equipo_id)).slice().reverse();
  const pendientes = lista.filter(m => (m.datos?.estado || "Ejecutado") !== "Ejecutado");
  const guardar = async () => {
    if (!f.equipo_id || !f.tipo) return;
    setGuardando(true);
    const { equipo_id, fecha: fe, costo, ...datos } = f;
    if (await registrar("mantenimiento", equipo_id, fe, datos, costo)) setF({ ...vacio, fecha: fe });
    setGuardando(false);
  };
  return (
    <div>
      {pendientes.length > 0 && (
        <Card style={{ marginBottom: 12, border: `1px solid ${C.warn}` }}>
          <SectionTitle color={C.warn}>⚠️ Pendientes</SectionTitle>
          {pendientes.map(m => <div key={m.id} style={{ fontSize: 12.5, marginBottom: 3 }}>• {eqN(m.equipo_id)} — {m.datos?.tipo}{m.datos?.proximaFecha ? ` → ${m.datos.proximaFecha}` : ""}</div>)}
        </Card>
      )}
      <Plegable titulo="➕ Registrar mantenimiento" abierto>
        <Grid>
          <Campo label="Equipo"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Seleccionar…</option>{flota.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
          <Campo label="Tipo"><select style={INP} value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}><option value="">Seleccionar…</option>{TIPOS_MANT.map(t => <option key={t}>{t}</option>)}</select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Próximo (fecha)"><input type="date" style={INP} value={f.proximaFecha} onChange={e => setF({ ...f, proximaFecha: e.target.value })} /></Campo>
          <Campo label="Descripción"><input style={INP} value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Campo>
          <Campo label="Costo ($)"><input type="number" style={INP} value={f.costo} onChange={e => setF({ ...f, costo: e.target.value })} /></Campo>
          <Campo label="Estado"><select style={INP} value={f.estado} onChange={e => setF({ ...f, estado: e.target.value })}><option>Ejecutado</option><option>Programado</option><option>Pendiente</option></select></Campo>
        </Grid>
        <div><Btn onClick={guardar} disabled={guardando || !f.equipo_id || !f.tipo}>+ Registrar mantenimiento</Btn></div>
      </Plegable>
      {!lista.length && <Vacio>Sin mantenimientos registrados</Vacio>}
      {lista.map(m => {
        const est = m.datos?.estado || "Ejecutado";
        const col = est === "Ejecutado" ? C.green : est === "Programado" ? C.warn : C.danger;
        return (
          <Fila key={m.id} titulo={eqN(m.equipo_id)} quien={m.creado_nombre} onBorrar={() => borrar(m)} extra={<>{est !== "Ejecutado" && <button onClick={() => marcarEjecutado(m)} style={{ ...BTN_SM, color: C.green }}>✓ Ejecutado</button>}<Tag color={col} text={est} /></>}>
            {m.datos?.tipo}{m.datos?.descripcion ? ` · ${m.datos.descripcion}` : ""}
            <div style={{ fontSize: 11.5, color: C.muted, marginTop: 3 }}>📅 {m.fecha}{m.datos?.proximaFecha ? ` → Próximo: ${m.datos.proximaFecha}` : ""}{num(m.costo) ? ` · 💰 ${$(m.costo)}` : ""}</div>
          </Fila>
        );
      })}
    </div>
  );
}

function Evidencias({ flota, registros, eqN, registrar, borrar }) {
  const vacio = { equipo_id: "", fecha: hoyCol(), tipo: "Novedad", observacion: "" };
  const [f, setF] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const ids = new Set(flota.map(e => e.id));
  const lista = registros.filter(r => r.tipo === "evidencia" && (!r.equipo_id || ids.has(r.equipo_id))).slice().reverse();
  const guardar = async () => {
    if (!f.observacion.trim()) return;
    setGuardando(true);
    const { equipo_id, fecha: fe, ...datos } = f;
    if (await registrar("evidencia", equipo_id, fe, datos)) setF({ ...vacio, fecha: fe });
    setGuardando(false);
  };
  return (
    <div>
      <Plegable titulo="➕ Registrar novedad o evidencia" abierto>
        <Grid cols={3}>
          <Campo label="Equipo (opcional)"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">General</option>{flota.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
          <Campo label="Tipo"><select style={INP} value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}>{TIPOS_EVID.map(t => <option key={t}>{t}</option>)}</select></Campo>
        </Grid>
        <textarea placeholder="Descripción detallada…" value={f.observacion} onChange={e => setF({ ...f, observacion: e.target.value })} style={{ ...INP, height: 80, resize: "vertical" }} />
        <div><Btn onClick={guardar} disabled={guardando || !f.observacion.trim()}>+ Registrar</Btn></div>
      </Plegable>
      {!lista.length && <Vacio>Sin evidencias registradas</Vacio>}
      {lista.map(e => (
        <Fila key={e.id} titulo={<span><Tag color={C.muted} text={e.datos?.tipo || "Novedad"} /> {e.equipo_id ? eqN(e.equipo_id) : "General"} <span style={{ fontWeight: 400, color: C.muted, fontSize: 11.5 }}>· {e.fecha}</span></span>} quien={e.creado_nombre} onBorrar={() => borrar(e)}>
          <div style={{ lineHeight: 1.5 }}>{e.datos?.observacion}</div>
        </Fila>
      ))}
    </div>
  );
}

function Ganancias({ flota, sociedades, config, registros, admin, usuario, registrar, borrar, eqN }) {
  const [mes, setMes] = useState(hoyCol().slice(0, 7));
  const vacio = { equipo_id: "", fecha: hoyCol(), descripcion: "", costo: "" };
  const [f, setF] = useState(vacio);
  // Admin ve todos los equipos; los demás solo donde son socios (la base de
  // datos solo les devuelve sus propias filas de sociedad).
  const misEquipos = admin ? flota : flota.filter(e => sociedades.some(s => s.equipo_id === e.id && s.socio_id === usuario.id));
  const gan = misEquipos.map(eq => gananciasEquipo(eq, registros, config, mes));
  const porSocio = totalesPorSocio(gan, admin ? sociedades : sociedades.filter(s => s.socio_id === usuario.id));
  const total = gan.reduce((a, g) => a + g.utilidad, 0);
  const sinTarifas = !Object.values(config.tarifas_material || {}).some(v => num(v) > 0);
  const imprevistos = registros.filter(r => r.tipo === "imprevisto" && misEquipos.some(e => e.id === r.equipo_id) && r.fecha.slice(0, 7) === mes);
  const miPct = id => sociedades.find(s => s.equipo_id === id && s.socio_id === usuario.id)?.pct;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
        <SectionTitle>💰 Ganancias del mes</SectionTitle>
        <input type="month" value={mes} onChange={e => setMes(e.target.value)} style={{ ...INP, width: 170 }} />
      </div>
      {sinTarifas && <Card style={{ marginBottom: 12, border: `1px solid ${C.warn}`, fontSize: 12.5 }}>⚠️ Las tarifas por material están en cero, así que lo facturado de las volquetas sale en $0. {admin ? "Ponlas en la pestaña Equipos." : "Miguel las pone en la pestaña Equipos."}</Card>}
      {!misEquipos.length && <Vacio>No tienes participación en ningún equipo.</Vacio>}
      {misEquipos.length > 0 && <>
        <Grid cols={admin ? 2 : 1}>
          {admin && <Kpi label="Utilidad total ITAI" valor={$(total)} color={total >= 0 ? C.green : C.danger} />}
          <Kpi label={admin ? "Tu parte (Miguel)" : "Tu parte"} valor={$(Object.entries(porSocio).filter(([n]) => admin ? n === "Miguel" : true).reduce((a, [, v]) => a + v, 0))} color={NAR} />
        </Grid>
        {admin && <Card style={{ marginTop: 12 }}>
          <SectionTitle>👥 Por socio</SectionTitle>
          {Object.entries(porSocio).sort((a, b) => b[1] - a[1]).map(([s, v]) => <div key={s} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "4px 0", borderBottom: `1px solid ${C.border}` }}><span>{s}</span><b style={{ color: v >= 0 ? C.green : C.danger }}>{$(v)}</b></div>)}
        </Card>}
        <div style={{ fontSize: 11, color: C.muted, textTransform: "uppercase", letterSpacing: 1, margin: "16px 0 8px" }}>📋 Por equipo</div>
        {gan.map(g => (
          <Card key={g.eq.id} style={{ marginBottom: 8, padding: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>{g.eq.nombre} <span style={{ fontWeight: 400, fontSize: 11.5, color: C.muted }}>· {g.eq.tipo === "volqueta" ? `${g.viajes} viajes` : `${g.horas.toFixed(1)} h`}</span></div>
            <Grid>
              <div style={{ fontSize: 12 }}>Facturado: <b style={{ color: C.green }}>{$(g.facturado)}</b></div>
              <div style={{ fontSize: 12 }}>{g.eq.tipo === "volqueta" ? "Conductor" : "Operador"}: <span style={{ color: C.danger }}>-{$(g.costoCond + g.costoOp)}</span></div>
              <div style={{ fontSize: 12 }}>Combustible: <span style={{ color: C.danger }}>-{$(g.costoComb)}</span></div>
              <div style={{ fontSize: 12 }}>Mantenimiento: <span style={{ color: C.danger }}>-{$(g.costoMant)}</span></div>
              {g.costoImp > 0 && <div style={{ fontSize: 12 }}>Imprevistos: <span style={{ color: C.danger }}>-{$(g.costoImp)}</span></div>}
            </Grid>
            <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 8, paddingTop: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Utilidad</span>
              <span style={{ fontSize: 15, fontWeight: 900, color: g.utilidad >= 0 ? C.green : C.danger }}>{$(g.utilidad)}</span>
            </div>
            <div style={{ marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {admin ? sociedades.filter(s => s.equipo_id === g.eq.id).map(s => <Tag key={s.id} color={C.muted} text={`${s.socio_nombre} ${s.pct}%`} />)
                : <Tag color={NAR} text={`Tu parte: ${miPct(g.eq.id)}% = ${$(g.utilidad * num(miPct(g.eq.id)) / 100)}`} />}
            </div>
          </Card>
        ))}
        <Plegable titulo="➕ Registrar imprevisto (gasto extra)">
          <Grid>
            <Campo label="Equipo"><select style={INP} value={f.equipo_id} onChange={e => setF({ ...f, equipo_id: e.target.value })}><option value="">Seleccionar…</option>{flota.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
            <Campo label="Fecha"><input type="date" style={INP} value={f.fecha} onChange={e => setF({ ...f, fecha: e.target.value })} /></Campo>
            <Campo label="Descripción"><input style={INP} value={f.descripcion} onChange={e => setF({ ...f, descripcion: e.target.value })} /></Campo>
            <Campo label="Costo ($)"><input type="number" style={INP} value={f.costo} onChange={e => setF({ ...f, costo: e.target.value })} /></Campo>
          </Grid>
          <div><Btn disabled={!f.equipo_id || !f.costo} onClick={async () => { const { equipo_id, fecha: fe, costo, ...datos } = f; if (await registrar("imprevisto", equipo_id, fe, datos, costo)) setF({ ...vacio, fecha: fe }); }}>+ Registrar imprevisto</Btn></div>
        </Plegable>
        {imprevistos.length > 0 && <>
          <SectionTitle>Imprevistos del mes</SectionTitle>
          {imprevistos.map(i => <Fila key={i.id} titulo={eqN(i.equipo_id)} quien={i.creado_nombre} onBorrar={() => borrar(i)}>{i.fecha} · {i.datos?.descripcion} · <b>{$(i.costo)}</b></Fila>)}
        </>}
      </>}
    </div>
  );
}

function Plataforma({ carros, registros, registrar, borrar, marcarEjecutado }) {
  const [carroId, setCarroId] = useState(carros[0]?.id);
  const [periodo, setPeriodo] = useState("mensual");
  const [mes, setMes] = useState(hoyCol().slice(0, 7));
  const [mitad, setMitad] = useState(null);
  const carro = carros.find(c => c.id === carroId) || carros[0];
  const vDia = { fecha: hoyCol(), entregado: "si", montoPagado: "", kmInicio: "", kmFin: "", observacion: "" };
  const vMant = { fecha: hoyCol(), tipo: "", descripcion: "", costo: "", proximaFecha: "", estado: "Ejecutado" };
  const vImp = { fecha: hoyCol(), descripcion: "", costo: "" };
  const [fd, setFd] = useState(vDia), [fm, setFm] = useState(vMant), [fi, setFi] = useState(vImp);
  if (!carro) return <Vacio>No hay carros de plataforma.</Vacio>;
  const a = arqueoCarro(carro, registros, periodoArqueo(periodo, mes, hoyCol(), mitad));
  const dias = registros.filter(r => r.tipo === "dia_carro" && r.equipo_id === carro.id).slice().reverse();
  const gastos = registros.filter(r => (r.tipo === "mantenimiento" || r.tipo === "imprevisto") && r.equipo_id === carro.id).slice().reverse();
  const km = (x) => num(x.kmFin) - num(x.kmInicio);
  return (
    <div>
      {carros.length > 1 && <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>{carros.map(c => <button key={c.id} onClick={() => setCarroId(c.id)} style={{ ...BTN_SM, color: c.id === carro.id ? NAR : C.muted, borderColor: c.id === carro.id ? NAR : C.border }}>{c.placa}</button>)}</div>}
      <Card style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontWeight: 900, fontSize: 16, color: NAR }}>{carro.placa}</div>
            <div style={{ fontSize: 12.5 }}>{carro.descripcion}</div>
            <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>👤 {carro.conductor} · 🏠 Propietaria: <b>{carro.propietario}</b></div>
            {carro.gps_app && <div style={{ fontSize: 12, marginTop: 4 }}>📍 GPS: <a href="gpssec://" onClick={e => { e.preventDefault(); window.location.href = "gpssec://"; setTimeout(() => { window.location.href = "https://play.google.com/store/apps/details?id=com.gpssec"; }, 1500); }} style={{ color: C.blueMid, fontWeight: 700 }}>Abrir {carro.gps_app} 🗺️</a></div>}
          </div>
          <div style={{ textAlign: "right" }}><div style={{ fontSize: 11, color: C.muted }}>Tarifa diaria</div><div style={{ fontSize: 20, fontWeight: 900, color: C.green }}>{$(carro.tarifa_diaria)}</div></div>
        </div>
      </Card>
      <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
        {["semanal", "quincenal", "mensual"].map(p => <button key={p} onClick={() => setPeriodo(p)} style={{ ...BTN_SM, textTransform: "capitalize", color: periodo === p ? NAR : C.muted, borderColor: periodo === p ? NAR : C.border, fontWeight: 700 }}>{p}</button>)}
        {periodo !== "semanal" && <input type="month" value={mes} onChange={e => setMes(e.target.value)} style={{ ...INP, width: 160, padding: "5px 8px" }} />}
        {periodo === "quincenal" && (() => { const actual = periodoArqueo("quincenal", mes, hoyCol(), mitad).desde.endsWith("-01") ? 1 : 2; return [1, 2].map(n => <button key={n} onClick={() => setMitad(n)} style={{ ...BTN_SM, color: actual === n ? NAR : C.muted, borderColor: actual === n ? NAR : C.border, fontWeight: 700 }}>{n === 1 ? "1 al 15" : "16 al fin"}</button>); })()}
      </div>
      <Grid cols={3}>
        <Kpi label="Días trabajados" valor={a.dias} color={C.blueMid} />
        <Kpi label="Tarifa esperada" valor={$(a.esperado)} />
        <Kpi label="Tarifa cobrada" valor={$(a.cobrado)} color={C.green} />
        <Kpi label="Por cobrar" valor={$(a.porCobrar)} color={a.porCobrar > 0 ? C.danger : C.green} />
        <Kpi label="Gastos propietaria" valor={$(a.gastos)} color={C.danger} />
        <Kpi label="Utilidad neta" valor={$(a.utilidad)} color={a.utilidad >= 0 ? C.green : C.danger} />
      </Grid>
      <div style={{ height: 12 }} />
      <Plegable titulo="💵 Registrar el día" abierto>
        <Grid>
          <Campo label="Fecha"><input type="date" style={INP} value={fd.fecha} onChange={e => setFd({ ...fd, fecha: e.target.value })} /></Campo>
          <Campo label="¿Entregó la tarifa?"><div style={{ display: "flex", gap: 6 }}>{[["si", "✓ Sí", C.green], ["parcial", "⚠️ Parcial", C.warn], ["no", "✕ No", C.danger]].map(([v, l, col]) => <button key={v} onClick={() => setFd({ ...fd, entregado: v })} style={{ ...BTN_SM, flex: 1, padding: 7, fontWeight: 700, color: fd.entregado === v ? "#fff" : C.muted, background: fd.entregado === v ? col : "none" }}>{l}</button>)}</div></Campo>
          <Campo label={`Monto pagado (tarifa ${$(carro.tarifa_diaria)})`}><input type="number" style={INP} value={fd.montoPagado} onChange={e => setFd({ ...fd, montoPagado: e.target.value })} /></Campo>
          <Grid><Campo label="Km inicio"><input type="number" style={INP} value={fd.kmInicio} onChange={e => setFd({ ...fd, kmInicio: e.target.value })} /></Campo><Campo label="Km fin"><input type="number" style={INP} value={fd.kmFin} onChange={e => setFd({ ...fd, kmFin: e.target.value })} /></Campo></Grid>
        </Grid>
        {fd.kmInicio && fd.kmFin && <div style={{ fontSize: 12.5, color: km(fd) > 300 ? C.danger : C.green }}>📍 {km(fd).toLocaleString("es-CO")} km{km(fd) > 300 ? " ⚠️ Revisar uso nocturno" : ""}</div>}
        <Campo label="Observaciones del día"><input style={INP} value={fd.observacion} onChange={e => setFd({ ...fd, observacion: e.target.value })} /></Campo>
        <div><Btn onClick={async () => { const { fecha: fe, ...datos } = fd; if (await registrar("dia_carro", carro.id, fe, datos)) setFd({ ...vDia, fecha: fe }); }}>+ Registrar día</Btn></div>
      </Plegable>
      <Plegable titulo="🔧 Mantenimiento del carro">
        <Grid>
          <Campo label="Tipo"><select style={INP} value={fm.tipo} onChange={e => setFm({ ...fm, tipo: e.target.value })}><option value="">Seleccionar…</option>{TIPOS_MANT_CARRO.map(t => <option key={t}>{t}</option>)}</select></Campo>
          <Campo label="Estado"><select style={INP} value={fm.estado} onChange={e => setFm({ ...fm, estado: e.target.value })}><option>Ejecutado</option><option>Programado</option><option>Pendiente</option></select></Campo>
          <Campo label="Fecha"><input type="date" style={INP} value={fm.fecha} onChange={e => setFm({ ...fm, fecha: e.target.value })} /></Campo>
          <Campo label="Próximo"><input type="date" style={INP} value={fm.proximaFecha} onChange={e => setFm({ ...fm, proximaFecha: e.target.value })} /></Campo>
          <Campo label="Descripción"><input style={INP} value={fm.descripcion} onChange={e => setFm({ ...fm, descripcion: e.target.value })} /></Campo>
          <Campo label="Costo ($), lo asume la propietaria"><input type="number" style={INP} value={fm.costo} onChange={e => setFm({ ...fm, costo: e.target.value })} /></Campo>
        </Grid>
        <div><Btn disabled={!fm.tipo} onClick={async () => { const { fecha: fe, costo, ...datos } = fm; if (await registrar("mantenimiento", carro.id, fe, datos, costo)) setFm({ ...vMant, fecha: fe }); }}>+ Registrar mantenimiento</Btn></div>
      </Plegable>
      <Plegable titulo="⚠️ Imprevisto / gasto extra">
        <Grid cols={3}>
          <Campo label="Fecha"><input type="date" style={INP} value={fi.fecha} onChange={e => setFi({ ...fi, fecha: e.target.value })} /></Campo>
          <Campo label="Descripción"><input style={INP} value={fi.descripcion} onChange={e => setFi({ ...fi, descripcion: e.target.value })} /></Campo>
          <Campo label="Costo ($)"><input type="number" style={INP} value={fi.costo} onChange={e => setFi({ ...fi, costo: e.target.value })} /></Campo>
        </Grid>
        <div><Btn disabled={!fi.descripcion || !fi.costo} onClick={async () => { const { fecha: fe, costo, ...datos } = fi; if (await registrar("imprevisto", carro.id, fe, datos, costo)) setFi({ ...vImp, fecha: fe }); }}>+ Registrar imprevisto</Btn></div>
      </Plegable>
      <SectionTitle>📅 Historial de días</SectionTitle>
      {!dias.length && <Vacio>Sin registros aún</Vacio>}
      {dias.map(t => {
        const ent = t.datos?.entregado, col = ent === "si" ? C.green : ent === "parcial" ? C.warn : C.danger;
        return (
          <Fila key={t.id} titulo={<span>{t.fecha} <Tag color={col} text={ent === "si" ? "✓ Pagó" : ent === "parcial" ? "⚠️ Parcial" : "✕ No pagó"} /></span>} onBorrar={() => borrar(t)} extra={<b style={{ color: C.green }}>{$(t.datos?.montoPagado)}</b>}>
            {t.datos?.kmInicio && <span style={{ color: km(t.datos) > 300 ? C.danger : C.muted }}>📍 {km(t.datos).toLocaleString("es-CO")} km{km(t.datos) > 300 ? " ⚠️" : ""}</span>}
            {t.datos?.observacion && <div style={{ fontSize: 11.5, color: NAR, marginTop: 3 }}>📝 {t.datos.observacion}</div>}
          </Fila>
        );
      })}
      {gastos.length > 0 && <>
        <SectionTitle>Gastos del carro</SectionTitle>
        {gastos.map(g => <Fila key={g.id} titulo={`${g.fecha} · ${g.tipo === "mantenimiento" ? g.datos?.tipo : "Imprevisto"}`} onBorrar={() => borrar(g)} extra={g.tipo === "mantenimiento" ? <>{(g.datos?.estado || "Ejecutado") !== "Ejecutado" && <button onClick={() => marcarEjecutado(g)} style={{ ...BTN_SM, color: C.green }}>✓ Ejecutado</button>}<Tag color={C.muted} text={g.datos?.estado || "Ejecutado"} /></> : null}>{g.datos?.descripcion} · <b>{$(g.costo)}</b>{g.datos?.proximaFecha ? ` · Próximo: ${g.datos.proximaFecha}` : ""}</Fila>)}
      </>}
    </div>
  );
}

function Equipos({ flota, config, admin, setData, avisar }) {
  const [tarifas, setTarifas] = useState(() => ({ ...Object.fromEntries(MATERIALES.map(m => [m, 0])), ...(config.tarifas_material || {}) }));
  const [pagoDia, setPagoDia] = useState(num(config.pago_dia_conductor));
  const [edit, setEdit] = useState(() => Object.fromEntries(flota.map(e => [e.id, { ...e }])));
  const guardarTarifas = async () => {
    const t = Object.fromEntries(Object.entries(tarifas).map(([k, v]) => [k, num(v)]));
    const ok = await guardarConfigItai("tarifas_material", t) && await guardarConfigItai("pago_dia_conductor", num(pagoDia));
    if (ok) { setData(d => ({ ...d, config: { ...d.config, tarifas_material: t, pago_dia_conductor: num(pagoDia) } })); avisar("✅ Tarifas guardadas"); }
    else avisar("⚠️ No se pudieron guardar las tarifas.");
  };
  const guardarEquipo = async id => {
    const e = edit[id];
    const cambios = { conductor: e.conductor || null, responsable: e.responsable || null, placa: e.placa || null, soat_vence: e.soat_vence || null, tecno_vence: e.tecno_vence || null, seguro_vence: e.seguro_vence || null, pago_hora_operador: num(e.pago_hora_operador), tarifa_hora: num(e.tarifa_hora) };
    if (await guardarEquipoItai(id, cambios)) { setData(d => ({ ...d, equipos: d.equipos.map(x => x.id === id ? { ...x, ...cambios } : x) })); avisar("✅ Equipo guardado"); }
    else avisar("⚠️ No se pudo guardar el equipo.");
  };
  const set = (id, k, v) => setEdit(x => ({ ...x, [id]: { ...x[id], [k]: v } }));
  const ro = !admin;
  return (
    <div>
      {ro && <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 10 }}>Solo Miguel cambia tarifas y datos de los equipos.</div>}
      <Card style={{ marginBottom: 14 }}>
        <SectionTitle>💲 Tarifas por viaje (lo que se cobra por material)</SectionTitle>
        <Grid cols={3}>
          {MATERIALES.map(m => <Campo key={m} label={m}><input type="number" disabled={ro} style={INP} value={tarifas[m] ?? 0} onChange={e => setTarifas(t => ({ ...t, [m]: e.target.value }))} /></Campo>)}
          <Campo label="Pago al conductor por día"><input type="number" disabled={ro} style={INP} value={pagoDia} onChange={e => setPagoDia(e.target.value)} /></Campo>
        </Grid>
        {admin && <div style={{ marginTop: 10 }}><Btn onClick={guardarTarifas}>Guardar tarifas</Btn></div>}
      </Card>
      {flota.map(eq => {
        const e = edit[eq.id] || eq;
        return (
          <Card key={eq.id} style={{ marginBottom: 10 }}>
            <div style={{ fontWeight: 800, color: C.blue, marginBottom: 8 }}>{eq.tipo === "volqueta" ? "🚛" : "⚙️"} {eq.nombre}</div>
            <Grid cols={3}>
              <Campo label={eq.tipo === "volqueta" ? "Conductor" : "Operador"}><input disabled={ro} style={INP} value={e.conductor || ""} onChange={x => set(eq.id, "conductor", x.target.value)} /></Campo>
              <Campo label="Responsable"><input disabled={ro} style={INP} value={e.responsable || ""} onChange={x => set(eq.id, "responsable", x.target.value)} /></Campo>
              {eq.tipo === "volqueta" ? <Campo label="Placa"><input disabled={ro} style={INP} value={e.placa || ""} onChange={x => set(eq.id, "placa", x.target.value)} /></Campo>
                : <Campo label="Cobro al cliente por hora"><input type="number" disabled={ro} style={INP} value={e.tarifa_hora ?? 0} onChange={x => set(eq.id, "tarifa_hora", x.target.value)} /></Campo>}
              {eq.tipo === "maquinaria" && <Campo label="Pago al operador por hora"><input type="number" disabled={ro} style={INP} value={e.pago_hora_operador ?? 0} onChange={x => set(eq.id, "pago_hora_operador", x.target.value)} /></Campo>}
              {eq.tipo === "volqueta" && <Campo label="SOAT vence"><input type="date" disabled={ro} style={INP} value={e.soat_vence || ""} onChange={x => set(eq.id, "soat_vence", x.target.value)} /></Campo>}
              {eq.tipo === "volqueta" && <Campo label="Tecnomecánica vence"><input type="date" disabled={ro} style={INP} value={e.tecno_vence || ""} onChange={x => set(eq.id, "tecno_vence", x.target.value)} /></Campo>}
              <Campo label="Seguro vence"><input type="date" disabled={ro} style={INP} value={e.seguro_vence || ""} onChange={x => set(eq.id, "seguro_vence", x.target.value)} /></Campo>
            </Grid>
            {admin && <div style={{ marginTop: 10 }}><button style={{ ...BTN_SM, color: NAR, borderColor: NAR, fontWeight: 700 }} onClick={() => guardarEquipo(eq.id)}>Guardar</button></div>}
          </Card>
        );
      })}
    </div>
  );
}
