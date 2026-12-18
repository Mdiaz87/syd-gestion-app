import { useEffect, useState } from "react";
import { SUPABASE_KEY } from "../../supabase.js";
import { fechaCO } from "../../lib/obrasCalc.js";

// Página pública (sin usuario) donde el CLIENTE revisa y aprueba o rechaza una
// orden de compra de Obras externas. Se abre con /?oc=<token>.
const URL_FN = "https://oznvuehmlorpnutwigtm.supabase.co/functions/v1/oe-oc-cliente";
const pesos = (v) => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Math.round(+v || 0));
const cant = (v) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(+v || 0);
// En hora de Colombia: aprobado_at es un timestamp en UTC.
const fechaLarga = (d) => (d ? new Date(`${fechaCO(d)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
const AZUL = "#1b3a6b", GRIS = "#7a90b0", VERDE = "#2e8b57", ROJO = "#c0392b";
const inp = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 8, border: "1px solid #cfd8e6", fontSize: 15, marginTop: 4 };

async function llamar(body) {
  const r = await fetch(URL_FN, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false, error: "No hubo respuesta del servidor" }));
}

export default function AprobarOC({ token }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [f, setF] = useState({ nombre: "", documento: "", cargo: "", motivo: "", acepto: false });
  const [modo, setModo] = useState("aprobar");
  const [enviando, setEnviando] = useState(false);
  const cargar = async () => { const r = await llamar({ t: token, accion: "ver" }); if (r.ok) setD(r); else setError(r.error || "No se pudo cargar"); };
  useEffect(() => { cargar(); }, [token]);

  const responder = async () => {
    if (f.nombre.trim().length < 3) { alert("Escribe tu nombre completo."); return; }
    if (f.documento.trim().length < 5) { alert("Escribe tu número de documento."); return; }
    if (modo === "aprobar" && !f.acepto) { alert("Marca la casilla para confirmar que apruebas la orden de compra."); return; }
    if (modo === "rechazar" && f.motivo.trim().length < 3) { alert("Cuéntanos por qué la rechazas."); return; }
    setEnviando(true);
    const r = await llamar({ t: token, accion: modo, nombre: f.nombre, documento: f.documento, cargo: f.cargo, motivo: f.motivo });
    setEnviando(false);
    if (!r.ok) { alert(r.error || "No se pudo guardar"); return; }
    cargar();
  };

  const pagina = (contenido) => (
    <div style={{ minHeight: "100vh", background: "#f0f3f8", fontFamily: "Arial, Helvetica, sans-serif", color: "#1a2540", padding: "24px 14px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", background: "#fff", borderRadius: 14, padding: "22px 20px", boxShadow: "0 2px 12px #0001" }}>
        <div style={{ borderBottom: `3px solid ${AZUL}`, paddingBottom: 10, marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <div><div style={{ fontWeight: 900, fontSize: 22, color: "#2d3142" }}>SYD <span style={{ fontWeight: 700, fontSize: 14, letterSpacing: 1.5 }}>INVERSIONES</span></div><div style={{ color: GRIS, fontSize: 12 }}>SYD Inversiones S.A.S. · Barranquilla, Colombia</div></div>
          <div style={{ color: AZUL, fontWeight: 800, fontSize: 18 }}>Orden de compra</div>
        </div>
        {contenido}
      </div>
    </div>
  );

  if (error) return pagina(<div style={{ color: ROJO, fontSize: 15 }}>{error}</div>);
  if (!d) return pagina(<div style={{ color: GRIS }}>Cargando...</div>);
  const { oc, obra, cliente } = d;
  const aiu = obra?.forma_precio === "aiu";
  const base = +oc.base || 0;
  const adm = aiu ? Math.round(base * obra.admin_pct / 100) : 0, imp = aiu ? Math.round(base * obra.imprev_pct / 100) : 0, uti = aiu ? Math.round(base * obra.util_pct / 100) : 0;
  const iva = (+oc.total || 0) - base - adm - imp - uti;
  const fila = (l, v, fuerte) => <tr><td style={{ padding: "3px 8px", textAlign: "right", color: fuerte ? AZUL : "#4a5a78", fontWeight: fuerte ? 800 : 400 }}>{l}</td><td style={{ padding: "3px 8px", textAlign: "right", fontWeight: fuerte ? 800 : 400, color: fuerte ? AZUL : undefined }}>{pesos(v)}</td></tr>;

  return pagina(<>
    <div style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 12 }}>
      <div><b>N.º {oc.numero}</b>{oc.numero_cliente ? ` · su OC ${oc.numero_cliente}` : ""} · {fechaLarga(oc.fecha)}</div>
      <div><b>Cliente:</b> {cliente?.nombre || "—"}{cliente?.nit ? ` · NIT ${cliente.nit}` : ""}</div>
      <div><b>Obra:</b> {obra?.nombre}{obra?.direccion ? ` · ${obra.direccion}` : ""}</div>
      {oc.descripcion && <div style={{ color: "#4a5a78", marginTop: 4 }}>{oc.descripcion}</div>}
    </div>
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
        <thead><tr style={{ background: "#f0f3f8", color: AZUL }}><th style={{ textAlign: "left", padding: 6 }}>Actividad</th><th>Und</th><th style={{ textAlign: "right", padding: 6 }}>Cantidad</th><th style={{ textAlign: "right", padding: 6 }}>Vr. unitario</th><th style={{ textAlign: "right", padding: 6 }}>Valor</th></tr></thead>
        <tbody>{oc.items.map((x, i) => <tr key={i} style={{ borderBottom: "1px solid #eef1f6" }}><td style={{ padding: 6 }}>{x.descripcion}</td><td style={{ textAlign: "center" }}>{x.unidad}</td><td style={{ textAlign: "right", padding: 6 }}>{cant(x.cantidad)}</td><td style={{ textAlign: "right", padding: 6 }}>{pesos(x.precio_unitario)}</td><td style={{ textAlign: "right", padding: 6 }}>{pesos(x.cantidad * x.precio_unitario)}</td></tr>)}</tbody>
      </table>
    </div>
    <table style={{ marginLeft: "auto", marginTop: 8, fontSize: 13, borderCollapse: "collapse" }}><tbody>
      {fila(aiu ? "Costo directo" : "Subtotal", base)}
      {aiu && <>{fila(`Administración (${obra.admin_pct}%)`, adm)}{fila(`Imprevistos (${obra.imprev_pct}%)`, imp)}{fila(`Utilidad (${obra.util_pct}%)`, uti)}</>}
      {iva ? fila(aiu ? `IVA ${obra.iva_pct}% sobre la utilidad` : `IVA (${obra.iva_pct}%)`, iva) : null}
      {fila("VALOR DE LA ORDEN", oc.total, true)}
    </tbody></table>

    {oc.estado === "aprobada" && <div style={{ marginTop: 18, padding: 14, borderRadius: 10, background: "#e8f6ee", color: VERDE, fontSize: 15 }}>✅ Orden de compra <b>aprobada</b> por {oc.aprobado_por_nombre} el {fechaLarga(oc.aprobado_at)}. Gracias, SYD Inversiones ya puede ejecutar estos trabajos.</div>}
    {oc.estado === "rechazada" && <div style={{ marginTop: 18, padding: 14, borderRadius: 10, background: "#fdecea", color: ROJO, fontSize: 15 }}>Orden de compra <b>rechazada</b> por {oc.aprobado_por_nombre}. {oc.motivo_rechazo ? `Motivo: ${oc.motivo_rechazo}.` : ""} SYD Inversiones se pondrá en contacto.</div>}
    {["borrador", "anulada"].includes(oc.estado) && <div style={{ marginTop: 18, color: GRIS }}>Esta orden de compra ya no está disponible para aprobar.</div>}
    {oc.estado === "enviada" && d.vencido && <div style={{ marginTop: 18, color: ROJO }}>Este enlace venció. Pídele uno nuevo a SYD Inversiones.</div>}
    {oc.estado === "enviada" && !d.vencido && (
      <div style={{ marginTop: 20, borderTop: "1px solid #dde3ee", paddingTop: 16 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {[["aprobar", "Aprobar", VERDE], ["rechazar", "Rechazar", ROJO]].map(([k, l, c]) => <button key={k} onClick={() => setModo(k)} style={{ flex: 1, padding: 10, borderRadius: 8, border: `2px solid ${c}`, background: modo === k ? c : "#fff", color: modo === k ? "#fff" : c, fontWeight: 700, fontSize: 15, cursor: "pointer" }}>{l}</button>)}
        </div>
        <label style={{ display: "block", fontSize: 13, marginBottom: 10 }}>Nombre completo<input style={inp} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
        <label style={{ display: "block", fontSize: 13, marginBottom: 10 }}>Número de documento<input style={inp} inputMode="numeric" value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} /></label>
        <label style={{ display: "block", fontSize: 13, marginBottom: 10 }}>Cargo (opcional)<input style={inp} value={f.cargo} onChange={(e) => setF({ ...f, cargo: e.target.value })} /></label>
        {modo === "rechazar"
          ? <label style={{ display: "block", fontSize: 13, marginBottom: 10 }}>¿Por qué la rechaza?<textarea style={{ ...inp, minHeight: 70 }} value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} /></label>
          : <label style={{ display: "flex", gap: 8, fontSize: 13.5, marginBottom: 12, alignItems: "flex-start" }}><input type="checkbox" checked={f.acepto} onChange={(e) => setF({ ...f, acepto: e.target.checked })} style={{ marginTop: 3 }} /> Apruebo esta orden de compra y autorizo a SYD Inversiones S.A.S. a ejecutar las actividades y cantidades descritas, por {pesos(oc.total)}.</label>}
        <button onClick={responder} disabled={enviando} style={{ width: "100%", padding: 13, borderRadius: 10, border: "none", background: modo === "aprobar" ? VERDE : ROJO, color: "#fff", fontWeight: 800, fontSize: 16, cursor: "pointer", opacity: enviando ? 0.6 : 1 }}>{enviando ? "Guardando..." : modo === "aprobar" ? "Aprobar orden de compra" : "Rechazar orden de compra"}</button>
        <div style={{ color: GRIS, fontSize: 11.5, marginTop: 8 }}>Se guarda su nombre, documento, la fecha y la hora como constancia de la respuesta.</div>
      </div>
    )}
  </>);
}
