import { useState, useMemo, useEffect } from "react";
import { C, INP, BTN_SM, PROJECTS, ACTIVIDADES_CATALOGO, UNIDADES, EMPRESAS, EMPRESAS_CENTROS_COSTO } from "../lib/constants.js";
import { fmt, fechaCO } from "../lib/helpers.js";
import { crearCuentaCobro, actualizarCuentaCobro, subirSoporteCuentaCobro, marcarPagoRealizado, agregarComprobantesPago, legalizarPago, aprobarCuentaPorPagar, enviarFacturaLegalizacion, enviarRevisionContable, enviarAGerencia, firmarGerencia, loadAprobadoresGerencia, loadProveedores, loadAlertasLegalizacion, loadPartidasVigentes } from "../lib/api.js";
import { Card, SectionTitle, CurrencyInput, NumeroInput } from "./ui.jsx";

const TAMANO_MAXIMO_SOPORTE = 15 * 1024 * 1024; // 15MB

const fileToBase64 = (file) => new Promise((res, rej) => {
  const reader = new FileReader();
  reader.onload = () => res(reader.result.split(",")[1]);
  reader.onerror = rej;
  reader.readAsDataURL(file);
});

const puedeEditar = (cuenta, usuario) =>
  (cuenta.estado === "pendiente_contable" || cuenta.estado === "devuelto") &&
  (usuario.rol === "Directivo" || cuenta.autor_id === usuario.id);

// Solo Directivo: el pago lo marca SYD Gestión cuando Tesorería lo paga. Si el
// ingeniero lo marcaba antes, se perdía la fecha real (auditoría 25-nov).
const puedeMarcarPago = (cuenta, usuario) =>
  cuenta.estado === "aprobado_total" && usuario.rol === "Directivo";

// Comprobante de la transferencia (pedido de Miguel, 2026-12-04): al marcar
// "Pagado" se sube el comprobante a Drive para que el ingeniero lo vea y se lo
// muestre al contratista. También sirve para agregarlo después.
function ComprobantePagoModal({ cuenta, usuario, marcar, onClose, onListo }) {
  const [archivos, setArchivos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const guardar = async (sinComprobante = false) => {
    if (!sinComprobante && !archivos.length) { setError("Adjunta el comprobante (PDF o foto)."); return; }
    const pesado = sinComprobante ? null : archivos.find(f => f.size > TAMANO_MAXIMO_SOPORTE);
    if (pesado) { setError(`⚠️ "${pesado.name}" pesa más de 15MB. Comprímelo antes de subirlo.`); return; }
    setEnviando(true); setError(null);
    const subidos = [];
    for (const f of sinComprobante ? [] : archivos) {
      const base64 = await fileToBase64(f);
      const url = await subirSoporteCuentaCobro({ project: cuenta.project, fileName: `PAGO - ${cuenta.proveedor || ""} - ${f.name}`, base64 });
      if (!url) { setError(`⚠️ No se pudo subir "${f.name}" a Drive. Intenta de nuevo.`); setEnviando(false); return; }
      subidos.push({ nombre: f.name, url, subido_por: usuario.nombre, fecha: new Date().toISOString() });
    }
    const ok = marcar ? await marcarPagoRealizado(cuenta.id, true, usuario.nombre, subidos) : await agregarComprobantesPago(cuenta.id, subidos, usuario.nombre);
    setEnviando(false);
    if (!ok) { setError("⚠️ No se pudo guardar. Intenta de nuevo."); return; }
    onListo(subidos.length > 0);
  };
  return (
    <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 12 }}>
      <div style={{ background: C.bgCard, borderRadius: 16, padding: 22, maxWidth: 480, width: "100%" }}>
        <h3 style={{ color: C.blue, margin: "0 0 6px" }}>🧾 {marcar ? "Marcar como pagada" : "Comprobante de pago"}</h3>
        <div style={{ color: C.muted, fontSize: 13, marginBottom: 12 }}>{cuenta.proveedor} · {cuenta.concepto} · {fmt(cuenta.valor_final_pagar ?? cuenta.valor)}<br />Sube el comprobante de la transferencia. Lo verán los ingenieros y directivos del proyecto en la pestaña Pagos.</div>
        {(cuenta.comprobantes_pago || []).map((c, i) => <div key={i} style={{ fontSize: 12.5 }}><a href={c.url} target="_blank" rel="noreferrer">🧾 {c.nombre}</a></div>)}
        <input type="file" multiple accept="application/pdf,image/*" onChange={(e) => setArchivos([...e.target.files])} style={{ marginTop: 8, fontSize: 13 }} />
        {error && <div style={{ color: C.danger, fontSize: 12.5, marginTop: 8 }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16, flexWrap: "wrap" }}>
          <button onClick={onClose} disabled={enviando} style={{ ...BTN_SM, padding: "8px 14px" }}>Cancelar</button>
          {marcar && <button onClick={() => { if (confirm("¿Marcar como pagada sin comprobante? Lo puedes subir después con el botón 🧾.")) guardar(true); }} disabled={enviando} style={{ ...BTN_SM, padding: "8px 14px", color: C.warn, borderColor: C.warn }}>Sin comprobante por ahora</button>}
          <button onClick={() => guardar(false)} disabled={enviando} style={{ background: C.green, color: "#fff", border: "none", borderRadius: 12, padding: "8px 16px", fontWeight: 700, cursor: enviando ? "default" : "pointer" }}>{enviando ? "Subiendo..." : marcar ? "Guardar y marcar pagada" : "Guardar comprobante"}</button>
        </div>
      </div>
    </div>
  );
}

// Compatibilidad: cuentas viejas solo tienen link_soporte (string único).
const soportesDe = (cuenta) =>
  cuenta.soportes?.length ? cuenta.soportes : (cuenta.link_soporte ? [{ nombre: "Soporte", url: cuenta.link_soporte }] : []);

// Compatibilidad: cuentas legalizadas antes de permitir varios archivos solo
// tienen factura_legalizacion_url.
const facturasLegalizacionDe = (cuenta) =>
  cuenta.factura_legalizacion_urls?.length ? cuenta.factura_legalizacion_urls
    : (cuenta.factura_legalizacion_url ? [{ nombre: "Factura", url: cuenta.factura_legalizacion_url }] : []);

// Fecha del último "Marcado como pagado" en el historial (no hay columna aparte).
const fechaPagoDe = (cuenta) =>
  [...(cuenta.historial || [])].reverse().find(h => h.accion === "Marcado como pagado")?.fecha || null;

// Timestamps (created_at, aprobado_at, historial) en hora de Colombia.
const fechaCorta = (iso) => iso ? fechaCO(iso) : "—";
// fecha_limite es tipo date ("2026-10-20"): sin hora, new Date() la toma en UTC
// y en Colombia se mostraría un día antes.
const fechaDia = (d) => d ? new Date(`${d}T00:00:00`).toLocaleDateString("es-CO") : "—";

// Tipo de soporte que el ingeniero sube al radicar (pedido de Miguel, 15-dic).
// Viaja a SYD Gestión con la legalización: allá Contabilidad decide si el
// soporte de la solicitud basta para legalizar o si hace falta la factura.
const TIPOS_SOPORTE = [
  { valor: "CUENTA DE COBRO", label: "Cuenta de cobro (persona natural)" },
  { valor: "FACTURA", label: "Factura electrónica ya emitida" },
  { valor: "COTIZACION", label: "Cotización (la factura llega después)" },
  { valor: "ORDEN DE COMPRA", label: "Orden de compra (la factura llega después)" },
  { valor: "ANTICIPO", label: "Anticipo (el soporte llega después)" },
  { valor: "REEMBOLSO CAJA MENOR", label: "Reembolso de caja menor (con los recibos)" },
];

// Legalizaciones pendientes del usuario según los avisos de Recaudo y Cartera
// (tabla legalizaciones_alertas_externas, una fila por cuenta y evento).
// "bloqueada" pesa más que "por_vencer"; deja de contar en cuanto la cuenta
// tiene factura de legalización (esa misma subida avisa a la otra app).
const legalizacionesPendientesDe = (alertas, cuentas, usuario) => {
  const porCuenta = new Map();
  for (const a of alertas) {
    const ref = String(a.referencia_externa ?? "");
    if (!ref) continue;
    const previa = porCuenta.get(ref);
    // "resuelta" (la legalización se cerró en SYD Gestión) gana sobre todo.
    if (!previa || a.evento === "resuelta" || (a.evento === "bloqueada" && previa.evento === "por_vencer")) porCuenta.set(ref, a);
  }
  const res = [];
  for (const c of cuentas) {
    const a = porCuenta.get(String(c.id));
    // Solo cuentas aprobadas: una rechazada o devuelta no tiene nada que
    // legalizar y dejaba al ingeniero bloqueado para siempre (auditoría 25-nov).
    if (!a || a.evento === "resuelta" || c.estado !== "aprobado_total" || c.autor_id !== usuario.id || c.factura_legalizacion_url) continue;
    res.push({ cuenta: c, evento: a.evento, fechaLimite: a.fecha_limite });
  }
  return res;
};

// ── FORMULARIO DE REGISTRO / EDICIÓN ───────────────────────────────────────────
// Empresa -> Centro de Costo -> Categoría -> Subcategoría (todos en cascada;
// categoría/subcategoría quedan vacías si el centro de costo no tiene definidas).
// Empresa, centro de costo, categoría y subcategoría arrancan vacíos: con uno ya
// marcado, el que no lo cambiaba cargaba el pago donde no era sin darse cuenta.
const centrosDe = (empresa) => Object.keys(EMPRESAS_CENTROS_COSTO[empresa] || {});
const categoriasDe = (empresa, cc) => Object.keys((EMPRESAS_CENTROS_COSTO[empresa] || {})[cc] || {});
const subcategoriasDe = (empresa, cc, cat) => ((EMPRESAS_CENTROS_COSTO[empresa] || {})[cc] || {})[cat] || [];

function CuentaForm({ usuario, editando, onGuardada, onCancelarEdicion, bloqueadas = [] }) {
  const bloqueado = !editando && bloqueadas.length > 0;
  const proyectosDisponibles = usuario.proyectoAsignado || PROJECTS;
  const [project, setProject] = useState(editando?.project || usuario.proyectoAsignado?.[0] || PROJECTS[0]);
  // Actividad del presupuesto vigente a la que se carga la cuenta (obligatoria si el proyecto tiene presupuesto vigente).
  const [partidaLinaje, setPartidaLinaje] = useState(editando?.partida_linaje || "");
  const [opcionesPartida, setOpcionesPartida] = useState([]);
  const [errorPartidas, setErrorPartidas] = useState(false);
  // Mientras carga el presupuesto del proyecto no se puede enviar (antes se
  // podía mandar con las actividades del proyecto anterior).
  const [cargandoPartidas, setCargandoPartidas] = useState(true);
  useEffect(() => {
    let vivo = true;
    setCargandoPartidas(true); setOpcionesPartida([]);
    loadPartidasVigentes(project).then(ops => {
      if (!vivo) return;
      setCargandoPartidas(false);
      setErrorPartidas(ops === null);
      const lista = ops || [];
      setOpcionesPartida(lista); setPartidaLinaje(l => lista.some(o => o.linaje === l) ? l : "");
    });
    return () => { vivo = false; };
  }, [project]);
  const empresaInicial = editando?.empresa || "";
  const centroCostoInicial = editando?.centro_costo || "";
  const categoriaInicial = editando?.categoria || "";
  const subcategoriaInicial = editando?.subcategoria || "";
  const [empresa, setEmpresa] = useState(empresaInicial);
  const [centroCosto, setCentroCosto] = useState(centroCostoInicial);
  const [categoria, setCategoria] = useState(categoriaInicial);
  const [subcategoria, setSubcategoria] = useState(subcategoriaInicial);
  const [proveedor, setProveedor] = useState(editando?.proveedor || "");
  const [proveedores, setProveedores] = useState([]);
  useEffect(() => { loadProveedores().then(setProveedores); }, []);
  const conceptoInicial = editando && !ACTIVIDADES_CATALOGO.includes(editando.concepto) ? "Otro" : (editando?.concepto || ACTIVIDADES_CATALOGO[0]);
  const [concepto, setConcepto] = useState(conceptoInicial);
  const [conceptoOtro, setConceptoOtro] = useState(conceptoInicial === "Otro" ? editando.concepto : "");
  const [cantidad, setCantidad] = useState(editando?.cantidad ?? "");
  const unidadInicial = editando?.unidad && !UNIDADES.includes(editando.unidad) ? "Otro" : (editando?.unidad || UNIDADES[0]);
  const [unidad, setUnidad] = useState(unidadInicial);
  const [unidadOtro, setUnidadOtro] = useState(unidadInicial === "Otro" ? editando.unidad : "");
  const [valor, setValor] = useState(editando?.valor ?? "");
  const [observaciones, setObservaciones] = useState(editando?.observaciones || "");
  const [tipoSoporte, setTipoSoporte] = useState(editando?.tipo_soporte || "");
  const [soportesExistentes, setSoportesExistentes] = useState(soportesDe(editando || {}));
  const [archivosNuevos, setArchivosNuevos] = useState([]);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);

  const onFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    setError("");
    const validos = [];
    for (const f of files) {
      if (f.size > TAMANO_MAXIMO_SOPORTE) {
        setError(`⚠️ "${f.name}" pesa más de 15MB. Comprime el archivo antes de subirlo.`);
        continue;
      }
      validos.push(f);
    }
    setArchivosNuevos(prev => [...prev, ...validos]);
    e.target.value = "";
  };
  const quitarArchivoNuevo = (i) => setArchivosNuevos(prev => prev.filter((_, idx) => idx !== i));
  const quitarSoporteExistente = (i) => setSoportesExistentes(prev => prev.filter((_, idx) => idx !== i));

  const onChangeEmpresa = (e) => {
    const nuevaEmpresa = e.target.value;
    const centros = centrosDe(nuevaEmpresa);
    setEmpresa(nuevaEmpresa);
    setCentroCosto(centros.length === 1 ? centros[0] : "");
    setCategoria("");
    setSubcategoria("");
  };

  const onChangeCentroCosto = (e) => {
    setCentroCosto(e.target.value);
    setCategoria("");
    setSubcategoria("");
  };

  const onChangeCategoria = (e) => {
    setCategoria(e.target.value);
    setSubcategoria("");
  };

  const reset = () => {
    setEmpresa(""); setCentroCosto("");
    setCategoria(""); setSubcategoria("");
    setProveedor(""); setConcepto(ACTIVIDADES_CATALOGO[0]); setConceptoOtro("");
    setCantidad(""); setUnidad(UNIDADES[0]); setUnidadOtro("");
    setValor(""); setObservaciones(""); setTipoSoporte(""); setArchivosNuevos([]); setSoportesExistentes([]);
  };

  const submit = async () => {
    setError("");
    if (bloqueado) { setError("⚠️ Tienes legalizaciones vencidas. Sube la factura de legalización pendiente antes de radicar una nueva cuenta de cobro."); return; }
    const conceptoFinal = concepto === "Otro" ? conceptoOtro.trim() : concepto;
    const unidadFinal = unidad === "Otro" ? unidadOtro.trim() : unidad;
    if (!empresa) { setError("⚠️ Elige la empresa que va a realizar el pago."); return; }
    if (!centroCosto) { setError("⚠️ Elige el centro de costo."); return; }
    if (categoriasDe(empresa, centroCosto).length > 0 && !categoria) { setError("⚠️ Elige la categoría."); return; }
    if (subcategoriasDe(empresa, centroCosto, categoria).length > 0 && !subcategoria) { setError("⚠️ Elige la subcategoría."); return; }
    if (!proveedor.trim()) { setError("⚠️ Escribe el proveedor/contratista."); return; }
    if (!conceptoFinal) { setError("⚠️ Escribe el concepto/actividad."); return; }
    if (!valor || +valor <= 0) { setError("⚠️ Ingresa un valor a pagar mayor a cero."); return; }
    if (!tipoSoporte) { setError("⚠️ Escoge qué tipo de soporte estás subiendo."); return; }
    if (cargandoPartidas) { setError("⏳ Espera a que cargue el presupuesto del proyecto y vuelve a intentar."); return; }
    if (errorPartidas) { setError("⚠️ No se pudo cargar el presupuesto del proyecto. Revisa tu conexión y vuelve a intentar antes de enviar."); return; }
    if (opcionesPartida.length && !partidaLinaje) { setError("⚠️ Escoge la actividad del presupuesto a la que se carga esta cuenta."); return; }

    setEnviando(true);
    const nuevosSubidos = [];
    for (const f of archivosNuevos) {
      const base64 = await fileToBase64(f);
      const url = await subirSoporteCuentaCobro({ project, fileName: f.name, base64 });
      if (!url) {
        setError(`⚠️ No se pudo subir "${f.name}" a Drive. Intenta de nuevo.`);
        setEnviando(false);
        return;
      }
      nuevosSubidos.push({ nombre: f.name, url });
    }
    const soportes = [...soportesExistentes, ...nuevosSubidos];

    let ok, cuentaId;
    if (editando) {
      ok = await actualizarCuentaCobro(editando.id, {
        project, empresa, centroCosto, categoria, subcategoria, proveedor: proveedor.trim(), concepto: conceptoFinal,
        cantidad, unidad: unidadFinal, valor, observaciones: observaciones.trim(), soportes, partidaLinaje, tipoSoporte,
      }, usuario.nombre, editando.estado === "devuelto");
      cuentaId = editando.id;
    } else {
      cuentaId = await crearCuentaCobro({
        project, empresa, centroCosto, categoria, subcategoria, proveedor: proveedor.trim(), concepto: conceptoFinal,
        cantidad, unidad: unidadFinal, valor, observaciones: observaciones.trim(),
        soportes, autor: usuario.nombre, autorId: usuario.id, partidaLinaje, tipoSoporte,
      });
      ok = !!cuentaId;
    }
    setEnviando(false);
    if (!ok) { setError("⚠️ No se pudo guardar la cuenta de cobro. Intenta de nuevo."); return; }
    // La cuenta queda "pendiente_contable" en cualquiera de los dos casos
    // (nueva, o editada/reenviada) — se avisa a la app de contabilidad sin
    // bloquear la interfaz; si falla, queda marcada para reintentar.
    enviarRevisionContable(cuentaId);
    if (editando) {
      onGuardada();
    } else {
      reset();
      setEnviado(true);
      setTimeout(() => setEnviado(false), 4000);
      onGuardada();
    }
  };

  return (
    <Card style={{ marginBottom: 20, border: editando ? `1px solid ${C.blueMid}` : undefined }}>
      <SectionTitle>{editando ? "Editar Cuenta de Cobro" : "Nueva Cuenta de Cobro"}</SectionTitle>
      {bloqueado && (
        <div style={{ background: C.danger + "12", border: `1px solid ${C.danger}`, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 }}>
          🔒 No puedes radicar nuevas cuentas de cobro mientras tengas legalizaciones vencidas. Sube la factura de legalización (botón 📄 Factura en la tabla) de:
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {bloqueadas.map(({ cuenta, fechaLimite }) => (
              <li key={cuenta.id}><b>{cuenta.project}</b> — {cuenta.proveedor} ({fmt(cuenta.valor)}){fechaLimite ? `, venció el ${fechaDia(fechaLimite)}` : ""}</li>
            ))}
          </ul>
        </div>
      )}
      {editando?.estado === "devuelto" && (
        <div style={{ background: C.danger + "12", border: `1px solid ${C.danger}`, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 }}>
          🔄 Esta cuenta fue devuelta{editando.condicion ? <>: <b>{editando.condicion}</b></> : "."} Corrige lo necesario y guarda para reenviarla.
        </div>
      )}
      {/* Con legalizaciones vencidas el formulario entero queda inactivo, no solo el botón. */}
      <fieldset disabled={bloqueado} style={{ border: "none", margin: 0, padding: 0, minWidth: 0, opacity: bloqueado ? 0.5 : 1 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Proyecto</label>
          <select style={INP} value={project} onChange={e => { setProject(e.target.value); setPartidaLinaje(""); }}>
            {proyectosDisponibles.map(p => <option key={p}>{p}</option>)}
          </select>
        </div>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Proveedor / Contratista</label>
          <input style={INP} list="proveedores-list" value={proveedor} onChange={e => setProveedor(e.target.value)} placeholder="Busca o escribe uno nuevo" />
          <datalist id="proveedores-list">
            {proveedores.map(p => <option key={p.nombre} value={p.nombre} />)}
          </datalist>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={{ color: C.muted, fontSize: 12 }}>Actividad del presupuesto {opcionesPartida.length ? "(obligatoria)" : ""}</label>
        {opcionesPartida.length ? (
          <select style={INP} value={partidaLinaje} onChange={e => setPartidaLinaje(e.target.value)}>
            <option value="">Escoge a qué actividad se carga…</option>
            {[...new Set(opcionesPartida.map(o => o.presupuesto))].map(pr => (
              <optgroup key={pr} label={pr}>{opcionesPartida.filter(o => o.presupuesto === pr).map(o => <option key={o.linaje} value={o.linaje}>{o.label}</option>)}</optgroup>
            ))}
          </select>
        ) : <div style={{ color: C.muted, fontSize: 12, padding: "6px 0" }}>{cargandoPartidas ? "Cargando el presupuesto del proyecto…" : `${project} todavía no tiene presupuesto aprobado: la cuenta queda sin actividad.`}</div>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Empresa que realiza el pago</label>
          <select style={INP} value={empresa} onChange={onChangeEmpresa}>
            <option value="">Escoge la empresa</option>
            {EMPRESAS.map(e => <option key={e}>{e}</option>)}
          </select>
        </div>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Centro de costo</label>
          <select style={INP} value={centroCosto} onChange={onChangeCentroCosto}>
            <option value="">{empresa ? "Escoge el centro de costo" : "Primero escoge la empresa"}</option>
            {centrosDe(empresa).map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
      </div>
      {categoriasDe(empresa, centroCosto).length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
          <div>
            <label style={{ color: C.muted, fontSize: 12 }}>Categoría</label>
            <select style={INP} value={categoria} onChange={onChangeCategoria}>
              <option value="">Escoge la categoría</option>
              {categoriasDe(empresa, centroCosto).map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          {subcategoriasDe(empresa, centroCosto, categoria).length > 0 && (
            <div>
              <label style={{ color: C.muted, fontSize: 12 }}>Subcategoría</label>
              <select style={INP} value={subcategoria} onChange={e => setSubcategoria(e.target.value)}>
                <option value="">Escoge la subcategoría</option>
                {subcategoriasDe(empresa, centroCosto, categoria).map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          )}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Concepto / Actividad</label>
          <select style={INP} value={concepto} onChange={e => setConcepto(e.target.value)}>
            {ACTIVIDADES_CATALOGO.map(a => <option key={a}>{a}</option>)}
          </select>
          {concepto === "Otro" && <input style={{ ...INP, marginTop: 6 }} value={conceptoOtro} onChange={e => setConceptoOtro(e.target.value)} placeholder="Especifica el concepto" />}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <label style={{ color: C.muted, fontSize: 12 }}>Cantidad</label>
            <NumeroInput style={INP} value={cantidad} onChange={setCantidad} />
          </div>
          <div>
            <label style={{ color: C.muted, fontSize: 12 }}>Unidad</label>
            <select style={INP} value={unidad} onChange={e => setUnidad(e.target.value)}>
              {UNIDADES.map(u => <option key={u}>{u}</option>)}
            </select>
            {unidad === "Otro" && <input style={{ ...INP, marginTop: 6 }} value={unidadOtro} onChange={e => setUnidadOtro(e.target.value)} placeholder="Especifica" />}
          </div>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={{ color: C.muted, fontSize: 12 }}>Tipo de soporte que subes</label>
        <select style={INP} value={tipoSoporte} onChange={e => setTipoSoporte(e.target.value)}>
          <option value="">Escoge el tipo de soporte…</option>
          {TIPOS_SOPORTE.map(t => <option key={t.valor} value={t.valor}>{t.label}</option>)}
        </select>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>Valor total a pagar</label>
          <CurrencyInput style={INP} value={valor} onChange={setValor} />
        </div>
        <div>
          <label style={{ color: C.muted, fontSize: 12 }}>📎 Soporte / factura (PDF o imagen, puedes subir varios)</label>
          <input type="file" accept="application/pdf,image/*" multiple style={{ ...INP, padding: 6 }} onChange={onFileChange} />
          {(soportesExistentes.length > 0 || archivosNuevos.length > 0) && (
            <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
              {soportesExistentes.map((s, i) => (
                <div key={`ex-${i}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12, background: C.bgCard2, borderRadius: 6, padding: "4px 8px" }}>
                  <a href={s.url} target="_blank" rel="noreferrer" style={{ color: C.blue, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📎 {s.nombre || "Soporte"}</a>
                  <button type="button" onClick={() => quitarSoporteExistente(i)} style={{ border: "none", background: "none", color: C.danger, cursor: "pointer", fontSize: 12, flexShrink: 0 }}>Quitar</button>
                </div>
              ))}
              {archivosNuevos.map((f, i) => (
                <div key={`new-${i}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12, background: C.bgCard2, borderRadius: 6, padding: "4px 8px" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📄 {f.name} <i style={{ color: C.muted }}>(nuevo)</i></span>
                  <button type="button" onClick={() => quitarArchivoNuevo(i)} style={{ border: "none", background: "none", color: C.danger, cursor: "pointer", fontSize: 12, flexShrink: 0 }}>Quitar</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <label style={{ color: C.muted, fontSize: 12 }}>Observaciones (opcional)</label>
        <textarea style={{ ...INP, minHeight: 60 }} value={observaciones} onChange={e => setObservaciones(e.target.value)} />
      </div>
      </fieldset>
      {error && <div style={{ color: C.danger, fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {enviado && <div style={{ background: C.green + "18", border: `1px solid ${C.green}`, borderRadius: 8, padding: 10, marginBottom: 12, color: C.green, fontWeight: 600, textAlign: "center" }}>✅ Cuenta de cobro registrada — queda pendiente de aprobación</div>}
      <div style={{ display: "flex", gap: 10 }}>
        {editando && <button onClick={onCancelarEdicion} style={{ ...BTN_SM, flex: 1, padding: 13 }}>Cancelar</button>}
        <button onClick={submit} disabled={enviando || bloqueado} style={{ flex: editando ? 2 : 1, background: (enviando || bloqueado) ? C.border : C.blue, color: "#fff", fontWeight: 700, border: "none", borderRadius: 12, padding: 13, fontSize: 15, cursor: enviando ? "default" : "pointer", boxShadow: enviando ? "none" : "0 1px 2px rgba(0,0,0,0.18)" }}>
          {enviando ? "Guardando..." : editando ? (editando.estado === "devuelto" ? "Guardar y reenviar" : "Guardar cambios") : "Registrar cuenta de cobro"}
        </button>
      </div>
    </Card>
  );
}

// ── FIRMAS DE GERENCIA EN SYD TÉCNICA ─────────────────────────────────────────
// cadena: [{profile_id, nombre}] en orden para el proyecto (o la de '*').
const cadenaDe = (aprobadores, project) => {
  const propia = aprobadores.filter(a => a.project === project);
  return (propia.length ? propia : aprobadores.filter(a => a.project === "*")).sort((a, b) => a.orden - b.orden);
};
const firmasDe = (cuenta) => Array.isArray(cuenta.aprobaciones_gerencia) ? cuenta.aprobaciones_gerencia : [];
const enGestion = (cuenta) => cuenta.estado === "aprobado_contable" && cuenta.aprobacion_cxp_estado === "enviado";
// A quién le toca firmar (null si no está esperando firma aquí).
const turnoDe = (cuenta, cadena) =>
  cuenta.estado === "aprobado_contable" && !enGestion(cuenta) ? (cadena[firmasDe(cuenta).length] || null) : null;

// Recorrido completo del pago: quién aprobó, en quién va y quién falta.
// Contabilidad y Cuentas por pagar viven en SYD Gestión, que avisa cada paso en
// avance_gestion; en las cuentas sin ese dato esos tramos salen como un solo paso.
const nombreCorto = (nombre) => nombre.includes("Cuentas") || nombre.includes("Firmas") ? nombre : nombre.trim().split(/\s+/)[0];

function recorridoDe(cuenta, cadena) {
  const historial = cuenta.historial || [];
  if (cuenta.estado === "devuelto" || cuenta.estado === "rechazado") {
    const devuelto = cuenta.estado === "devuelto";
    const evento = [...historial].reverse().find(h => /devuelt|rechazad/i.test(h.accion || ""));
    const por = evento?.por || cuenta.revisado_por || "Gerencia";
    return {
      frase: `${devuelto ? "Devuelto" : "Rechazado"} por ${por}`,
      color: devuelto ? C.danger : C.muted,
      nota: cuenta.condicion || cuenta.motivo_rechazo || evento?.detalle || "",
      pasos: [{ nombre: por, estado: "devuelto", fecha: evento?.fecha }],
      va: "", dias: null,
    };
  }
  const avance = cuenta.avance_gestion || {};
  const firmas = firmasDe(cuenta);
  const pagada = !!cuenta.pago_realizado;
  const aprobada = cuenta.estado === "aprobado_total" || pagada;
  const enContabilidad = !aprobada && cuenta.estado === "pendiente_contable";
  const enviada = enGestion(cuenta);
  const enFirmas = !aprobada && cuenta.estado === "aprobado_contable" && !enviada;
  // Con todas las firmas pero sin llegar a SYD Gestión (falló el envío): el siguiente paso es Cuentas por pagar.
  const enCxp = !aprobada && (enviada || (enFirmas && cadena.length > 0 && firmas.length >= cadena.length));
  const aprobContable = [...historial].reverse().find(h => (h.accion || "").startsWith("Aprobado por Contabilidad"));
  const pasos = [];

  const contabilidad = avance.contabilidad;
  if (contabilidad && nombreCorto(contabilidad.auxiliar_nombre || "") === nombreCorto(contabilidad.jefe_nombre || "Neida")) {
    // Proyecto sin auxiliar: la jefa de Contabilidad revisa directo, es un solo paso.
    pasos.push({ nombre: contabilidad.jefe_nombre || "Neida", estado: enContabilidad ? "turno" : "ok", fecha: !enContabilidad ? (contabilidad.jefe_fecha || aprobContable?.fecha) : null });
  } else if (contabilidad && !enContabilidad && !contabilidad.auxiliar_fecha && contabilidad.jefe_nombre) {
    // Revisión de antes del paso auxiliar -> jefa, o aprobada directo por la jefa: decidió una sola persona.
    pasos.push({ nombre: contabilidad.jefe_nombre, estado: "ok", fecha: contabilidad.jefe_fecha || aprobContable?.fecha });
  } else if (contabilidad) {
    const auxiliarOk = !enContabilidad || contabilidad.estado === "pendiente_jefe";
    pasos.push({ nombre: contabilidad.auxiliar_nombre || "Auxiliar contable", estado: auxiliarOk ? "ok" : "turno", fecha: auxiliarOk ? contabilidad.auxiliar_fecha : null });
    pasos.push({ nombre: contabilidad.jefe_nombre || "Neida", estado: !enContabilidad ? "ok" : auxiliarOk ? "turno" : "falta", fecha: !enContabilidad ? (contabilidad.jefe_fecha || aprobContable?.fecha) : null });
  } else {
    pasos.push({ nombre: "Contabilidad", estado: enContabilidad ? "turno" : "ok", fecha: aprobContable?.fecha, detalle: aprobContable?.por ? `Contabilidad: ${aprobContable.por}` : null });
  }

  if (enCxp || aprobada) {
    // En SYD Gestión vuelven a aprobar las mismas personas: las firmas de aquí van en un solo paso.
    const nombres = firmas.map(f => `${f.nombre} (${fechaCorta(f.fecha)})`).join(", ");
    pasos.push({ nombre: "Firmas SYD Técnica", estado: "ok", fecha: firmas[firmas.length - 1]?.fecha, detalle: nombres ? `Firmas SYD Técnica: ${nombres}` : null });
  } else if (cadena.length) {
    cadena.forEach((a, i) => pasos.push({
      nombre: a.nombre || "Gerencia",
      estado: !enFirmas ? "falta" : i < firmas.length ? "ok" : i === firmas.length ? "turno" : "falta",
      fecha: firmas[i]?.fecha,
    }));
  } else {
    pasos.push({ nombre: "Gerencia", estado: enFirmas ? "turno" : "falta" });
  }

  const comite = Array.isArray(avance.cuentas_por_pagar) ? [...avance.cuentas_por_pagar].sort((a, b) => a.orden - b.orden) : [];
  // Pagos viejos aprobados con otra regla: su comité quedó sin fechas y no dice quién aprobó de verdad.
  if (comite.length && (enviada || (aprobada && comite.every(a => a.aprobado_at)))) {
    let turnoAsignado = false;
    comite.forEach(a => {
      const ok = !!a.aprobado_at;
      const turno = !ok && !turnoAsignado;
      if (turno) turnoAsignado = true;
      pasos.push({ nombre: a.nombre || "Cuentas por pagar", estado: ok ? "ok" : turno ? "turno" : "falta", fecha: a.aprobado_at });
    });
  } else {
    pasos.push({ nombre: "Cuentas por pagar", estado: aprobada ? "ok" : enCxp ? "turno" : "falta" });
  }
  pasos.push({ nombre: "Tesorería", estado: pagada ? "ok" : aprobada ? "turno" : "falta", fecha: fechaPagoDe(cuenta) });

  if (pagada) return { frase: "Pagado", color: C.green, nota: "", pasos, va: "", dias: null };
  const indice = pasos.findIndex(p => p.estado === "turno");
  if (indice < 0) return { frase: "Por confirmar el paso actual", color: C.muted, nota: "", pasos, va: "", dias: null };
  const turno = pasos[indice];
  const fechas = [cuenta.created_at, ...historial.map(h => h.fecha), ...pasos.map(p => p.fecha)]
    .filter(Boolean).map(f => new Date(f).getTime()).filter(Number.isFinite);
  const textoGestion = enviada && turno.nombre !== "Cuentas por pagar" ? " · SYD Gestión" : "";
  return {
    frase: `Va en ${turno.nombre}${textoGestion} · Paso ${indice + 1} de ${pasos.length}`,
    color: C.warn,
    nota: cuenta.aprobacion_cxp_estado === "error" ? "No se pudo enviar a SYD Gestión" : "",
    pasos, va: turno.nombre,
    dias: fechas.length ? Math.max(0, Math.floor((Date.now() - Math.max(...fechas)) / 86400000)) : null,
  };
}

const ESTILO_PASO = {
  ok: { background: C.green + "18", color: C.green },
  turno: { background: C.warn + "22", color: C.warn, fontWeight: 700, border: `1px solid ${C.warn}` },
  falta: { background: C.bgCard2, color: C.muted },
  devuelto: { background: C.danger + "18", color: C.danger, fontWeight: 700 },
};
const MARCA_PASO = { ok: "✓ ", turno: "⏳ ", falta: "", devuelto: "↩ " };

function RecorridoPago({ recorrido, abierto, onToggle }) {
  const { frase, color, nota, pasos, dias } = recorrido;
  const aprobaron = pasos.filter(p => p.estado === "ok");
  const faltan = pasos.filter(p => p.estado === "turno" || p.estado === "falta");
  return (
    <div onClick={onToggle} title="Ver quién aprobó y quién falta" style={{ cursor: "pointer", minWidth: 260, maxWidth: 400 }}>
      <div style={{ fontWeight: 700, fontSize: 12, color }}>{frase}</div>
      {dias !== null && <div style={{ color: C.muted, fontSize: 11 }}>{dias === 0 ? "Lleva menos de un día" : `Lleva ${dias} día${dias === 1 ? "" : "s"} esperando`}</div>}
      {nota && <div style={{ color: C.muted, fontSize: 11 }}>{nota}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 3, alignItems: "center", marginTop: 4 }}>
        {pasos.map((p, i) => (
          <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            {i > 0 && <span style={{ color: C.muted, fontSize: 10 }}>›</span>}
            <span style={{ ...ESTILO_PASO[p.estado], borderRadius: 6, padding: "1px 6px", fontSize: 10.5, whiteSpace: "nowrap" }}>{MARCA_PASO[p.estado]}{nombreCorto(p.nombre)}</span>
          </span>
        ))}
      </div>
      {abierto && (
        <div style={{ marginTop: 6, background: C.bgCard2, borderRadius: 8, padding: "6px 8px", fontSize: 11, color: C.text, lineHeight: 1.6 }}>
          {aprobaron.length > 0 && <div><b>Aprobó:</b> {aprobaron.map(p => p.detalle || (p.fecha ? `${p.nombre} (${fechaCorta(p.fecha)})` : `${p.nombre} (sin detalle)`)).join(", ")}</div>}
          {faltan.length > 0 && <div><b>Falta:</b> {faltan.map(p => p.nombre).join(", ")}</div>}
        </div>
      )}
    </div>
  );
}

function CadenaFirmas({ cuenta, cadena }) {
  const firmas = firmasDe(cuenta);
  return (
    <span style={{ color: C.muted, whiteSpace: "nowrap" }}>
      {cadena.map((a, i) => (
        <span key={a.profile_id}>{i > 0 && " → "}{(a.nombre || "").split(" ")[0]} {i < firmas.length ? "✅" : i === firmas.length ? "⏳" : "·"}</span>
      ))}
    </span>
  );
}

function FirmaGerenciaModal({ cuenta, cadena, onClose, onResuelto }) {
  const [modo, setModo] = useState(null); // 'devuelto' | 'rechazado'
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const confirmar = async (estado) => {
    if ((estado === "devuelto" || estado === "rechazado") && !texto.trim()) {
      setError(estado === "rechazado" ? "⚠️ Escribe el motivo del rechazo." : "⚠️ Escribe qué debe corregir.");
      return;
    }
    setEnviando(true);
    const decision = estado === "aprobado_total" ? "aprobar" : estado === "devuelto" ? "devolver" : "rechazar";
    const res = await firmarGerencia(cuenta.id, decision, texto.trim());
    setEnviando(false);
    if (!res.ok) { setError(`⚠️ ${res.error || "No se pudo guardar la decisión. Intenta de nuevo."}`); return; }
    onResuelto(decision, res);
    onClose();
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}>
      <div style={{ background: C.bgCard, borderRadius: 16, padding: 24, maxWidth: 460, width: "100%", boxShadow: "0 10px 40px #0003", maxHeight: "90vh", overflowY: "auto" }}>
        <h3 style={{ color: C.blue, margin: "0 0 4px", fontWeight: 600, letterSpacing: "-0.1px" }}>Firma de Gerencia</h3>
        <div style={{ color: C.muted, fontSize: 13, marginBottom: 8 }}>{cuenta.project} · {cuenta.proveedor}</div>
        <div style={{ fontSize: 12, marginBottom: 16 }}><CadenaFirmas cuenta={cuenta} cadena={cadena} /></div>

        <div style={{ background: C.bgCard2, borderRadius: 8, padding: 12, fontSize: 13, marginBottom: 16, border: `1px solid ${C.border}` }}>
          {cuenta.empresa && <div><b>Empresa:</b> {cuenta.empresa}{cuenta.centro_costo ? ` · Centro de costo: ${cuenta.centro_costo}` : ""}</div>}
          {cuenta.categoria && <div><b>Categoría:</b> {cuenta.categoria}{cuenta.subcategoria ? ` · Subcategoría: ${cuenta.subcategoria}` : ""}</div>}
          <div><b>Concepto:</b> {cuenta.concepto}</div>
          {cuenta.cantidad && <div><b>Cantidad:</b> {cuenta.cantidad} {cuenta.unidad}</div>}
          {cuenta.valor_final_pagar != null ? (
            <>
              <div><b>Valor registrado:</b> <span style={{ textDecoration: "line-through", color: C.muted }}>{fmt(cuenta.valor)}</span></div>
              {!!cuenta.retencion && <div><b>Retención aplicada por Contabilidad:</b> {fmt(cuenta.retencion)}</div>}
              <div><b>Valor final a pagar:</b> <span style={{ color: C.green, fontWeight: 700 }}>{fmt(cuenta.valor_final_pagar)}</span></div>
            </>
          ) : (
            <div><b>Valor:</b> {fmt(cuenta.valor)}</div>
          )}
          {cuenta.observaciones && <div><b>Observaciones:</b> {cuenta.observaciones}</div>}
          <div><b>Registrado por:</b> {cuenta.autor}</div>
          {soportesDe(cuenta).length > 0 && (
            <div style={{ marginTop: 6, display: "grid", gap: 2 }}>
              {soportesDe(cuenta).map((s, i) => (
                <a key={i} href={s.url} target="_blank" rel="noreferrer" style={{ color: C.blue, fontWeight: 600 }}>📎 {s.nombre || `Soporte ${i + 1}`} →</a>
              ))}
            </div>
          )}
          {(cuenta.comprobantes_pago || []).length > 0 && (
            <div style={{ marginTop: 6, display: "grid", gap: 2 }}>
              {cuenta.comprobantes_pago.map((cp, i) => (
                <a key={i} href={cp.url} target="_blank" rel="noreferrer" style={{ color: C.green, fontWeight: 600 }}>🧾 Comprobante de pago: {cp.nombre} →</a>
              ))}
            </div>
          )}
        </div>

        {(cuenta.historial || []).length > 1 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ color: C.muted, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: .5, marginBottom: 6 }}>Historial</div>
            <div style={{ display: "grid", gap: 4 }}>
              {cuenta.historial.map((h, i) => (
                <div key={i} style={{ fontSize: 12, color: C.text, display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span><b>{h.accion}</b>{h.detalle ? `: ${h.detalle}` : ""} — {h.por}</span>
                  <span style={{ color: C.muted, whiteSpace: "nowrap" }}>{fechaCorta(h.fecha)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {!modo && (
          <div style={{ display: "grid", gap: 8 }}>
            <button onClick={() => confirmar("aprobado_total")} disabled={enviando} style={{ background: C.green, color: "#fff", border: "none", borderRadius: 12, padding: 11, fontWeight: 700, cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,0.18)" }}>✅ Aprobar</button>
            <button onClick={() => setModo("devuelto")} style={{ background: C.blueMid, color: "#fff", border: "none", borderRadius: 12, padding: 11, fontWeight: 700, cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,0.18)" }}>🔄 Devolver para corrección</button>
            <button onClick={() => setModo("rechazado")} style={{ background: C.danger, color: "#fff", border: "none", borderRadius: 12, padding: 11, fontWeight: 700, cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,0.18)" }}>❌ Rechazar</button>
            <button onClick={onClose} style={{ ...BTN_SM, padding: 10 }}>Cancelar</button>
          </div>
        )}

        {modo && (
          <div>
            <label style={{ color: C.muted, fontSize: 12 }}>{modo === "rechazado" ? "Motivo del rechazo" : "¿Qué debe corregir el Ingeniero?"}</label>
            <textarea style={{ ...INP, minHeight: 70, marginBottom: 12 }} value={texto} onChange={e => setTexto(e.target.value)} placeholder={modo === "rechazado" ? "Ej: no procede este pago" : "Ej: falta remisión firmada"} autoFocus />
            {error && <div style={{ color: C.danger, fontSize: 13, marginBottom: 12 }}>{error}</div>}
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => { setModo(null); setError(""); }} style={{ ...BTN_SM, flex: 1, padding: 10 }}>Volver</button>
              <button onClick={() => confirmar(modo)} disabled={enviando} style={{ background: modo === "rechazado" ? C.danger : C.blueMid, color: "#fff", border: "none", borderRadius: 12, padding: 10, flex: 1, fontWeight: 700, cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,0.18)" }}>
                {enviando ? "Guardando..." : "Confirmar"}
              </button>
            </div>
          </div>
        )}
        {!modo && error && <div style={{ color: C.danger, fontSize: 13, marginTop: 12 }}>{error}</div>}
      </div>
    </div>
  );
}

// ── MODAL DE FACTURA DE LEGALIZACIÓN (posterior al pago) ──────────────────────
function FacturaLegalizacionModal({ cuenta, onClose, onEnviada }) {
  const [existentes, setExistentes] = useState(facturasLegalizacionDe(cuenta));
  const [archivosNuevos, setArchivosNuevos] = useState([]);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const onFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    setError("");
    const validos = [];
    for (const f of files) {
      if (f.size > TAMANO_MAXIMO_SOPORTE) { setError(`⚠️ "${f.name}" pesa más de 15MB. Comprímelo antes de subirlo.`); continue; }
      validos.push(f);
    }
    setArchivosNuevos(prev => [...prev, ...validos]);
    e.target.value = "";
  };

  const submit = async () => {
    setError("");
    if (!existentes.length && !archivosNuevos.length) { setError("⚠️ Selecciona al menos un archivo de la factura."); return; }
    setEnviando(true);
    const subidos = [];
    for (const f of archivosNuevos) {
      const base64 = await fileToBase64(f);
      const url = await subirSoporteCuentaCobro({ project: cuenta.project, fileName: f.name, base64 });
      if (!url) { setError(`⚠️ No se pudo subir "${f.name}" a Drive. Intenta de nuevo.`); setEnviando(false); return; }
      subidos.push({ nombre: f.name, url });
    }
    const ok = await enviarFacturaLegalizacion(cuenta.id, [...existentes, ...subidos]);
    setEnviando(false);
    if (!ok) { setError("⚠️ Se subió a Drive, pero no se pudo enviar a la app de legalización. Puedes reintentar desde la tabla."); return; }
    onEnviada();
    onClose();
  };

  const fila = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 13, padding: "4px 0" };
  const quitar = { background: "none", border: "none", color: C.danger, cursor: "pointer", fontSize: 14 };

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0008", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}>
      <div style={{ background: C.bgCard, borderRadius: 16, padding: 24, maxWidth: 460, width: "100%", boxShadow: "0 10px 40px #0003" }}>
        <h3 style={{ color: C.blue, margin: "0 0 4px", fontWeight: 600, letterSpacing: "-0.1px" }}>Factura de legalización</h3>
        <div style={{ color: C.muted, fontSize: 13, marginBottom: 16 }}>{cuenta.project} · {cuenta.proveedor}</div>
        {existentes.length > 0 && (
          <div style={{ background: C.bgCard2, borderRadius: 8, padding: "6px 10px", marginBottom: 12 }}>
            <div style={{ color: C.muted, fontSize: 12, marginBottom: 2 }}>Ya cargados</div>
            {existentes.map((f, i) => (
              <div key={f.url} style={fila}>
                <a href={f.url} target="_blank" rel="noreferrer" style={{ color: C.blue, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📄 {f.nombre}</a>
                <button onClick={() => setExistentes(prev => prev.filter((_, j) => j !== i))} title="Quitar" style={quitar}>✕</button>
              </div>
            ))}
          </div>
        )}
        <label style={{ color: C.muted, fontSize: 12 }}>Agregar archivos (PDF o imagen, puedes subir varios)</label>
        <input type="file" multiple accept="application/pdf,image/*" style={{ ...INP, padding: 6, marginTop: 6, marginBottom: 8 }} onChange={onFileChange} />
        {archivosNuevos.map((f, i) => (
          <div key={i} style={fila}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>🆕 {f.name}</span>
            <button onClick={() => setArchivosNuevos(prev => prev.filter((_, j) => j !== i))} title="Quitar" style={quitar}>✕</button>
          </div>
        ))}
        {error && <div style={{ color: C.danger, fontSize: 13, margin: "8px 0 12px" }}>{error}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
          <button onClick={onClose} style={{ ...BTN_SM, flex: 1, padding: 11 }}>Cancelar</button>
          <button onClick={submit} disabled={enviando} style={{ background: enviando ? C.border : C.blue, color: "#fff", fontWeight: 700, border: "none", borderRadius: 12, padding: 11, flex: 2, cursor: enviando ? "default" : "pointer", boxShadow: enviando ? "none" : "0 1px 2px rgba(0,0,0,0.18)" }}>
            {enviando ? "Enviando..." : "Enviar factura"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── MÓDULO PRINCIPAL ───────────────────────────────────────────────────────────
export function CuentasCobro({ cuentas, usuario, onRefresh }) {
  const [search, setSearch] = useState("");
  const [fProyecto, setFProyecto] = useState("");
  const [quickFilter, setQuickFilter] = useState("");
  const [visibleCount, setVisibleCount] = useState(25);
  const [editando, setEditando] = useState(null);
  const [facturando, setFacturando] = useState(null);
  const [comprobante, setComprobante] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [alertasLegalizacion, setAlertasLegalizacion] = useState([]);
  useEffect(() => { loadAlertasLegalizacion().then(setAlertasLegalizacion); }, [cuentas]);
  const legalizacionesPendientes = useMemo(() => legalizacionesPendientesDe(alertasLegalizacion, cuentas, usuario), [alertasLegalizacion, cuentas, usuario]);
  const legalizacionesBloqueadas = legalizacionesPendientes.filter(p => p.evento === "bloqueada");
  const legalizacionesPorVencer = legalizacionesPendientes.filter(p => p.evento === "por_vencer");

  const [aprobadores, setAprobadores] = useState([]);
  const [firmando, setFirmando] = useState(null);
  useEffect(() => {
    loadAprobadoresGerencia().then(a => {
      if (a === null) { setAviso("⚠️ No se pudo cargar quién firma en Gerencia: las firmas pendientes no se ven. Recarga la página."); setAprobadores([]); }
      else setAprobadores(a);
    });
  }, []);

  const proyectos = useMemo(() => [...new Set(cuentas.map(c => c.project))].sort(), [cuentas]);

  const [fVa, setFVa] = useState("");
  const [recorridoAbierto, setRecorridoAbierto] = useState(null);
  const recorridos = useMemo(() => new Map(cuentas.map(c => [c.id, recorridoDe(c, cadenaDe(aprobadores, c.project))])), [cuentas, aprobadores]);
  const responsables = useMemo(() => [...new Set([...recorridos.values()].map(r => r.va).filter(Boolean))].sort(), [recorridos]);

  // Cuentas donde le toca firmar a este usuario, y las que ya tienen todas las
  // firmas pero no llegaron a SYD Gestión (falló el envío).
  const pendientesDeMiFirma = useMemo(() =>
    cuentas.filter(c => turnoDe(c, cadenaDe(aprobadores, c.project))?.profile_id === usuario.id),
    [cuentas, aprobadores, usuario]);
  const sinEnviarAGerencia = useMemo(() =>
    usuario.rol === "Directivo" ? cuentas.filter(c => c.estado === "aprobado_contable" && !enGestion(c) && aprobadores.length
      && firmasDe(c).length >= cadenaDe(aprobadores, c.project).length) : [],
    [cuentas, aprobadores, usuario]);

  const filtradas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...cuentas].filter(c => {
      if (q && !((c.project || "").toLowerCase().includes(q) || (c.proveedor || "").toLowerCase().includes(q))) return false;
      if (fProyecto && c.project !== fProyecto) return false;
      if (fVa && recorridos.get(c.id)?.va !== fVa) return false;
      if (quickFilter === "pendientes_mias" && c.estado !== "aprobado_contable") return false;
      if (quickFilter === "revision_contable" && c.estado !== "pendiente_contable") return false;
      if (quickFilter === "aprobadas" && c.estado !== "aprobado_total") return false;
      if (quickFilter === "devueltas_rechazadas" && !(c.estado === "devuelto" || c.estado === "rechazado")) return false;
      if (quickFilter === "por_pagar" && !(c.estado === "aprobado_total" && !c.pago_realizado)) return false;
      if (quickFilter === "pagadas" && !(c.estado === "aprobado_total" && c.pago_realizado)) return false;
      return true;
    });
  }, [cuentas, search, fProyecto, fVa, recorridos, quickFilter]);

  useEffect(() => { setVisibleCount(25); }, [search, fProyecto, fVa, quickFilter]);

  const reenviarAGerencia = async (id) => {
    setAviso("Enviando a aprobación de Gerencia...");
    const ok = await enviarAGerencia(id);
    onRefresh();
    setAviso(ok ? "✅ Enviada a Cuentas por Pagar de SYD Gestión." : "⚠️ No se pudo enviar. Intenta de nuevo en unos minutos.");
    setTimeout(() => setAviso(null), 5000);
  };

  const reintentarLegalizacion = async (id) => {
    setAviso("Reintentando...");
    const ok = await legalizarPago(id);
    onRefresh();
    setAviso(ok ? "✅ Enviado a legalización correctamente." : "⚠️ Sigue fallando el envío a legalización.");
    setTimeout(() => setAviso(null), 5000);
  };

  const reintentarAprobacionCxp = async (id) => {
    setAviso("Reintentando...");
    const ok = await aprobarCuentaPorPagar(id);
    onRefresh();
    setAviso(ok ? "✅ Obligación creada en Cuentas por Pagar correctamente." : "⚠️ Sigue fallando la creación en Cuentas por Pagar.");
    setTimeout(() => setAviso(null), 5000);
  };

  const togglePago = async (c) => {
    if (!c.pago_realizado) { setComprobante({ cuenta: c, marcar: true }); return; }
    if (!confirm("¿Volver a dejar esta cuenta como pendiente de pago?")) return;
    const ok = await marcarPagoRealizado(c.id, !c.pago_realizado, usuario.nombre);
    onRefresh();
    setAviso(ok ? (c.pago_realizado ? "✅ Marcada como pendiente de pago." : "✅ Marcada como pagada.") : "⚠️ No se pudo actualizar el estado de pago.");
    setTimeout(() => setAviso(null), 5000);
  };

  const reintentarRevisionContable = async (id) => {
    setAviso("Reintentando...");
    const ok = await enviarRevisionContable(id);
    onRefresh();
    setAviso(ok ? "✅ Enviado a revisión contable correctamente." : "⚠️ Sigue fallando el envío a revisión contable.");
    setTimeout(() => setAviso(null), 5000);
  };

  const onGuardadaEdicion = () => {
    setEditando(null);
    onRefresh();
    setAviso("✅ Cambios guardados correctamente.");
    setTimeout(() => setAviso(null), 5000);
  };

  const onFacturaEnviada = () => {
    setFacturando(null);
    onRefresh();
    setAviso("✅ Factura de legalización enviada correctamente.");
    setTimeout(() => setAviso(null), 5000);
  };

  const reintentarFacturaLegalizacion = async (c) => {
    setAviso("Reintentando...");
    const ok = await enviarFacturaLegalizacion(c.id, facturasLegalizacionDe(c));
    onRefresh();
    setAviso(ok ? "✅ Factura enviada a legalización correctamente." : "⚠️ Sigue fallando el envío de la factura.");
    setTimeout(() => setAviso(null), 5000);
  };

  return (
    <div>
      <h2 style={{ color: C.blue, marginBottom: 20, fontWeight: 800 }}>💳 Cuentas de Cobro</h2>

      {!editando && legalizacionesPorVencer.length > 0 && (
        <div style={{ background: C.warn + "18", border: `1px solid ${C.warn}`, borderRadius: 8, padding: 10, marginBottom: 20, fontSize: 13 }}>
          ⏳ Tienes legalizaciones por vencer. Sube la factura antes de la fecha límite o se bloqueará la radicación de nuevas cuentas:
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {legalizacionesPorVencer.map(({ cuenta, fechaLimite }) => (
              <li key={cuenta.id}><b>{cuenta.project}</b> — {cuenta.proveedor} ({fmt(cuenta.valor)}){fechaLimite ? `, vence el ${fechaDia(fechaLimite)}` : ""}</li>
            ))}
          </ul>
        </div>
      )}
      {editando ? (
        <CuentaForm key={editando.id} usuario={usuario} editando={editando} onGuardada={onGuardadaEdicion} onCancelarEdicion={() => setEditando(null)} />
      ) : (usuario.rol === "Ingeniero" || usuario.rol === "Directivo") && (
        <CuentaForm key="nueva" usuario={usuario} onGuardada={onRefresh} bloqueadas={legalizacionesBloqueadas} />
      )}

      {aviso && <div style={{ background: C.bgCard2, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10, marginBottom: 16, color: C.text, fontSize: 13 }}>{aviso}</div>}

      {pendientesDeMiFirma.length > 0 && (
        <div style={{ background: C.blueMid + "10", border: `1px solid ${C.blueMid}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
          <div style={{ color: C.blueMid, fontWeight: 700, fontSize: 13, marginBottom: 10 }}>✍️ Pendientes de tu firma ({pendientesDeMiFirma.length})</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {pendientesDeMiFirma.map(c => (
              <div key={c.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 12px", flexWrap: "wrap" }}>
                <div style={{ fontSize: 13 }}>
                  <b style={{ color: C.blue }}>{c.project}</b> · {c.proveedor} · <span style={{ color: C.muted }}>{c.concepto}</span> · <span style={{ fontWeight: 700 }}>{fmt(c.valor_final_pagar ?? c.valor)}</span>
                  <div style={{ fontSize: 11 }}><CadenaFirmas cuenta={c} cadena={cadenaDe(aprobadores, c.project)} /></div>
                </div>
                <button onClick={() => setFirmando(c)} style={{ ...BTN_SM, color: C.green, borderColor: C.green, fontWeight: 700 }}>✍️ Revisar</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {sinEnviarAGerencia.length > 0 && (
        <div style={{ background: C.warn + "10", border: `1px solid ${C.warn}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
          <div style={{ color: C.warn, fontWeight: 700, fontSize: 13, marginBottom: 4 }}>📤 Firmadas por Gerencia, sin llegar a SYD Gestión ({sinEnviarAGerencia.length})</div>
          <div style={{ color: C.muted, fontSize: 12, marginBottom: 10 }}>Falló el envío a Cuentas por Pagar. Reintenta.</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {sinEnviarAGerencia.map(c => (
              <div key={c.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 12px", flexWrap: "wrap" }}>
                <div style={{ fontSize: 13 }}>
                  <b style={{ color: C.blue }}>{c.project}</b> · {c.proveedor} · <span style={{ color: C.muted }}>{c.concepto}</span> · <span style={{ fontWeight: 700 }}>{fmt(c.valor_final_pagar ?? c.valor)}</span>
                </div>
                <button onClick={() => reenviarAGerencia(c.id)} title={c.aprobacion_cxp_error || ""} style={{ ...BTN_SM, color: C.blueMid, borderColor: C.blueMid }}>📤 Enviar a Gerencia</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 10, background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, marginBottom: 10 }}>
        <input style={INP} placeholder="Buscar por proyecto, proveedor..." value={search} onChange={e => setSearch(e.target.value)} />
        <select style={INP} value={fProyecto} onChange={e => setFProyecto(e.target.value)}>
          <option value="">Proyecto: todos</option>
          {proyectos.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select style={INP} value={fVa} onChange={e => setFVa(e.target.value)}>
          <option value="">Va en: todos</option>
          {responsables.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {[
          { key: "", label: "Todas" },
          { key: "pendientes_mias", label: "En aprobación de Gerencia" },
          { key: "revision_contable", label: "En revisión contable" },
          { key: "aprobadas", label: "Aprobadas" },
          { key: "por_pagar", label: "⏳ Por pagar" },
          { key: "pagadas", label: "✅ Pagadas" },
          { key: "devueltas_rechazadas", label: "Devueltas / Rechazadas" },
        ].map(f => (
          <button
            key={f.key}
            onClick={() => setQuickFilter(f.key)}
            style={{
              border: `1px solid ${quickFilter === f.key ? C.blue : C.border}`,
              background: quickFilter === f.key ? C.blue : C.bgCard,
              color: quickFilter === f.key ? "#fff" : C.text,
              borderRadius: 20, padding: "6px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer",
            }}
          >{f.label}</button>
        ))}
      </div>

      {!cuentas.length && <Card><div style={{ color: C.muted, textAlign: "center", padding: 16 }}>No hay cuentas de cobro registradas aún.</div></Card>}

      {cuentas.length > 0 && (
        <>
          <div style={{ color: C.muted, fontSize: 12, marginBottom: 8 }}>{filtradas.length} de {cuentas.length} cuenta{cuentas.length === 1 ? "" : "s"} de cobro</div>
          <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 12, background: C.bgCard }}>
            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, minWidth: 980 }}>
              <thead>
                <tr style={{ background: C.bgCard2, borderBottom: `2px solid ${C.border}` }}>
                  {["Fecha", "Proyecto", "Proveedor", "Concepto", "Valor", "Estado", "Pago", "Acciones"].map(h =>
                    <th key={h} style={{ textAlign: "left", color: C.muted, fontWeight: 700, fontSize: 11, letterSpacing: .3, textTransform: "uppercase", padding: "10px 12px", whiteSpace: "nowrap" }}>{h}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {!filtradas.length && (
                  <tr><td colSpan={8} style={{ textAlign: "center", color: C.muted, padding: 26 }}>Ninguna cuenta coincide con los filtros.</td></tr>
                )}
                {filtradas.slice(0, visibleCount).map(c => {
                  return (
                    <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: "9px 12px", color: C.muted, whiteSpace: "nowrap" }}>{fechaCorta(c.created_at)}</td>
                      <td style={{ padding: "9px 12px", fontWeight: 700, color: C.blue }}>
                        {c.project}
                        {c.autor && <div style={{ color: C.muted, fontWeight: 500, fontSize: 11.5, marginTop: 2 }}>👤 {c.autor}</div>}
                      </td>
                      <td style={{ padding: "9px 12px", color: C.muted }}>{c.proveedor}</td>
                      <td style={{ padding: "9px 12px", color: C.text }}>{c.concepto}{c.cantidad ? ` · ${c.cantidad} ${c.unidad || ""}` : ""}</td>
                      <td style={{ padding: "9px 12px", color: C.text, fontWeight: 600, whiteSpace: "nowrap" }} title={c.valor_final_pagar != null ? `Valor registrado: ${fmt(c.valor)}${c.retencion ? ` · Retención: ${fmt(c.retencion)}` : ""}` : undefined}>
                        {c.valor_final_pagar != null ? fmt(c.valor_final_pagar) : fmt(c.valor)}
                        {c.valor_final_pagar != null && <span style={{ color: C.warn, fontSize: 10, marginLeft: 4 }} title="Valor corregido por Contabilidad">✏️</span>}
                      </td>
                      <td style={{ padding: "9px 12px" }}>
                        <RecorridoPago recorrido={recorridos.get(c.id)} abierto={recorridoAbierto === c.id} onToggle={() => setRecorridoAbierto(recorridoAbierto === c.id ? null : c.id)} />
                      </td>
                      <td style={{ padding: "9px 12px" }}>
                        {c.estado === "aprobado_total" ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" }}>
                            {puedeMarcarPago(c, usuario) ? (
                              <button onClick={() => togglePago(c)} style={{ background: c.pago_realizado ? C.green + "18" : C.warn + "18", color: c.pago_realizado ? C.green : C.warn, border: "none", borderRadius: 20, padding: "2px 10px", fontSize: 11, fontWeight: 600, letterSpacing: "0.1px", whiteSpace: "nowrap", cursor: "pointer" }}>
                                {c.pago_realizado ? "✅ Pagado" : "⏳ Pendiente"}
                              </button>
                            ) : (
                              <span style={{ background: c.pago_realizado ? C.green + "18" : C.warn + "18", color: c.pago_realizado ? C.green : C.warn, borderRadius: 20, padding: "2px 10px", fontSize: 11, fontWeight: 600, letterSpacing: "0.1px", whiteSpace: "nowrap" }}>
                                {c.pago_realizado ? "✅ Pagado" : "⏳ Pendiente"}
                              </span>
                            )}
                            {c.pago_realizado && (
                              <span style={{ color: C.muted, fontSize: 10, whiteSpace: "nowrap" }}>{fechaCorta(fechaPagoDe(c))}</span>
                            )}
                            {(c.comprobantes_pago || []).map((cp, i) => (
                              <a key={i} href={cp.url} target="_blank" rel="noreferrer" title={cp.nombre} style={{ color: C.green, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>🧾 Comprobante{c.comprobantes_pago.length > 1 ? ` ${i + 1}` : ""}</a>
                            ))}
                            {c.pago_realizado && !(c.comprobantes_pago || []).length && (
                              usuario.rol === "Directivo"
                                ? <button onClick={() => setComprobante({ cuenta: c, marcar: false })} style={{ ...BTN_SM, padding: "1px 8px", fontSize: 10.5, color: C.warn, borderColor: C.warn }}>🧾 Subir comprobante</button>
                                : <span style={{ color: C.muted, fontSize: 10 }}>sin comprobante</span>
                            )}
                          </div>
                        ) : <span style={{ color: C.muted, fontSize: 12 }}>—</span>}
                      </td>
                      <td style={{ padding: "9px 12px" }}>
                        <div style={{ display: "flex", gap: 6, whiteSpace: "nowrap", alignItems: "center" }}>
                          {soportesDe(c).map((s, i) => (
                            <a key={i} href={s.url} target="_blank" rel="noreferrer" title={s.nombre} style={{ ...BTN_SM, color: C.blue, borderColor: C.blue, textDecoration: "none" }}>📎{soportesDe(c).length > 1 ? i + 1 : ""}</a>
                          ))}
                          {puedeEditar(c, usuario) && (
                            <button onClick={() => setEditando(c)} style={{ ...BTN_SM, color: C.blueMid, borderColor: C.blueMid }}>✏️ Editar</button>
                          )}
                          {turnoDe(c, cadenaDe(aprobadores, c.project))?.profile_id === usuario.id && (
                            <button onClick={() => setFirmando(c)} style={{ ...BTN_SM, color: C.green, borderColor: C.green, fontWeight: 700 }}>✍️ Revisar</button>
                          )}
                          {sinEnviarAGerencia.some(x => x.id === c.id) && (
                            <button onClick={() => reenviarAGerencia(c.id)} title={c.aprobacion_cxp_error || "Reintentar envío a Cuentas por Pagar de SYD Gestión"} style={{ ...BTN_SM, color: C.danger, borderColor: C.danger }}>📤 Enviar a Gerencia</button>
                          )}
                          {usuario.rol === "Directivo" && c.estado === "pendiente_contable" && c.revision_contable_estado === "error" && (
                            <button onClick={() => reintentarRevisionContable(c.id)} title={c.revision_contable_error || "Falló el envío a revisión contable"} style={{ ...BTN_SM, color: C.danger, borderColor: C.danger }}>🔁 Rev. contable</button>
                          )}
                          {usuario.rol === "Directivo" && c.estado === "aprobado_total" && c.legalizacion_estado === "error" && (
                            <button onClick={() => reintentarLegalizacion(c.id)} title={c.legalizacion_error || "Falló el envío a legalización"} style={{ ...BTN_SM, color: C.danger, borderColor: C.danger }}>🔁 Legalización</button>
                          )}
                          {usuario.rol === "Directivo" && c.estado === "aprobado_total" && c.aprobacion_cxp_estado === "error" && (
                            <button onClick={() => reintentarAprobacionCxp(c.id)} title={c.aprobacion_cxp_error || "Falló la creación en Cuentas por Pagar"} style={{ ...BTN_SM, color: C.danger, borderColor: C.danger }}>🔁 Cuentas x Pagar</button>
                          )}
                          {c.estado === "aprobado_total" && (usuario.rol === "Directivo" || c.autor_id === usuario.id) && (
                            <button onClick={() => setFacturando(c)} title={c.factura_legalizacion_url ? "Ya tiene factura — click para ver, agregar o quitar archivos" : "Adjuntar factura de legalización"} style={{ ...BTN_SM, color: c.factura_legalizacion_url ? C.green : C.blueMid, borderColor: c.factura_legalizacion_url ? C.green : C.blueMid }}>
                              {c.factura_legalizacion_url ? "📄✅" : "📄 Factura"}
                            </button>
                          )}
                          {usuario.rol === "Directivo" && c.factura_legalizacion_estado === "error" && (
                            <button onClick={() => reintentarFacturaLegalizacion(c)} title={c.factura_legalizacion_error || "Falló el envío de la factura"} style={{ ...BTN_SM, color: C.danger, borderColor: C.danger }}>🔁 Factura</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtradas.length > visibleCount && (
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <button onClick={() => setVisibleCount(v => v + 25)} style={{ ...BTN_SM, padding: "8px 20px" }}>
                Cargar más ({filtradas.length - visibleCount} restantes)
              </button>
            </div>
          )}
        </>
      )}

      {firmando && (
        <FirmaGerenciaModal
          cuenta={firmando}
          cadena={cadenaDe(aprobadores, firmando.project)}
          onClose={() => setFirmando(null)}
          onResuelto={(decision, res) => {
            onRefresh();
            setAviso(decision !== "aprobar" ? "✅ Decisión guardada; la cuenta volvió al ingeniero."
              : !res.completa ? "✅ Firmada. Queda pendiente la siguiente firma de Gerencia."
              : res.enviada ? "✅ Firmada y enviada a Cuentas por Pagar de SYD Gestión."
              : "⚠️ Firmada, pero no se pudo enviar a SYD Gestión. Usa 📤 Enviar a Gerencia para reintentar.");
            setTimeout(() => setAviso(null), 6000);
          }}
        />
      )}
      {comprobante && (
        <ComprobantePagoModal cuenta={comprobante.cuenta} marcar={comprobante.marcar} usuario={usuario}
          onClose={() => setComprobante(null)}
          onListo={(conArchivo) => { setComprobante(null); onRefresh(); setAviso(conArchivo ? "✅ Comprobante de pago guardado." : "✅ Marcada como pagada (sin comprobante)."); setTimeout(() => setAviso(null), 5000); }} />
      )}
      {facturando && (
        <FacturaLegalizacionModal
          cuenta={facturando}
          onClose={() => setFacturando(null)}
          onEnviada={onFacturaEnviada}
        />
      )}
    </div>
  );
}
