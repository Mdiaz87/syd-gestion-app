import { useState, useEffect } from "react";
import { C } from "../../lib/constants.js";
import { loadResumenObras, loadClientes, loadCotizaciones, loadCasas, guardar, borrar } from "../../lib/obrasApi.js";
import { MiCasa, alertasCasas } from "./MiCasa.jsx";
import { avanceObra, finanzasObra, alertasObra } from "../../lib/obrasCalc.js";
import { Cotizaciones, numeroCot, CAMPOS_CLIENTE } from "./Cotizaciones.jsx";
import { Catalogo } from "./Catalogo.jsx";
import { ObraDetalle, ESTADOS_OBRA } from "./ObraDetalle.jsx";
import { Registros, Pill, Kpi, Alertas, SubTabs, $, pct, hoyCol } from "./comunes.jsx";

// ── OBRAS EXTERNAS ────────────────────────────────────────────────────────────
// Construcción para terceros (contrata y factura SYD Inversiones): catálogo de
// precios, cotizador y gestión de las obras ganadas. Lo usan Ingenieros y
// Directivos.

const resumirObras = (r) => {
  const hoy = hoyCol();
  return (r?.obras || []).map((o) => {
    const d = { items: [], diarios: [], gastos: [], actas: [], ...(r.porObra[o.id] || {}) };
    return { obra: o, av: avanceObra(d.items, d.diarios, hoy), fin: finanzasObra(o, d.items, d.gastos, d.actas), alertas: alertasObra(o, d, hoy) };
  });
};

function TarjetaObra({ x, cliente, onClick }) {
  const { obra, av, fin, alertas } = x;
  const est = ESTADOS_OBRA[obra.estado];
  return (
    <div onClick={onClick} style={{ background: C.bgCard, border: `1px solid ${alertas.some((a) => a.nivel === "alta") ? C.danger + "66" : C.border}`, borderRadius: 12, padding: "12px 14px", cursor: "pointer" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div><b style={{ color: C.text }}>{obra.nombre}</b> <Pill texto={est.label} color={est.color} /><div style={{ color: C.muted, fontSize: 12 }}>{cliente || "Sin cliente"} · {obra.responsable_nombre || "sin responsable"}</div></div>
        <div style={{ textAlign: "right", fontSize: 12.5 }}><b style={{ color: C.blue }}>{$(fin.contrato)}</b><div style={{ color: C.muted }}>avance {pct(av.fisico)}{av.programado != null ? ` / prog. ${pct(av.programado)}` : ""}</div></div>
      </div>
      <div style={{ display: "flex", gap: 14, fontSize: 12, color: C.muted, marginTop: 6, flexWrap: "wrap" }}>
        <span>Cobrado {$(fin.cobrado)}</span><span>Pagado {$(fin.pagado)}</span><span>Gastado {$(fin.gastado)} de {$(fin.costoPresupuestado)}</span>
        <span style={{ color: fin.utilidadActual < 0 ? C.danger : C.green }}>Utilidad presupuestada {$(fin.utilidadPresupuestada)}</span>
      </div>
      {alertas.length > 0 && <div style={{ marginTop: 6 }}><Alertas alertas={alertas} max={3} /></div>}
    </div>
  );
}

// Panel para el Dashboard de Directivos.
export function ResumenObrasExternas({ onAbrir }) {
  const [r, setR] = useState(null);
  const [cots, setCots] = useState([]);
  const [casas, setCasas] = useState(null);
  const [cli, setCli] = useState([]);
  useEffect(() => { loadResumenObras().then(setR); loadCotizaciones().then((c) => setCots(c || [])); loadCasas().then(setCasas); loadClientes().then((c) => setCli(c || [])); }, []);
  if (!r) return null;
  const alCasas = alertasCasas(casas, Object.fromEntries(cli.map((c) => [c.id, c.nombre])));
  const filas = resumirObras(r).filter((x) => ["por_iniciar", "en_ejecucion", "suspendida"].includes(x.obra.estado));
  const enviadas = cots.filter((c) => c.estado === "enviada");
  if (!filas.length && !enviadas.length && !alCasas.length) return null;
  const alertas = [...alCasas.filter((a) => a.nivel === "alta"), ...filas.flatMap((x) => x.alertas.map((a) => ({ ...a, texto: `${x.obra.nombre}: ${a.texto}` }))), ...alCasas.filter((a) => a.nivel !== "alta")];
  const porCobrar = filas.reduce((s, x) => s + x.fin.cobradoSinPagar, 0);
  return (
    <div onClick={onAbrir} style={{ cursor: onAbrir ? "pointer" : "default", background: (alertas.length ? C.warn : C.green) + "0c", border: `1px solid ${alertas.length ? C.warn : C.green}44`, borderRadius: 12, padding: 16, marginBottom: 24 }}>
      <div style={{ color: C.blue, fontWeight: 800, fontSize: 14, marginBottom: 10 }}>🏗️ Obras externas — {filas.length} obra{filas.length === 1 ? "" : "s"} activa{filas.length === 1 ? "" : "s"} · {enviadas.length} cotizaci{enviadas.length === 1 ? "ón" : "ones"} esperando respuesta{casas?.casas?.length ? ` · ${casas.casas.filter((c) => !["entregada", "desistida"].includes(c.estado)).length} casa(s) Mi Casa con SYD` : ""}</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: alertas.length ? 10 : 0 }}>
        <Kpi label="Contratado en obras activas" valor={$(filas.reduce((s, x) => s + x.fin.contrato, 0))} />
        <Kpi label="Actas sin pagar" valor={$(porCobrar)} color={porCobrar > 0 ? C.warn : C.green} />
        <Kpi label="Utilidad presupuestada" valor={$(filas.reduce((s, x) => s + x.fin.utilidadPresupuestada, 0))} color={C.green} />
      </div>
      {alertas.length > 0 && <Alertas alertas={alertas} max={6} />}
    </div>
  );
}

export function ObrasExternas({ usuario, usuarios }) {
  const [tab, setTab] = useState("panel");
  const [r, setR] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [cots, setCots] = useState([]);
  const [obraAbierta, setObraAbierta] = useState(null);
  const [verTerminadas, setVerTerminadas] = useState(false);
  const [casas, setCasas] = useState(null);
  const cargar = async () => {
    const [res, cl, ct, cs] = await Promise.all([loadResumenObras(), loadClientes(), loadCotizaciones(), loadCasas()]);
    setR(res || { obras: [], porObra: {} }); setClientes(cl || []); setCots(ct || []); setCasas(cs);
  };
  useEffect(() => { cargar(); }, []);
  const irObra = (id) => { setObraAbierta(id); setTab("obras"); };
  const clientePor = Object.fromEntries(clientes.map((c) => [c.id, c.nombre]));
  const filas = resumirObras(r);
  const activas = filas.filter((x) => ["por_iniciar", "en_ejecucion", "suspendida"].includes(x.obra.estado));
  const enviadas = cots.filter((c) => c.estado === "enviada");
  const alertas = [...activas.flatMap((x) => x.alertas.map((a) => ({ ...a, texto: `${x.obra.nombre}: ${a.texto}` }))), ...alertasCasas(casas, clientePor)]
    .sort((a, b) => (a.nivel === "alta" ? 0 : 1) - (b.nivel === "alta" ? 0 : 1));
  const casasVivas = (casas?.casas || []).filter((c) => !["entregada", "desistida"].includes(c.estado)).length;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ color: C.blue, margin: "0 0 4px", fontWeight: 800 }}>🏗️ Obras externas</h2>
        <span style={{ color: C.muted, fontSize: 12 }}>Construcción para terceros · contrata SYD Inversiones</span>
      </div>
      <div style={{ marginTop: 10 }}>
        <SubTabs tabs={[["panel", "📊 Panel"], ["cotizaciones", `🧾 Cotizaciones${enviadas.length ? ` (${enviadas.length})` : ""}`], ["obras", `🏗️ Obras (${activas.length})`], ["casas", `🏠 Mi Casa con SYD${casasVivas ? ` (${casasVivas})` : ""}`], ["catalogo", "💲 Lista de precios"], ["clientes", `👤 Clientes (${clientes.length})`]]}
          activo={tab} onChange={(t) => { setTab(t); if (t !== "obras") setObraAbierta(null); }} />
      </div>
      {r?.incompleto && <div style={{ background: C.warn + "14", border: `1px solid ${C.warn}`, borderRadius: 10, padding: "8px 12px", fontSize: 12.5, marginBottom: 10 }}>⚠️ Algunos datos de las obras no cargaron: los totales y alertas pueden estar incompletos. <button onClick={cargar} style={{ marginLeft: 6, cursor: "pointer" }}>Reintentar</button></div>}
      {!r ? <div style={{ color: C.muted }}>Cargando...</div> : <>
        {tab === "panel" && (
          <div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
              <Kpi label="Cotizaciones esperando respuesta" valor={enviadas.length} color={C.warn} />
              <Kpi label="Obras activas" valor={activas.length} sub={$(activas.reduce((s, x) => s + x.fin.contrato, 0))} />
              <Kpi label="Por cobrar (contrato − actas)" valor={$(activas.reduce((s, x) => s + x.fin.porCobrar, 0))} color={C.blueMid} />
              <Kpi label="Actas sin pagar" valor={$(activas.reduce((s, x) => s + x.fin.cobradoSinPagar, 0))} color={C.warn} />
              <Kpi label="Utilidad presupuestada" valor={$(activas.reduce((s, x) => s + x.fin.utilidadPresupuestada, 0))} color={C.green} />
            </div>
            <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
              <div style={{ color: C.blue, fontWeight: 800, marginBottom: 8 }}>Alertas de las obras y de Mi Casa con SYD</div>
              <Alertas alertas={alertas} max={15} vacio={activas.length ? "Todo en orden" : "No hay obras activas"} />
            </div>
            {enviadas.length > 0 && (
              <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16, marginBottom: 14 }}>
                <div style={{ color: C.blue, fontWeight: 800, marginBottom: 8 }}>Cotizaciones para hacerles seguimiento</div>
                {enviadas.map((c) => {
                  const dias = c.enviada_at ? Math.floor((Date.now() - new Date(c.enviada_at)) / 86400000) : 0;
                  return <div key={c.id} onClick={() => setTab("cotizaciones")} style={{ fontSize: 13, padding: "4px 0", cursor: "pointer", color: dias > 7 ? C.warn : C.text }}>{numeroCot(c)} · {c.titulo} · {clientePor[c.cliente_id] || "sin cliente"} — enviada hace {dias} día{dias === 1 ? "" : "s"}{dias > 7 ? " · llámalo" : ""}</div>;
                })}
              </div>
            )}
            <div style={{ display: "grid", gap: 8 }}>{activas.map((x) => <TarjetaObra key={x.obra.id} x={x} cliente={clientePor[x.obra.cliente_id]} onClick={() => irObra(x.obra.id)} />)}</div>
            {!activas.length && !enviadas.length && (
              <div style={{ background: C.bgCard2, borderRadius: 12, padding: 16, fontSize: 13.5, lineHeight: 1.6 }}>
                <b>Cómo funciona:</b><br />
                1. En <b>Lista de precios</b> están las actividades con su costo de mano de obra y materiales (hoy con precios de ejemplo).<br />
                2. En <b>Cotizaciones</b> haces una pre-cotización rápida o una formal, con AIU o precio final, y descargas el PDF.<br />
                3. Cuando el cliente acepta, la marcas como ganada y con un botón se crea la <b>obra</b>, con su presupuesto listo.<br />
                4. En la obra se lleva el diario, el cronograma, los pedidos, los gastos, los subcontratistas, las actas de cobro y lo demás.
              </div>
            )}
          </div>
        )}
        {tab === "cotizaciones" && <Cotizaciones usuario={usuario} onIrObra={(id) => { cargar(); irObra(id); }} />}
        {tab === "obras" && (obraAbierta
          ? <ObraDetalle obraId={obraAbierta} usuario={usuario} usuarios={usuarios} onVolver={() => { setObraAbierta(null); cargar(); }} onCambio={cargar} />
          : <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
                <div style={{ color: C.muted, fontSize: 12.5 }}>Las obras se crean desde una cotización ganada.</div>
                <label style={{ fontSize: 12, color: C.muted, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={verTerminadas} onChange={(e) => setVerTerminadas(e.target.checked)} /> Ver terminadas</label>
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                {(verTerminadas ? filas : activas).map((x) => <TarjetaObra key={x.obra.id} x={x} cliente={clientePor[x.obra.cliente_id]} onClick={() => setObraAbierta(x.obra.id)} />)}
              </div>
              {!(verTerminadas ? filas : activas).length && <div style={{ color: C.muted, fontSize: 13 }}>No hay obras todavía. Gana una cotización y créala desde ahí.</div>}
            </div>)}
        {tab === "casas" && <MiCasa usuario={usuario} onIrObra={(id) => { cargar(); irObra(id); }} onCambio={() => loadCasas().then(setCasas)} />}
        {tab === "catalogo" && <Catalogo />}
        {tab === "clientes" && (
          <Registros titulo="Clientes" ayuda="Datos de cada cliente. Sus cotizaciones y obras se ven abajo de su nombre."
            campos={CAMPOS_CLIENTE} nuevo={{ nombre: "" }} filas={clientes}
            columnas={[
              { label: "Cliente", v: (f) => <>{f.nombre}<div style={{ color: C.muted, fontSize: 11 }}>{[f.nit, f.ciudad].filter(Boolean).join(" · ")}</div></> },
              { label: "Contacto", v: (f) => <>{f.contacto}<div style={{ color: C.muted, fontSize: 11 }}>{[f.telefono, f.email].filter(Boolean).join(" · ")}</div></> },
              { label: "Cotizaciones", v: (f) => { const cs = cots.filter((c) => c.cliente_id === f.id && c.estado !== "reemplazada"); return cs.length ? cs.map((c) => numeroCot(c)).join(", ") : "—"; } },
              { label: "Obras", v: (f) => filas.filter((x) => x.obra.cliente_id === f.id).map((x) => <div key={x.obra.id} style={{ fontSize: 11.5 }}>{x.obra.nombre}: contrato {$(x.fin.contrato)} · pagado {$(x.fin.pagado)} · <b>saldo {$(x.fin.contrato - x.fin.pagado)}</b></div>) },
            ]}
            onGuardar={async (f) => { const g = await guardar("oe_clientes", f); if (g) cargar(); return !!g; }}
            onBorrar={async (id) => { if (await borrar("oe_clientes", id)) cargar(); }} />
        )}
      </>}
    </div>
  );
}
