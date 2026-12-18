import { useState, useEffect, useMemo } from "react";
import { C, INP, BTN_SM } from "../../lib/constants.js";
import { guardar, borrar, reemplazarHijos, loadCotizaciones, loadItemsCotizacion, loadClientes, loadCatalogo, nuevaVersionCotizacion, asistenteIA, listar } from "../../lib/obrasApi.js";
import { totalesCotizacion, itemsParaObra, proponerDesdeTexto, precioVenta, totalesOC } from "../../lib/obrasCalc.js";
import { htmlCotizacion, descargarPDF } from "../../lib/obrasPdf.js";
import { Modal, Campo, Pill, Kpi, btnPrimario, btnSec, $, n, UNIDADES_OE } from "./comunes.jsx";

// ── COTIZADOR ─────────────────────────────────────────────────────────────────
export const ESTADOS_COT = {
  borrador: { label: "Borrador", color: C.muted },
  enviada: { label: "Enviada", color: C.warn },
  aprobada: { label: "Ganada", color: C.green },
  perdida: { label: "Perdida", color: C.danger },
  reemplazada: { label: "Reemplazada", color: C.muted },
};
export const numeroCot = (c) => `${c.tipo === "pre" ? "PC" : "COT"}-${String(c.consecutivo).padStart(4, "0")}${c.version > 1 ? ` v${c.version}` : ""}`;

const CAMPOS_CLIENTE = [
  { k: "nombre", label: "Nombre o razón social", req: true, ancho: 2 }, { k: "nit", label: "NIT / C.C." }, { k: "contacto", label: "Persona de contacto" },
  { k: "telefono", label: "Teléfono" }, { k: "email", label: "Correo" }, { k: "direccion", label: "Dirección" }, { k: "ciudad", label: "Ciudad" },
  { k: "notas", label: "Notas", tipo: "textarea", ancho: 2 },
];
export { CAMPOS_CLIENTE };

function SelectorCatalogo({ catalogo, onAgregar, onClose }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState({});
  const buscar = q.trim().toLowerCase();
  const lista = catalogo.filter((c) => c.activo && (!buscar || `${c.codigo} ${c.descripcion} ${c.capitulo} ${c.palabras || ""}`.toLowerCase().includes(buscar)));
  const capitulos = [...new Set(lista.map((c) => c.capitulo))];
  const elegidas = Object.entries(sel).filter(([, v]) => v !== undefined);
  return (
    <Modal titulo="Agregar actividades del catálogo" onClose={onClose} ancho={860}>
      <input autoFocus style={{ ...INP, marginBottom: 10 }} placeholder="🔍 Buscar (pañete, muro, enchape...)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ maxHeight: "55vh", overflowY: "auto" }}>
        {capitulos.map((cap) => (
          <div key={cap} style={{ marginBottom: 8 }}>
            <div style={{ color: C.blue, fontWeight: 700, fontSize: 13 }}>{cap}</div>
            {lista.filter((c) => c.capitulo === cap).map((c) => (
              <div key={c.id} style={{ display: "grid", gridTemplateColumns: "24px 1fr 110px 110px", gap: 8, alignItems: "center", fontSize: 12.5, padding: "3px 0", borderTop: `1px solid ${C.border}` }}>
                <input type="checkbox" checked={sel[c.id] !== undefined} onChange={(e) => setSel((s) => ({ ...s, [c.id]: e.target.checked ? "" : undefined }))} />
                <span>{c.descripcion} <span style={{ color: C.muted }}>({c.unidad})</span></span>
                <span style={{ color: C.muted, textAlign: "right" }}>MO {$(c.costo_mo)}<br />TC {$(n(c.costo_mo) + n(c.costo_material))}</span>
                {sel[c.id] !== undefined ? <input type="number" min="0" step="any" placeholder={`Cantidad (${c.unidad})`} style={{ ...INP, padding: "4px 6px" }} value={sel[c.id]} onChange={(e) => setSel((s) => ({ ...s, [c.id]: e.target.value }))} /> : <span />}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
        <button onClick={onClose} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
        <button disabled={!elegidas.length} onClick={() => { onAgregar(elegidas.map(([id, cantidad]) => ({ catalogo: catalogo.find((c) => c.id === id), cantidad }))); onClose(); }} style={btnPrimario(elegidas.length > 0)}>Agregar {elegidas.length || ""}</button>
      </div>
    </Modal>
  );
}

function ProponerModal({ catalogo, descripcionInicial, onAgregar, onClose }) {
  const [texto, setTexto] = useState(descripcionInicial || "");
  const [props, setProps] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [fuente, setFuente] = useState("");
  const proponer = async () => {
    setCargando(true);
    const ia = await asistenteIA("cotizacion", texto, catalogo.filter((c) => c.activo).map((c) => ({ id: c.id, d: c.descripcion, u: c.unidad, cap: c.capitulo })));
    if (ia?.items?.length) {
      setProps(ia.items.map((x) => ({ catalogo: catalogo.find((c) => c.id === x.id), cantidad: x.cantidad ?? "", nota: x.nota, ok: true })).filter((x) => x.catalogo));
      setFuente("ia");
    } else {
      setProps(proponerDesdeTexto(texto, catalogo).map((x) => ({ ...x, ok: true })));
      setFuente("palabras");
    }
    setCargando(false);
  };
  return (
    <Modal titulo="✨ Proponer actividades desde la descripción" onClose={onClose} ancho={820}>
      <div style={{ fontSize: 13, color: C.muted, marginBottom: 6 }}>Describe el trabajo como te lo contó el cliente. Ej.: <i>"Remodelación de baño de 3x2: demoler enchape, pañetar, enchapar piso y pared, cambiar sanitario"</i>. La app propone las actividades y tú revisas cantidades.</div>
      <textarea style={{ ...INP, minHeight: 80 }} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <button onClick={proponer} disabled={!texto.trim() || cargando} style={{ ...btnPrimario(!!texto.trim() && !cargando), marginTop: 8 }}>{cargando ? "Pensando..." : "Proponer"}</button>
      {props && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 11.5, color: C.muted, marginBottom: 6 }}>{fuente === "ia" ? "Propuesta hecha con IA (Claude)." : "Propuesta por palabras clave del catálogo."} Revisa y ajusta las cantidades.</div>
          {!props.length && <div style={{ color: C.warn, fontSize: 13 }}>No encontré actividades del catálogo que coincidan. Agrégalas a mano.</div>}
          {props.map((p, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: "24px 1fr 130px", gap: 8, alignItems: "center", fontSize: 12.5, padding: "4px 0", borderTop: `1px solid ${C.border}` }}>
              <input type="checkbox" checked={p.ok} onChange={(e) => setProps((xs) => xs.map((x, j) => (j === i ? { ...x, ok: e.target.checked } : x)))} />
              <span>{p.catalogo.descripcion} <span style={{ color: C.muted }}>({p.catalogo.unidad})</span>{p.nota && <div style={{ color: C.muted, fontSize: 11 }}>{p.nota}</div>}</span>
              <input type="number" min="0" step="any" style={{ ...INP, padding: "4px 6px" }} placeholder="Cantidad" value={p.cantidad} onChange={(e) => setProps((xs) => xs.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} />
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <button onClick={onClose} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={() => { onAgregar(props.filter((p) => p.ok)); onClose(); }} disabled={!props.some((p) => p.ok)} style={btnPrimario(props.some((p) => p.ok))}>Agregar a la cotización</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

const desdeCatalogo = (c, cantidad) => ({ id: crypto.randomUUID(), catalogo_id: c.id, capitulo: c.capitulo, descripcion: c.descripcion, unidad: c.unidad, cantidad: cantidad ?? "", costo_mo: n(c.costo_mo), costo_material: n(c.costo_material) });

function Editor({ cot: cot0, clientes, setClientes, catalogo, usuario, onVolver, onCambio, onIrObra }) {
  const [cot, setCot] = useState(cot0);
  const [items, setItems] = useState(null);
  const [sucio, setSucio] = useState(false);
  const [modal, setModal] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (cot0.id) loadItemsCotizacion(cot0.id).then((x) => setItems(x || [])); else setItems([]); }, [cot0.id]);
  const editable = cot.estado === "borrador";
  const set = (k, v) => { setCot((c) => ({ ...c, [k]: v })); setSucio(true); };
  const setItem = (i, k, v) => { setItems((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x))); setSucio(true); };
  const agregar = (lista) => { setItems((xs) => [...xs, ...lista.map((p) => desdeCatalogo(p.catalogo, p.cantidad))]); setSucio(true); };
  const tot = useMemo(() => totalesCotizacion(cot, items || []), [cot, items]);
  const cliente = clientes.find((c) => c.id === cot.cliente_id);

  const guardarTodo = async () => {
    if (!cot.titulo?.trim()) { alert("Ponle un título a la cotización (ej. Remodelación baño apto 502)."); return null; }
    if (items.some((x) => !x.descripcion?.trim())) { alert("Hay ítems sin descripción."); return null; }
    setOcupado(true);
    const { creado_por, creado_nombre, ...campos } = cot;
    const nums = ["admin_pct", "imprev_pct", "util_pct", "iva_pct", "anticipo_pct", "validez_dias"];
    nums.forEach((k) => { campos[k] = n(campos[k]); });
    campos.plazo_dias = campos.plazo_dias === "" || campos.plazo_dias == null ? null : +campos.plazo_dias;
    const g = await guardar("oe_cotizaciones", campos);
    let ok = !!g;
    if (g) ok = await reemplazarHijos("oe_cotizacion_items", "cotizacion_id", g.id, items.map((x) => ({ catalogo_id: x.catalogo_id || null, capitulo: x.capitulo || null, descripcion: x.descripcion.trim(), unidad: x.unidad, cantidad: n(x.cantidad), costo_mo: n(x.costo_mo), costo_material: n(x.costo_material) })));
    setOcupado(false);
    if (ok) { setCot(g); setSucio(false); onCambio(); return g; }
    return null;
  };
  const cambiarEstado = async (estado, extra = {}) => {
    if (sucio && editable) { const g = await guardarTodo(); if (!g) return; }
    setOcupado(true);
    const g = await guardar("oe_cotizaciones", { id: cot.id, estado, ...extra });
    setOcupado(false);
    if (g) { setCot(g); onCambio(); }
  };
  const pdf = async () => {
    let c = cot;
    if (editable && (sucio || !cot.id)) { c = await guardarTodo(); if (!c) return; }
    setOcupado(true);
    try { await descargarPDF(htmlCotizacion(c, cliente, tot), `${numeroCot(c)} ${c.titulo}.pdf`.replace(/[\\/:*?"<>|]/g, "-")); }
    catch (e) { alert("No se pudo generar el PDF: " + e.message); }
    setOcupado(false);
  };
  const actualizarPrecios = () => {
    const porId = Object.fromEntries(catalogo.map((c) => [c.id, c]));
    let cambios = 0;
    setItems((xs) => xs.map((x) => { const c = porId[x.catalogo_id]; if (!c || (n(c.costo_mo) === n(x.costo_mo) && n(c.costo_material) === n(x.costo_material))) return x; cambios++; return { ...x, costo_mo: n(c.costo_mo), costo_material: n(c.costo_material) }; }));
    setSucio(true);
    setTimeout(() => alert(cambios ? `Se actualizaron ${cambios} precios con el catálogo de hoy.` : "Los precios ya están al día con el catálogo."), 0);
  };
  const versionNueva = async () => {
    setOcupado(true); const nueva = await nuevaVersionCotizacion(cot, items); setOcupado(false);
    if (nueva) { onCambio(); setCot(nueva); loadItemsCotizacion(nueva.id).then(setItems); setSucio(false); }
  };
  // Crea la obra, copia los ítems y deja la OC en borrador. Solo cuando los
  // ítems quedaron copiados se marca la cotización con su obra; si algo falla
  // se borra la obra a medio crear y se puede reintentar sin duplicarla.
  const crearObra = async () => {
    if (ocupado) return;
    setOcupado(true);
    try {
      const existentes = await listar("oe_obras", { filtro: { cotizacion_id: cot.id } });
      if (!existentes) { alert("⚠️ No se pudo revisar si la obra ya existía. Intenta de nuevo."); return; }
      let obra = existentes[0] || null, nueva = false;
      if (!obra) {
        obra = await guardar("oe_obras", {
          cliente_id: cot.cliente_id, cotizacion_id: cot.id, nombre: cot.titulo, direccion: cot.lugar || null, estado: "por_iniciar",
          responsable_id: usuario.id, responsable_nombre: usuario.nombre, modalidad: cot.modalidad, forma_precio: cot.forma_precio,
          admin_pct: cot.forma_precio === "aiu" ? cot.admin_pct : 0, imprev_pct: cot.forma_precio === "aiu" ? cot.imprev_pct : 0, util_pct: cot.forma_precio === "aiu" ? cot.util_pct : 0,
          iva_pct: cot.iva_pct, anticipo_pct: cot.anticipo_pct,
        });
        if (!obra) return;
        nueva = true;
      }
      let its = await listar("oe_obra_items", { filtro: { obra_id: obra.id }, orden: "orden" });
      if (its && !its.length && items.length) {
        const ok = await reemplazarHijos("oe_obra_items", "obra_id", obra.id, itemsParaObra(cot, items));
        its = ok ? await listar("oe_obra_items", { filtro: { obra_id: obra.id }, orden: "orden" }) : null;
      }
      if (!its || (items.length && !its.length)) {
        if (nueva) await borrar("oe_obras", obra.id);
        alert("⚠️ No se pudieron copiar las actividades a la obra. No quedó nada a medias: intenta de nuevo.");
        return;
      }
      // Sin OC aprobada por el cliente no se trabaja: queda lista en borrador
      // con todo el presupuesto para que el ingeniero la revise y la envíe.
      const ocs = await listar("oe_ordenes_compra", { filtro: { obra_id: obra.id }, orden: null });
      if (ocs && !ocs.length) {
        const lineas = its.map((it) => ({ item_id: it.id, descripcion: it.descripcion, unidad: it.unidad, cantidad: +it.cantidad || 0, precio_unitario: +it.precio_unitario || 0 })).filter((x) => x.cantidad > 0);
        const t = totalesOC(obra, lineas);
        if (!(await guardar("oe_ordenes_compra", { obra_id: obra.id, numero: 1, descripcion: `Ejecución según cotización ${numeroCot(cot)}`, items: lineas, base: t.base, total: t.total }))) alert("La obra quedó creada, pero no se pudo armar la orden de compra en borrador. Créala en la pestaña Órdenes de compra.");
      }
      const g = await guardar("oe_cotizaciones", { id: cot.id, obra_id: obra.id });
      if (!g) { alert("La obra quedó creada, pero no se pudo enlazar con la cotización. Vuelve a darle \"Crear la obra\": no se duplica."); return; }
      setCot(g); onCambio(); onIrObra(obra.id);
    } finally { setOcupado(false); }
  };

  if (!items) return <div style={{ color: C.muted }}>Cargando...</div>;
  const inp = { ...INP, padding: "5px 7px", fontSize: 12.5 };
  const est = ESTADOS_COT[cot.estado];
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <button onClick={() => { if (!sucio || confirm("Hay cambios sin guardar. ¿Salir igual?")) onVolver(); }} style={{ ...BTN_SM, padding: "6px 12px" }}>← Cotizaciones</button>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {cot.id && <b style={{ color: C.blue }}>{numeroCot(cot)}</b>}<Pill texto={est.label} color={est.color} />
        </div>
      </div>
      {!editable && <div style={{ background: C.bgCard2, borderRadius: 10, padding: "8px 12px", fontSize: 12.5, color: C.muted, marginBottom: 12 }}>Esta cotización ya se envió: no se edita. Si el cliente pide cambios, crea una versión nueva.{cot.motivo_perdida ? ` Motivo de pérdida: ${cot.motivo_perdida}` : ""}</div>}

      <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, pointerEvents: editable ? "auto" : "none", opacity: editable ? 1 : 0.85 }}>
          <label style={{ display: "block" }}>
            <div style={{ color: C.muted, fontSize: 11.5, marginBottom: 3 }}>Cliente</div>
            <div style={{ display: "flex", gap: 4 }}>
              <select style={INP} value={cot.cliente_id || ""} onChange={(e) => set("cliente_id", e.target.value || null)}>
                <option value="">Escoge el cliente...</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
              {editable && <button title="Cliente nuevo" onClick={() => setModal({ t: "cliente", fila: { nombre: "" } })} style={{ ...BTN_SM, padding: "4px 10px" }}>+</button>}
            </div>
          </label>
          <Campo c={{ k: "titulo", label: "Título de la obra", req: true, placeholder: "Remodelación baño apto 502" }} valor={cot.titulo} onChange={(v) => set("titulo", v)} />
          <Campo c={{ k: "lugar", label: "Lugar / dirección" }} valor={cot.lugar} onChange={(v) => set("lugar", v)} />
          <Campo c={{ k: "tipo", label: "Tipo", tipo: "select", vacio: false, opciones: [["pre", "Pre-cotización (rápida)"], ["formal", "Cotización formal"]] }} valor={cot.tipo} onChange={(v) => set("tipo", v)} />
          <Campo c={{ k: "modalidad", label: "Modalidad", tipo: "select", vacio: false, opciones: [["todo_costo", "A todo costo"], ["mano_obra", "Solo mano de obra"]] }} valor={cot.modalidad} onChange={(v) => set("modalidad", v)} />
          <Campo c={{ k: "forma_precio", label: "Forma de precio", tipo: "select", vacio: false, opciones: [["aiu", "Con AIU (IVA sobre la utilidad)"], ["final", "Precio final (AIU incluido en cada precio)"]] }} valor={cot.forma_precio} onChange={(v) => set("forma_precio", v)} />
          <Campo c={{ k: "descripcion", label: "Alcance / descripción del trabajo", tipo: "textarea", ancho: 2 }} valor={cot.descripcion} onChange={(v) => set("descripcion", v)} />
        </div>
      </div>

      <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ color: C.blue, fontWeight: 800 }}>Actividades ({items.length})</div>
          {editable && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button onClick={() => setModal({ t: "proponer" })} style={btnSec(C.green)}>✨ Proponer desde descripción</button>
            <button onClick={() => setModal({ t: "catalogo" })} style={btnSec()}>+ Del catálogo</button>
            <button onClick={() => { setItems((xs) => [...xs, { id: crypto.randomUUID(), capitulo: xs[xs.length - 1]?.capitulo || "", descripcion: "", unidad: "m²", cantidad: "", costo_mo: "", costo_material: "" }]); setSucio(true); }} style={btnSec(C.muted)}>+ Ítem a mano</button>
            {items.some((x) => x.catalogo_id) && <button onClick={actualizarPrecios} style={btnSec(C.muted)}>🔄 Precios de hoy</button>}
          </div>}
        </div>
        {!items.length ? <div style={{ color: C.muted, fontSize: 13 }}>Agrega actividades del catálogo o deja que la app las proponga desde la descripción.</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 820 }}>
              <thead><tr style={{ color: C.muted, fontSize: 11.5 }}>
                <th style={{ textAlign: "left", width: 120 }}>Capítulo</th><th style={{ textAlign: "left" }}>Descripción</th><th style={{ width: 64 }}>Und</th><th style={{ width: 80 }}>Cantidad</th>
                <th style={{ width: 100 }}>Costo MO</th><th style={{ width: 100, opacity: cot.modalidad === "mano_obra" ? 0.4 : 1 }}>Costo mat.</th><th style={{ textAlign: "right", width: 100 }}>Vr. unitario</th><th style={{ textAlign: "right", width: 110 }}>Vr. total</th><th style={{ width: 28 }} />
              </tr></thead>
              <tbody>
                {items.map((x, i) => {
                  const pu = precioVenta(x, cot);
                  return (
                    <tr key={x.id || i} style={{ borderTop: `1px solid ${C.border}` }}>
                      {editable ? <>
                        <td><input style={inp} value={x.capitulo || ""} onChange={(e) => setItem(i, "capitulo", e.target.value)} /></td>
                        <td><input style={inp} value={x.descripcion} onChange={(e) => setItem(i, "descripcion", e.target.value)} /></td>
                        <td><select style={inp} value={x.unidad || ""} onChange={(e) => setItem(i, "unidad", e.target.value)}>{[...new Set([...UNIDADES_OE, x.unidad].filter(Boolean))].map((u) => <option key={u}>{u}</option>)}</select></td>
                        <td><input style={{ ...inp, borderColor: n(x.cantidad) ? C.border : C.warn }} type="number" min="0" step="any" value={x.cantidad} onChange={(e) => setItem(i, "cantidad", e.target.value)} /></td>
                        <td><input style={inp} type="number" min="0" value={x.costo_mo} onChange={(e) => setItem(i, "costo_mo", e.target.value)} /></td>
                        <td><input style={{ ...inp, opacity: cot.modalidad === "mano_obra" ? 0.4 : 1 }} type="number" min="0" value={x.costo_material} onChange={(e) => setItem(i, "costo_material", e.target.value)} /></td>
                      </> : <>
                        <td style={{ padding: "5px 4px", color: C.muted }}>{x.capitulo}</td><td style={{ padding: "5px 4px" }}>{x.descripcion}</td><td style={{ textAlign: "center" }}>{x.unidad}</td><td style={{ textAlign: "right" }}>{x.cantidad}</td>
                        <td style={{ textAlign: "right" }}>{$(x.costo_mo)}</td><td style={{ textAlign: "right", opacity: cot.modalidad === "mano_obra" ? 0.4 : 1 }}>{$(x.costo_material)}</td>
                      </>}
                      <td style={{ textAlign: "right" }}>{$(pu)}</td>
                      <td style={{ textAlign: "right", fontWeight: 700 }}>{$(n(x.cantidad) * pu)}</td>
                      <td>{editable && <button onClick={() => { setItems((xs) => xs.filter((_, j) => j !== i)); setSucio(true); }} style={{ ...BTN_SM, padding: "2px 6px", color: C.danger }}>✕</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 14, marginBottom: 14 }}>
        <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
          <div style={{ color: C.blue, fontWeight: 800, marginBottom: 8 }}>Condiciones</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 8, pointerEvents: editable ? "auto" : "none" }}>
            <Campo c={{ label: cot.forma_precio === "aiu" ? "Administración %" : "Administración % (en el precio)", tipo: "number" }} valor={cot.admin_pct} onChange={(v) => set("admin_pct", v)} />
            <Campo c={{ label: "Imprevistos %", tipo: "number" }} valor={cot.imprev_pct} onChange={(v) => set("imprev_pct", v)} />
            <Campo c={{ label: "Utilidad %", tipo: "number" }} valor={cot.util_pct} onChange={(v) => set("util_pct", v)} />
            <Campo c={{ label: cot.forma_precio === "aiu" ? "IVA % (sobre la U)" : "IVA % (sobre el total)", tipo: "number" }} valor={cot.iva_pct} onChange={(v) => set("iva_pct", v)} />
            <Campo c={{ label: "Anticipo %", tipo: "number" }} valor={cot.anticipo_pct} onChange={(v) => set("anticipo_pct", v)} />
            <Campo c={{ label: "Validez (días)", tipo: "number" }} valor={cot.validez_dias} onChange={(v) => set("validez_dias", v)} />
            <Campo c={{ label: "Plazo (días)", tipo: "number" }} valor={cot.plazo_dias} onChange={(v) => set("plazo_dias", v)} />
          </div>
          <div style={{ display: "grid", gap: 8, marginTop: 8, pointerEvents: editable ? "auto" : "none" }}>
            <Campo c={{ label: "Forma de pago", placeholder: "Anticipo y actas quincenales de avance" }} valor={cot.forma_pago} onChange={(v) => set("forma_pago", v)} />
            <Campo c={{ label: "Otras condiciones (una por línea)", tipo: "textarea" }} valor={cot.condiciones} onChange={(v) => set("condiciones", v)} />
          </div>
        </div>
        <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
          <div style={{ color: C.blue, fontWeight: 800, marginBottom: 8 }}>Totales</div>
          {[
            ["Costo directo", tot.directo, true],
            ...(cot.forma_precio === "aiu"
              ? [[`Administración (${cot.admin_pct}%)`, tot.admin], [`Imprevistos (${cot.imprev_pct}%)`, tot.imprev], [`Utilidad (${cot.util_pct}%)`, tot.util], [`IVA (${cot.iva_pct}% de la U)`, tot.iva]]
              : [["Subtotal (con AIU incluido)", tot.base], [`IVA (${cot.iva_pct}%)`, tot.iva]]),
          ].map(([l, v, interno]) => <div key={l} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "2px 0", color: interno ? C.muted : C.text }}><span>{l}</span><span>{$(v)}</span></div>)}
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 17, fontWeight: 800, color: C.blue, borderTop: `2px solid ${C.blue}`, marginTop: 6, paddingTop: 6 }}><span>Total</span><span>{$(tot.total)}</span></div>
          <div style={{ background: C.green + "12", borderRadius: 8, padding: "8px 10px", marginTop: 10, fontSize: 12.5 }}>
            🔒 Interno: margen para SYD <b>{$(tot.margen)}</b> ({tot.margenPct.toFixed(1)}% del valor sin IVA). Anticipo: {$(tot.total * n(cot.anticipo_pct) / 100)}.
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {editable && cot.id && <button onClick={async () => { if (confirm("¿Borrar esta cotización?") && await borrar("oe_cotizaciones", cot.id)) { onCambio(); onVolver(); } }} style={btnSec(C.danger)}>Borrar</button>}
        <button onClick={pdf} disabled={ocupado || !items.length} style={btnSec()}>📄 Descargar PDF</button>
        {editable && <button onClick={guardarTodo} disabled={ocupado} style={btnPrimario(!ocupado && sucio, C.blueMid)}>{ocupado ? "Guardando..." : sucio ? "Guardar" : "Guardado ✓"}</button>}
        {editable && cot.id && <button onClick={() => { if (!items.length || items.some((x) => !n(x.cantidad))) { alert("Hay ítems sin cantidad."); return; } if (confirm("Al marcarla como enviada ya no se puede editar (los cambios se hacen con una versión nueva). ¿Seguir?")) cambiarEstado("enviada"); }} disabled={ocupado} style={btnPrimario(!ocupado, C.warn)}>📨 Marcar como enviada</button>}
        {cot.estado === "enviada" && <>
          <button onClick={versionNueva} disabled={ocupado} style={btnSec()}>Nueva versión</button>
          <button onClick={() => { const m = prompt("¿Por qué se perdió? (precio, tiempo, el cliente desistió...)"); if (m !== null) cambiarEstado("perdida", { motivo_perdida: m || null }); }} disabled={ocupado} style={btnSec(C.danger)}>Se perdió</button>
          <button onClick={() => cambiarEstado("aprobada")} disabled={ocupado} style={btnPrimario(!ocupado, C.green)}>🎉 La ganamos</button>
        </>}
        {cot.estado === "aprobada" && !cot.obra_id && <button onClick={() => { if (confirm("Se crea la obra con estas actividades, cantidades y precios como presupuesto, y la orden de compra en borrador para que el cliente la apruebe. ¿Seguir?")) crearObra(); }} disabled={ocupado} style={btnPrimario(!ocupado, C.green)}>🏗️ Crear la obra</button>}
        {cot.obra_id && <button onClick={() => onIrObra(cot.obra_id)} style={btnPrimario(true, C.green)}>Ver la obra →</button>}
      </div>

      {modal?.t === "catalogo" && <SelectorCatalogo catalogo={catalogo} onAgregar={agregar} onClose={() => setModal(null)} />}
      {modal?.t === "proponer" && <ProponerModal catalogo={catalogo} descripcionInicial={cot.descripcion} onAgregar={agregar} onClose={() => setModal(null)} />}
      {modal?.t === "cliente" && (
        <Modal titulo="Cliente nuevo" onClose={() => setModal(null)}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
            {CAMPOS_CLIENTE.map((c) => <Campo key={c.k} c={c} valor={modal.fila[c.k]} onChange={(v) => setModal((m) => ({ ...m, fila: { ...m.fila, [c.k]: v } }))} />)}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
            <button onClick={() => setModal(null)} style={{ ...BTN_SM, padding: "9px 14px" }}>Cancelar</button>
            <button onClick={async () => { if (!modal.fila.nombre?.trim()) { alert("Falta el nombre."); return; } const g = await guardar("oe_clientes", modal.fila); if (g) { setClientes((cs) => [...cs, g].sort((a, b) => a.nombre.localeCompare(b.nombre))); set("cliente_id", g.id); setModal(null); } }} style={btnPrimario()}>Guardar cliente</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Cotizaciones({ usuario, abrirId, onIrObra }) {
  const [cots, setCots] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [abierta, setAbierta] = useState(null);
  const [filtro, setFiltro] = useState("activas");
  const [totales, setTotales] = useState({});
  const cargar = async () => {
    const [c, cl, cat] = await Promise.all([loadCotizaciones(), loadClientes(), loadCatalogo()]);
    setCots(c || []); setClientes(cl || []); setCatalogo(cat || []);
    // Totales de la lista: solo los ítems de estas cotizaciones, todos (sin el tope de 1.000 filas).
    const data = c?.length ? await listar("oe_cotizacion_items", { filtro: { cotizacion_id: c.map((k) => k.id) }, orden: null }) : [];
    if (data == null) console.error("No se cargaron los ítems de las cotizaciones: los totales de la lista pueden salir en $0.");
    const porCot = {}; (data || []).forEach((x) => { (porCot[x.cotizacion_id] = porCot[x.cotizacion_id] || []).push(x); });
    setTotales(Object.fromEntries((c || []).map((k) => [k.id, totalesCotizacion(k, porCot[k.id] || []).total])));
  };
  useEffect(() => { cargar(); }, []);
  useEffect(() => { if (abrirId && cots) { const c = cots.find((x) => x.id === abrirId); if (c) setAbierta(c); } }, [abrirId, cots]);
  if (!cots) return <div style={{ color: C.muted }}>Cargando cotizaciones...</div>;

  const nueva = (tipo) => setAbierta({ tipo, modalidad: "todo_costo", forma_precio: "aiu", titulo: "", descripcion: "", lugar: "", cliente_id: null, admin_pct: 10, imprev_pct: 5, util_pct: 10, iva_pct: 19, validez_dias: 30, plazo_dias: "", anticipo_pct: 30, forma_pago: "", condiciones: "", estado: "borrador", version: 1 });
  if (abierta) return <Editor key={abierta.id || "nueva"} cot={abierta} clientes={clientes} setClientes={setClientes} catalogo={catalogo} usuario={usuario} onVolver={() => setAbierta(null)} onCambio={cargar} onIrObra={onIrObra} />;

  const clientePor = Object.fromEntries(clientes.map((c) => [c.id, c.nombre]));
  const visibles = cots.filter((c) => filtro === "todas" ? true : filtro === "activas" ? ["borrador", "enviada"].includes(c.estado) : c.estado === filtro);
  const enviadas = cots.filter((c) => c.estado === "enviada");
  const decididas = cots.filter((c) => ["aprobada", "perdida"].includes(c.estado));
  const ganadas = cots.filter((c) => c.estado === "aprobada");
  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Kpi label="Enviadas esperando respuesta" valor={enviadas.length} sub={$(enviadas.reduce((s, c) => s + (totales[c.id] || 0), 0))} color={C.warn} />
        <Kpi label="Ganadas" valor={ganadas.length} sub={$(ganadas.reduce((s, c) => s + (totales[c.id] || 0), 0))} color={C.green} />
        <Kpi label="Tasa de cierre" valor={decididas.length ? `${Math.round(ganadas.length / decididas.length * 100)}%` : "—"} sub={`${decididas.length} decididas`} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <select style={{ ...INP, width: "auto" }} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="activas">En curso (borrador y enviadas)</option><option value="aprobada">Ganadas</option><option value="perdida">Perdidas</option><option value="todas">Todas</option>
        </select>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => nueva("pre")} style={btnSec()}>⚡ Pre-cotización rápida</button>
          <button onClick={() => nueva("formal")} style={btnPrimario()}>+ Cotización formal</button>
        </div>
      </div>
      {!visibles.length ? <div style={{ color: C.muted, fontSize: 13, padding: 12 }}>No hay cotizaciones aquí todavía.</div> : (
        <div style={{ display: "grid", gap: 8 }}>
          {visibles.map((c) => (
            <div key={c.id} onClick={() => setAbierta(c)} style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 14px", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 700, color: C.text }}><span style={{ color: C.muted, fontWeight: 600 }}>{numeroCot(c)}</span> · {c.titulo}</div>
                <div style={{ color: C.muted, fontSize: 12 }}>{clientePor[c.cliente_id] || "Sin cliente"} · {c.modalidad === "mano_obra" ? "Mano de obra" : "Todo costo"} · {c.forma_precio === "aiu" ? "AIU" : "Precio final"} · {c.creado_nombre} · {new Date(c.created_at).toLocaleDateString("es-CO", { timeZone: "America/Bogota" })}</div>
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <b style={{ color: C.blue }}>{$(totales[c.id] || 0)}</b>
                <Pill texto={ESTADOS_COT[c.estado].label} color={ESTADOS_COT[c.estado].color} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
