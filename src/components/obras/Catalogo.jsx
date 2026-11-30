import { useState, useEffect, useMemo } from "react";
import { C, INP, BTN_SM } from "../../lib/constants.js";
import { guardar, borrar, insertarVarios, loadCatalogo, loadInsumos, loadTodosApu, loadApuCatalogo, guardarApuCatalogo, loadHistorialPrecios } from "../../lib/obrasApi.js";
import { parsePegado } from "../../lib/obrasCalc.js";
import { Modal, Campo, Registros, Pill, SubTabs, btnPrimario, btnSec, $, n, UNIDADES_OE } from "./comunes.jsx";

// ── CATÁLOGO DE PRECIOS ───────────────────────────────────────────────────────
// Actividades con su costo de mano de obra y de materiales por unidad (todo
// costo = la suma). Si una actividad tiene análisis por insumos, sus costos se
// recalculan solos cuando cambia el precio de un insumo.

const TIPOS_INSUMO = [["material", "Material"], ["mano_obra", "Mano de obra"], ["equipo", "Equipo / herramienta"], ["transporte", "Transporte"]];
const CAMPOS_ACT = (capitulos) => [
  { k: "capitulo", label: "Capítulo", req: true, placeholder: "Ej. Pañetes", lista: capitulos },
  { k: "codigo", label: "Código", placeholder: "Ej. PA-05" },
  { k: "descripcion", label: "Descripción", req: true, ancho: 2 },
  { k: "unidad", label: "Unidad", tipo: "select", opciones: UNIDADES_OE, vacio: false },
  { k: "costo_mo", label: "Costo mano de obra por unidad", tipo: "money" },
  { k: "costo_material", label: "Costo materiales por unidad", tipo: "money" },
  { k: "rendimiento", label: "Rendimiento", placeholder: "Ej. 12 m²/día, oficial + ayudante" },
  { k: "palabras", label: "Palabras clave (para encontrarla)", placeholder: "pañete revoque repello", ancho: 2 },
  { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 },
];

function ApuModal({ act, insumos, onClose, onGuardado }) {
  const [filas, setFilas] = useState(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { loadApuCatalogo(act.id).then((f) => setFilas(f || [])); }, [act.id]);
  const porId = Object.fromEntries(insumos.map((i) => [i.id, i]));
  const valor = (f) => n(f.cantidad) * n(porId[f.insumo_id]?.precio) * (1 + n(f.desperdicio_pct) / 100);
  const mo = (filas || []).filter((f) => porId[f.insumo_id]?.tipo === "mano_obra").reduce((s, f) => s + valor(f), 0);
  const mat = (filas || []).filter((f) => porId[f.insumo_id] && porId[f.insumo_id].tipo !== "mano_obra").reduce((s, f) => s + valor(f), 0);
  const set = (i, k, v) => setFilas((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const ok = async () => {
    if (filas.some((f) => !f.insumo_id)) { alert("Hay filas sin insumo."); return; }
    setGuardando(true);
    const r = await guardarApuCatalogo(act.id, filas.map((f) => ({ insumo_id: f.insumo_id, cantidad: n(f.cantidad), desperdicio_pct: n(f.desperdicio_pct) })));
    setGuardando(false);
    if (r) { onGuardado(); onClose(); }
  };
  const inp = { ...INP, padding: "5px 7px", fontSize: 12.5 };
  return (
    <Modal titulo="Análisis por insumos" onClose={onClose} ancho={860}>
      <div style={{ color: C.muted, fontSize: 13, marginBottom: 10 }}>{act.descripcion} · por {act.unidad}. Cuando cambies el precio de un insumo, esta actividad se recalcula sola.</div>
      {!filas ? <div style={{ color: C.muted }}>Cargando...</div> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(220px,2fr) 110px 100px 120px 30px", gap: 6, fontSize: 11.5, color: C.muted, marginBottom: 4 }}>
            <span>Insumo</span><span>Cantidad por {act.unidad}</span><span>Desperdicio %</span><span style={{ textAlign: "right" }}>Valor</span><span />
          </div>
          {filas.map((f, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(220px,2fr) 110px 100px 120px 30px", gap: 6, marginBottom: 4, alignItems: "center", fontSize: 12.5 }}>
              <select style={inp} value={f.insumo_id || ""} onChange={(e) => set(i, "insumo_id", e.target.value)}>
                <option value="">Escoge el insumo...</option>
                {TIPOS_INSUMO.map(([t, l]) => <optgroup key={t} label={l}>{insumos.filter((x) => x.tipo === t).map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.unidad}) · {$(x.precio)}</option>)}</optgroup>)}
              </select>
              <input style={inp} type="number" step="any" min="0" value={f.cantidad ?? ""} onChange={(e) => set(i, "cantidad", e.target.value)} />
              <input style={inp} type="number" step="any" min="0" value={f.desperdicio_pct ?? ""} onChange={(e) => set(i, "desperdicio_pct", e.target.value)} />
              <span style={{ textAlign: "right" }}>{$(valor(f))}</span>
              <button onClick={() => setFilas((xs) => xs.filter((_, j) => j !== i))} style={{ ...BTN_SM, padding: "2px 6px", color: C.danger }}>✕</button>
            </div>
          ))}
          <button onClick={() => setFilas((xs) => [...xs, { insumo_id: "", cantidad: "", desperdicio_pct: 0 }])} style={{ ...btnSec(), marginTop: 4 }}>+ Insumo</button>
          <div style={{ display: "flex", gap: 18, justifyContent: "flex-end", marginTop: 12, fontSize: 13.5 }}>
            <span>Mano de obra: <b>{$(mo)}</b></span><span>Materiales y equipos: <b>{$(mat)}</b></span><span style={{ color: C.blue }}>Todo costo: <b>{$(mo + mat)}</b></span>
          </div>
          <div style={{ color: C.muted, fontSize: 11.5, marginTop: 6 }}>Para la mano de obra usa el jornal y la cantidad de días por unidad: si una cuadrilla hace 12 m² al día, la cantidad es 1 ÷ 12 = 0,0833.</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
            <button onClick={onClose} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={ok} disabled={guardando} style={btnPrimario(!guardando)}>{guardando ? "Guardando..." : "Guardar análisis"}</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function HistorialModal({ act, onClose }) {
  const [h, setH] = useState(null);
  useEffect(() => { loadHistorialPrecios(act.id).then(setH); }, [act.id]);
  return (
    <Modal titulo="Historial de precios" onClose={onClose} ancho={620}>
      <div style={{ color: C.muted, fontSize: 13, marginBottom: 10 }}>{act.descripcion}</div>
      {!h ? "Cargando..." : (
        <table style={{ width: "100%", fontSize: 12.5, borderCollapse: "collapse" }}>
          <thead><tr style={{ color: C.muted }}><th style={{ textAlign: "left" }}>Fecha</th><th style={{ textAlign: "right" }}>Mano de obra</th><th style={{ textAlign: "right" }}>Materiales</th><th style={{ textAlign: "right" }}>Todo costo</th><th style={{ textAlign: "left", paddingLeft: 10 }}>Por</th></tr></thead>
          <tbody>{h.map((x) => <tr key={x.id} style={{ borderTop: `1px solid ${C.border}` }}><td>{new Date(x.fecha).toLocaleString("es-CO")}</td><td style={{ textAlign: "right" }}>{$(x.costo_mo)}</td><td style={{ textAlign: "right" }}>{$(x.costo_material)}</td><td style={{ textAlign: "right" }}>{$(n(x.costo_mo) + n(x.costo_material))}</td><td style={{ paddingLeft: 10 }}>{x.por_nombre}</td></tr>)}</tbody>
        </table>
      )}
    </Modal>
  );
}

function PegarExcel({ catalogo, onClose, onListo }) {
  const [texto, setTexto] = useState("");
  const { filas, errores } = useMemo(() => parsePegado(texto), [texto]);
  const porCodigo = Object.fromEntries(catalogo.filter((c) => c.codigo).map((c) => [c.codigo.trim().toUpperCase(), c]));
  const [guardando, setGuardando] = useState(false);
  const nuevas = filas.filter((f) => !(f.codigo && porCodigo[f.codigo.toUpperCase()]));
  const cambios = filas.filter((f) => f.codigo && porCodigo[f.codigo.toUpperCase()]);
  const plantilla = () => {
    const csv = "﻿Capítulo;Código;Descripción;Unidad;Mano de obra por unidad;Materiales por unidad\nPañetes;PA-01;Pañete liso muros interiores;m²;17000;8200\n";
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "plantilla-precios-obras-externas.csv"; a.click();
  };
  const importar = async () => {
    setGuardando(true);
    let ok = await insertarVarios("oe_catalogo", nuevas);
    for (const f of cambios) {
      const c = porCodigo[f.codigo.toUpperCase()];
      ok = ok && !!(await guardar("oe_catalogo", { id: c.id, capitulo: f.capitulo, descripcion: f.descripcion, unidad: f.unidad, costo_mo: f.costo_mo, costo_material: f.costo_material, ejemplo: false }));
    }
    setGuardando(false);
    if (ok) { onListo(); onClose(); }
  };
  return (
    <Modal titulo="Pegar la lista de precios desde Excel" onClose={onClose} ancho={900}>
      <div style={{ fontSize: 13, color: C.text, marginBottom: 8 }}>
        En Excel selecciona las filas con estas columnas, en este orden: <b>Capítulo · Código · Descripción · Unidad · Mano de obra por unidad · Materiales por unidad</b>. Cópialas (Ctrl+C) y pégalas aquí (Ctrl+V).
        Si el código ya existe en el catálogo, se actualiza su precio; si no, se agrega.
        <button onClick={plantilla} style={{ ...btnSec(), marginLeft: 8 }}>⬇️ Descargar plantilla</button>
      </div>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Pega aquí..." style={{ ...INP, minHeight: 140, fontFamily: "monospace", fontSize: 12 }} />
      {(filas.length > 0 || errores.length > 0) && (
        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          <div style={{ color: C.green, fontWeight: 700 }}>{nuevas.length} actividades nuevas · {cambios.length} con precio actualizado</div>
          {errores.map((e, i) => <div key={i} style={{ color: C.warn }}>⚠️ {e}</div>)}
          <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 6 }}>
            <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
              <tbody>{filas.map((f, i) => <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}><td>{f.capitulo}</td><td>{f.codigo}</td><td>{f.descripcion}</td><td>{f.unidad}</td><td style={{ textAlign: "right" }}>{$(f.costo_mo)}</td><td style={{ textAlign: "right" }}>{$(f.costo_material)}</td><td style={{ color: cambios.includes(f) ? C.blueMid : C.green, paddingLeft: 8 }}>{cambios.includes(f) ? "actualiza" : "nueva"}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
        <button onClick={onClose} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
        <button onClick={importar} disabled={!filas.length || guardando} style={btnPrimario(filas.length > 0 && !guardando)}>{guardando ? "Importando..." : `Importar ${filas.length} actividades`}</button>
      </div>
    </Modal>
  );
}

export function Catalogo() {
  const [vista, setVista] = useState("actividades");
  const [catalogo, setCatalogo] = useState(null);
  const [insumos, setInsumos] = useState([]);
  const [apu, setApu] = useState([]);
  const [buscar, setBuscar] = useState("");
  const [editando, setEditando] = useState(null);
  const [apuDe, setApuDe] = useState(null);
  const [historialDe, setHistorialDe] = useState(null);
  const [pegar, setPegar] = useState(false);
  const [verInactivas, setVerInactivas] = useState(false);
  const cargar = async () => {
    const [c, i, a] = await Promise.all([loadCatalogo(), loadInsumos(), loadTodosApu()]);
    setCatalogo(c || []); setInsumos(i || []); setApu(a || []);
  };
  useEffect(() => { cargar(); }, []);
  const conApu = new Set(apu.map((a) => a.catalogo_id));
  const usoInsumo = {}; apu.forEach((a) => { usoInsumo[a.insumo_id] = (usoInsumo[a.insumo_id] || 0) + 1; });
  const capitulos = [...new Set((catalogo || []).map((c) => c.capitulo))].sort();
  const q = buscar.trim().toLowerCase();
  const visibles = (catalogo || []).filter((c) => (verInactivas || c.activo) && (!q || `${c.codigo} ${c.descripcion} ${c.capitulo} ${c.palabras || ""}`.toLowerCase().includes(q)));
  const ejemplos = (catalogo || []).filter((c) => c.ejemplo).length;

  const guardarAct = async () => {
    const f = editando;
    if (!f.capitulo?.trim() || !f.descripcion?.trim()) { alert("Falta el capítulo o la descripción."); return; }
    const fila = { ...f, costo_mo: n(f.costo_mo), costo_material: n(f.costo_material), ejemplo: false };
    if (await guardar("oe_catalogo", fila)) { setEditando(null); cargar(); }
  };
  const borrarEjemplos = async () => {
    if (!confirm(`Se van a borrar las ${ejemplos} actividades y los insumos de EJEMPLO. Las cotizaciones ya hechas no cambian. ¿Seguir?`)) return;
    for (const c of catalogo.filter((x) => x.ejemplo)) await borrar("oe_catalogo", c.id);
    const usados = new Set((await loadTodosApu() || []).map((a) => a.insumo_id));
    for (const i of insumos.filter((x) => x.ejemplo && !usados.has(x.id))) await borrar("oe_insumos", i.id);
    cargar();
  };

  if (!catalogo) return <div style={{ color: C.muted }}>Cargando catálogo...</div>;
  return (
    <div>
      <SubTabs tabs={[["actividades", `🧱 Actividades (${catalogo.filter((c) => c.activo).length})`], ["insumos", `🧾 Insumos (${insumos.length})`]]} activo={vista} onChange={setVista} />
      {ejemplos > 0 && (
        <div style={{ background: C.warn + "14", border: `1px solid ${C.warn}55`, borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span>⚠️ Hay <b>{ejemplos}</b> actividades con <b>precios de ejemplo</b> (aproximados de Barranquilla). Cuando llegue la lista de Iván, pégala desde Excel y borra los ejemplos.</span>
          <button onClick={borrarEjemplos} style={btnSec(C.danger)}>Borrar ejemplos</button>
        </div>
      )}
      {vista === "actividades" && (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
            <input style={{ ...INP, flex: "1 1 220px", width: "auto" }} placeholder="🔍 Buscar actividad..." value={buscar} onChange={(e) => setBuscar(e.target.value)} />
            <label style={{ fontSize: 12, color: C.muted, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} /> Ver inactivas</label>
            <button onClick={() => setPegar(true)} style={btnSec()}>📋 Pegar desde Excel</button>
            <button onClick={() => setEditando({ capitulo: "", codigo: "", descripcion: "", unidad: "m²", costo_mo: "", costo_material: "", activo: true })} style={btnPrimario()}>+ Actividad</button>
          </div>
          {capitulos.map((cap) => {
            const filas = visibles.filter((c) => c.capitulo === cap);
            if (!filas.length) return null;
            return (
              <div key={cap} style={{ marginBottom: 14 }}>
                <div style={{ color: C.blue, fontWeight: 800, fontSize: 13.5, marginBottom: 4 }}>{cap}</div>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                    <thead><tr style={{ color: C.muted }}><th style={{ textAlign: "left", width: 60 }}>Código</th><th style={{ textAlign: "left" }}>Descripción</th><th>Und</th><th style={{ textAlign: "right" }}>Mano de obra</th><th style={{ textAlign: "right" }}>Materiales</th><th style={{ textAlign: "right" }}>Todo costo</th><th /></tr></thead>
                    <tbody>
                      {filas.map((c) => (
                        <tr key={c.id} style={{ borderTop: `1px solid ${C.border}`, opacity: c.activo ? 1 : 0.5 }}>
                          <td style={{ padding: "5px 4px", color: C.muted }}>{c.codigo}</td>
                          <td style={{ padding: "5px 4px" }}>{c.descripcion} {c.ejemplo && <Pill texto="ejemplo" color={C.warn} />} {conApu.has(c.id) && <Pill texto="por insumos" color={C.blueMid} />}
                            {c.rendimiento && <div style={{ color: C.muted, fontSize: 11 }}>{c.rendimiento}</div>}</td>
                          <td style={{ textAlign: "center" }}>{c.unidad}</td>
                          <td style={{ textAlign: "right" }}>{$(c.costo_mo)}</td>
                          <td style={{ textAlign: "right" }}>{$(c.costo_material)}</td>
                          <td style={{ textAlign: "right", fontWeight: 700, color: C.blue }}>{$(n(c.costo_mo) + n(c.costo_material))}</td>
                          <td style={{ whiteSpace: "nowrap", textAlign: "right", paddingLeft: 6 }}>
                            <button title="Análisis por insumos" onClick={() => setApuDe(c)} style={{ ...BTN_SM, padding: "2px 7px" }}>🧮</button>
                            <button title="Historial de precios" onClick={() => setHistorialDe(c)} style={{ ...BTN_SM, padding: "2px 7px", marginLeft: 3 }}>🕓</button>
                            <button title="Editar" onClick={() => setEditando({ ...c })} style={{ ...BTN_SM, padding: "2px 7px", marginLeft: 3 }}>✏️</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
          {!visibles.length && <div style={{ color: C.muted }}>No hay actividades con esa búsqueda.</div>}
        </>
      )}
      {vista === "insumos" && (
        <Registros titulo="Insumos" ayuda="Precio de cada material, jornal, equipo o transporte. Al cambiar un precio se recalculan solas las actividades que lo usan."
          campos={[{ k: "tipo", label: "Tipo", tipo: "select", opciones: TIPOS_INSUMO, vacio: false }, { k: "nombre", label: "Nombre", req: true }, { k: "unidad", label: "Unidad", placeholder: "bulto, m³, día..." }, { k: "precio", label: "Precio", tipo: "money", req: true }]}
          nuevo={{ tipo: "material", nombre: "", unidad: "", precio: "" }}
          filas={insumos}
          columnas={[
            { label: "Tipo", v: (f) => TIPOS_INSUMO.find((t) => t[0] === f.tipo)?.[1] },
            { label: "Nombre", v: (f) => <>{f.nombre} {f.ejemplo && <Pill texto="ejemplo" color={C.warn} />}</> },
            { label: "Unidad", v: (f) => f.unidad },
            { label: "Precio", der: true, v: (f) => $(f.precio) },
            { label: "Usado en", der: true, v: (f) => usoInsumo[f.id] ? `${usoInsumo[f.id]} act.` : "—" },
          ]}
          onGuardar={async (f) => { const r = await guardar("oe_insumos", { ...f, ejemplo: false }); if (r) cargar(); return !!r; }}
          onBorrar={async (id) => { if (usoInsumo[id]) { alert("Este insumo se usa en análisis de actividades; quítalo de ellos primero."); return; } if (await borrar("oe_insumos", id)) cargar(); }}
        />
      )}
      {editando && (
        <Modal titulo={editando.id ? "Editar actividad" : "Nueva actividad"} onClose={() => setEditando(null)}>
          {editando.id && conApu.has(editando.id) && <div style={{ color: C.blueMid, fontSize: 12.5, marginBottom: 8 }}>Esta actividad tiene análisis por insumos: sus costos se calculan desde él (🧮). Si los cambias aquí, se vuelven a calcular cuando cambie un insumo.</div>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            {CAMPOS_ACT(capitulos).map((c) => c.lista ? (
              <label key={c.k} style={{ display: "block" }}>
                <div style={{ color: C.muted, fontSize: 11.5, marginBottom: 3 }}>{c.label} *</div>
                <input list="oe-capitulos" style={INP} value={editando[c.k] ?? ""} onChange={(e) => setEditando((x) => ({ ...x, [c.k]: e.target.value }))} placeholder={c.placeholder} />
                <datalist id="oe-capitulos">{capitulos.map((x) => <option key={x} value={x} />)}</datalist>
              </label>
            ) : <Campo key={c.k} c={c} valor={editando[c.k]} onChange={(v) => setEditando((x) => ({ ...x, [c.k]: v }))} />)}
            <Campo c={{ k: "activo", label: "Estado", tipo: "bool", texto: "Activa (aparece en el cotizador)" }} valor={editando.activo} onChange={(v) => setEditando((x) => ({ ...x, activo: v }))} />
          </div>
          <div style={{ color: C.blue, fontWeight: 700, marginTop: 10 }}>Todo costo: {$(n(editando.costo_mo) + n(editando.costo_material))}</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
            <button onClick={() => setEditando(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={guardarAct} style={btnPrimario()}>Guardar</button>
          </div>
        </Modal>
      )}
      {apuDe && <ApuModal act={apuDe} insumos={insumos} onClose={() => setApuDe(null)} onGuardado={cargar} />}
      {historialDe && <HistorialModal act={historialDe} onClose={() => setHistorialDe(null)} />}
      {pegar && <PegarExcel catalogo={catalogo} onClose={() => setPegar(false)} onListo={cargar} />}
    </div>
  );
}
