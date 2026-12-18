import { useState, useEffect, useMemo } from "react";
import { supabase } from "./supabase.js";
import { C, PROJECTS } from "./lib/constants.js";
import { getMondayStr, exportarJSON, puedeGestionar } from "./lib/helpers.js";
import { loadReports, saveReport, deleteReport, loadDestinatarios, saveDestinatarios, loadUsuarios, loadAllPresupuestoProyecto, cambiarMiPin, loadCuentasCobro, shapeUsuario } from "./lib/api.js";
import { enviarADrive } from "./lib/pdf.js";
import { SydLogo, ConfirmModal, DestinatariosManager, CambiarPinModal, MiCorreoModal } from "./components/ui.jsx";
import { CoordForm } from "./components/CoordForm.jsx";
import { IngForm } from "./components/IngForm.jsx";
import { ReportDetail } from "./components/ReportDetail.jsx";
import { ReportsTable } from "./components/ReportsTable.jsx";
import { Dashboard } from "./components/Dashboard.jsx";
import { ResumenAyer } from "./components/ResumenAyer.jsx";
import { ConsultasPanel } from "./components/ConsultasPanel.jsx";
import { LoginScreen } from "./components/LoginScreen.jsx";
import { PanelAdmin } from "./components/PanelAdmin.jsx";
import { CuentasCobro } from "./components/CuentasCobro.jsx";
import { PlanSemanal } from "./components/PlanSemanal.jsx";
import { Presupuestos } from "./components/Presupuestos.jsx";
import { MiCaja } from "./components/MiCaja.jsx";
import { NovedadesNomina } from "./components/NovedadesNomina.jsx";
import { Mensajes } from "./components/Mensajes.jsx";
import { apiMensajes } from "./lib/mensajes.js";
import { ActualizarDatos } from "./components/ActualizarDatos.jsx";
import { sincronizarIngenieros } from "./lib/cajas.js";
import { ObrasExternas, ResumenObrasExternas } from "./components/obras/ObrasExternas.jsx";
import { ItaiEquipos } from "./components/ItaiEquipos.jsx";
import { miAccesoItai } from "./lib/itaiApi.js";
import { useEsCelular, armarSecciones, sinEmoji, MenuSeccion, BarraVolver, BarraSecciones, BarraLateral } from "./components/NavCelular.jsx";

// ── APP ───────────────────────────────────────────────────────────────────────
export default function App(){
  const [usuario,setUsuario]=useState(null);
  const [usuarios,setUsuarios]=useState([]);
  const [tab,setTab]=useState("dashboard");
  const [directivoForm,setDirectivoForm]=useState("coord");
  const [reports,setReports]=useState([]);
  const [noLeidos,setNoLeidos]=useState(0);
  // ITAI Equipos (17-dic): solo Miguel, Iván y Felipe (tabla itai_miembros).
  const [accesoItai,setAccesoItai]=useState(null);
  useEffect(()=>{ setAccesoItai(null); if(usuario) miAccesoItai(usuario.id).then(setAccesoItai); },[usuario?.id]);
  // Datos de contacto (2026-11-18): undefined = revisando, null = completos, objeto = falta algo.
  const [datosContacto,setDatosContacto]=useState(undefined);
  const revisarDatosContacto=()=>apiMensajes.datosPendientes()
    .then(d=>setDatosContacto(d&&(d.falta_telefono||d.falta_email)?d:null))
    .catch(()=>setDatosContacto(null));
  useEffect(()=>{ setDatosContacto(undefined); if(usuario) revisarDatosContacto(); },[usuario?.id]);
  useEffect(()=>{
    if(!usuario) return;
    const contar=()=>apiMensajes.noLeidos().then(n=>setNoLeidos(Number(n)||0)).catch(()=>{});
    contar();
    const t=setInterval(contar,60000);
    return ()=>clearInterval(t);
  },[usuario?.id]);
  const [selected,setSelected]=useState(null);
  const [editingReport,setEditingReport]=useState(null);
  const [deletingReport,setDeletingReport]=useState(null);
  const [success,setSuccess]=useState(null);
  const [loading,setLoading]=useState(true);
  const [usuariosError,setUsuariosError]=useState(false);
  const [destinatarios,setDestinatarios]=useState({});
  const [showDest,setShowDest]=useState(false);
  const [destProject,setDestProject]=useState(PROJECTS[0]);
  const [localOrfanos,setLocalOrfanos]=useState([]);
  const [importando,setImportando]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [presupuestos,setPresupuestos]=useState([]);
  const [cuentasCobro,setCuentasCobro]=useState([]);
  const [showCambiarPin,setShowCambiarPin]=useState(false);
  const [showMiCorreo,setShowMiCorreo]=useState(false);
  // true solo si entró con su PIN en esta carga: ese clic habilita la voz del
  // navegador; tras un recargar con sesión guardada queda el botón ▶️.
  const [recienEntro,setRecienEntro]=useState(false);
  // Celular (4-dic, opción A como en SYD Gestión): barra de secciones abajo;
  // vistaMenu=true muestra la lista de la sección, false la pantalla.
  const esCelular=useEsCelular();
  const [vistaMenu,setVistaMenu]=useState(false);
  const [seccionSel,setSeccionSel]=useState(null);

  // Un Coordinador solo puede tener UN informe "en proceso" a la vez — si
  // dejó un borrador de una semana anterior sin enviar, hay que resolverlo
  // (enviarlo o descartarlo) antes de dejarlo abrir uno nuevo. Si el
  // borrador es de la semana actual, se retoma automáticamente como siempre.
  // Ingeniero coordinador (ej. Rafael, Iván): un solo usuario que llena los dos informes.
  const ingCoord = !!usuario?.ingenieroCoordinador;
  const esCoordinador = usuario?.rol==="Coordinador" || ingCoord;
  const borradorActivo=useMemo(()=>{
    if(!usuario||!esCoordinador) return null;
    const propios=reports.filter(r=>r.role==="Coordinador"&&r.coordinadorId===usuario.id&&r.estado==="borrador");
    if(!propios.length) return null;
    return [...propios].sort((a,b)=>a.semana.localeCompare(b.semana))[0];
  },[reports,usuario]);
  const semanaActualStr=getMondayStr();
  const borradorAtrasado = borradorActivo&&borradorActivo.semana!==semanaActualStr ? borradorActivo : null;
  const borradorSemana = borradorActivo&&borradorActivo.semana===semanaActualStr ? borradorActivo : null;

  const yaEnviadoEstaSemana=useMemo(()=>{
    if(!usuario||!esCoordinador) return false;
    const semana=getMondayStr();
    return reports.some(r=>r.role==="Coordinador"&&r.coordinadorId===usuario.id&&r.semana===semana&&r.estado==="enviado");
  },[reports,usuario]);

  const cargarTodo=async()=>{
    setLoading(true);
    setLoadError(false);
    setUsuariosError(false);
    const [r,d,u0,pres,cc] = await Promise.all([loadReports(), loadDestinatarios(), loadUsuarios(), loadAllPresupuestoProyecto(), loadCuentasCobro()]);
    // loadUsuarios devuelve null ante un corte de red (distinto de "no hay
    // usuarios"); se reintenta una vez antes de mostrar error, para no
    // bloquear el login por un hueco de señal momentáneo.
    const u = u0===null ? await loadUsuarios() : u0;
    if(u===null) setUsuariosError(true);
    // Siempre restaurar usuarios y sesión aunque los informes fallen
    setDestinatarios(d); if(u!==null) setUsuarios(u); setPresupuestos(pres||[]); setCuentasCobro(cc||[]);
    const { data:{ session } } = await supabase.auth.getSession();
    if(session && u!==null){
      const v=u.find(x=>x.id===session.user.id&&x.activo);
      if(v){
        setUsuario(shapeUsuario(v));
        // Sesión restaurada al abrir la app: pestaña inicial según el rol
        // (antes todos caían en el Dashboard del Directivo).
        if(!usuario) setTab(v.rol==="Directivo"?"dashboard":"nuevo");
      }
    }
    if(r===null){
      setLoadError(true);
      setLoading(false);
      return;
    }
    setReports(r);
    // Detectar informes locales (pre-Supabase) que no están en la BD
    try{
      const local = JSON.parse(localStorage.getItem("syd-reports")||"[]");
      if(local.length>0){
        const enBD = new Set(r.map(x=>String(x.id)));
        const huerfanos = local.filter(x=>!enBD.has(String(x.id)));
        if(huerfanos.length>0) setLocalOrfanos(huerfanos);
      }
    }catch(e){}
    setLoading(false);
  };

  useEffect(()=>{ cargarTodo(); },[]);

  const recuperarLocales=async()=>{
    setImportando(true);
    const recuperados=[];
    for(const r of localOrfanos){
      const ok = await saveReport(r, false);
      if(ok) recuperados.push(r);
    }
    if(recuperados.length>0){
      setReports(prev=>[...prev,...recuperados].sort((a,b)=>a.id-b.id));
      setLocalOrfanos([]);
    }
    setImportando(false);
  };

  // Devuelve true solo si el informe quedó guardado en la base. Si falla, no
  // se toca la lista ni sale correo, y el formulario conserva lo escrito.
  const submit=async(r0, wasEditing)=>{
    // El PDF a Drive + correo a destinatarios sale UNA vez, al enviar. Guardar
    // borrador no manda nada; corregir un informe ya enviado manda un solo
    // correo marcado "[Corrección]". (Antes cada guardado mandaba el correo.)
    const anterior = reports.find(x=>x.id===r0.id);
    // Si el informe ya está en la lista (p. ej. el formulario ya lo guardó una
    // vez), se actualiza en vez de insertar otro.
    const esEdicion = !!wasEditing || !!anterior;
    const yaEnviado = !!(anterior?.correoEnviadoAt || (esEdicion && anterior?.estado!=="borrador"));
    const motivo = r0.estado==="borrador" ? null : !yaEnviado ? "nuevo" : esEdicion ? "correccion" : null;
    const r = motivo ? {...r0, correoEnviadoAt:new Date().toISOString()} : {...r0, correoEnviadoAt: anterior?.correoEnviadoAt || r0.correoEnviadoAt};
    const ok = await saveReport(r, esEdicion);
    if(!ok){
      alert("⚠️ No se pudo guardar el informe en la base de datos (sin conexión o sin permiso). No se envió ningún correo. Tus datos siguen en el formulario: revisa la conexión e intenta de nuevo.");
      return false;
    }
    setReports(prev=>prev.some(x=>x.id===r.id) ? prev.map(x=>x.id===r.id?r:x) : [...prev,r]);
    const dest = destinatarios[r.project]||[];
    const driveOk = motivo ? await enviarADrive(r, dest, motivo) : true;
    setSuccess({report:r, dest, saveError:false, driveOk, wasEditing:esEdicion, motivo});
    setEditingReport(null);
    setTimeout(()=>{ setSuccess(null); setTab("informes"); },6000);
    return true;
  };

  const saveDest=async(project,emails)=>{
    const updated={...destinatarios,[project]:emails};
    setDestinatarios(updated);
    const ok = await saveDestinatarios(project, emails);
    if(!ok){ alert("⚠️ No se pudieron guardar los destinatarios. Intenta de nuevo."); }
  };

  const startEdit=(r)=>{
    if(!puedeGestionar(r,usuario)) return;
    setEditingReport(r);
    setTab("nuevo");
    setSelected(null);
    if(usuario.rol==="Directivo"||ingCoord) setDirectivoForm(r.role==="Ingeniero"?"ing":"coord");
  };
  const cancelEdit=()=>setEditingReport(null);

  const confirmDelete=async()=>{
    const borrar=deletingReport;
    if(!puedeGestionar(borrar,usuario)){ setDeletingReport(null); return; }
    const ok = await deleteReport(borrar.id);
    setDeletingReport(null);
    if(!ok){ alert("⚠️ No se pudo eliminar el informe (sin conexión o sin permiso). No se borró nada."); return; }
    setReports(prev=>prev.filter(r=>r.id!==borrar.id));
    if(selected?.id===borrar.id) setSelected(null);
  };

  // Cajas menores: al entrar un Directivo se manda la lista de ingenieros a
  // SYD Gestión, para que Tesorería pueda escoger el responsable de cada caja.
  useEffect(()=>{
    if(usuario?.rol==="Directivo") sincronizarIngenieros();
  },[usuario?.id]);

  if(loading) return (
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center"}}>
      <div style={{color:C.muted}}>Cargando...</div>
    </div>
  );

  if(!usuario) return (
    <LoginScreen usuarios={usuarios} loadFailed={usuariosError} onRetry={cargarTodo} onLogin={u=>{
      setUsuario(u);
      setRecienEntro(true);
      setTab(u.rol==="Directivo"?"dashboard":"nuevo");
      cargarTodo();
    }}/>
  );

  // Si le falta el celular o un correo real, no puede usar la app hasta actualizarlos.
  if(datosContacto===undefined) return <div style={{minHeight:"100vh",background:C.bg}}/>;
  if(datosContacto) return (
    <ActualizarDatos usuario={usuario} datos={datosContacto} onListo={revisarDatosContacto}
      onSalir={async()=>{await supabase.auth.signOut();setUsuario(null);}}/>
  );

  // Un Directivo con proyecto_asignado (ej. cuenta de cliente/externo limitada
  // a un solo proyecto) no ve "Equipo" — esa pestaña administra el personal de
  // TODA la empresa, no datos de un proyecto puntual.
  const proyectosVisibles = usuario.proyectoAsignado || PROJECTS;
  const muestraCoord = usuario.rol==="Coordinador" || (ingCoord&&directivoForm==="coord");
  const muestraIng = usuario.rol==="Ingeniero" && (!ingCoord||directivoForm==="ing");
  // Mensajes internos (2026-11-10): para todos, con los no leídos en la pestaña.
  const tabMensajes = {id:"mensajes",label:noLeidos>0?`💬 Mensajes (${noLeidos})`:"💬 Mensajes"};
  const tabs = [...(usuario.rol==="Directivo"
    ? [{id:"dashboard",label:"📊 Dashboard"},{id:"nuevo",label:"📝 Nuevo Informe"},{id:"plan",label:"🗓️ Plan semanal"},{id:"presupuestos",label:"📐 Presupuestos"},...(usuario.proyectoAsignado?[]:[{id:"obras",label:"🏗️ Obras externas"}]),{id:"informes",label:"📁 Informes"},{id:"consultas",label:"🔍 Consultas"},{id:"pagos",label:"💳 Pagos"},{id:"destinatarios",label:"📧 Destinatarios"},...(usuario.proyectoAsignado?[]:[{id:"equipo",label:"👥 Equipo"}])]
    : usuario.rol==="Ingeniero"
    ? [{id:"nuevo",label:"📝 Nuevo Informe"},{id:"plan",label:"🗓️ Plan semanal"},{id:"presupuestos",label:"📐 Presupuestos"},{id:"obras",label:"🏗️ Obras externas"},{id:"informes",label:"📁 Ver Informes"},{id:"consultas",label:"🔍 Consultas"},{id:"pagos",label:"💳 Pagos"},{id:"caja",label:"💵 Mi caja"},{id:"nomina",label:"👷 Novedades de nómina"}]
    : [{id:"nuevo",label:"📝 Nuevo Informe"},{id:"informes",label:"📁 Ver Informes"}]), ...(accesoItai?[{id:"itai",label:"🚜 ITAI Equipos"}]:[]), tabMensajes];
  const irATab=(id)=>{setTab(id);setSelected(null);if(id!=="nuevo")setEditingReport(null);setVistaMenu(false);window.scrollTo(0,0);};
  const salir=async()=>{await supabase.auth.signOut();setUsuario(null);};
  const secciones=armarSecciones(tabs);
  // Puede no estar en ninguna (p. ej. una pestaña que no es de su rol).
  const seccionDelTab=secciones.find(s=>s.tabs.some(t=>t.id===tab));
  const seccionActiva=seccionDelTab||secciones[0];
  const seccionMenu=secciones.find(s=>s.id===seccionSel)||seccionActiva;
  const seccionMensajes=secciones.find(s=>s.tabs.some(t=>t.id==="mensajes"));
  const tieneLista=s=>s.id==="mas"||s.tabs.length>1;

  return (
    <div style={{minHeight:"100vh",background:C.bg,color:C.text}}>
      <div style={{background:C.bgCard,borderBottom:`1px solid ${C.border}`,padding:esCelular?"calc(8px + env(safe-area-inset-top)) 14px 8px":"10px 24px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,boxShadow:"0 1px 6px #1b3a6b0e"}}>
        <SydLogo size={esCelular?24:30}/>
        <div style={{display:"flex",alignItems:"center",gap:12,minWidth:0}}>
          <div style={{textAlign:"right",minWidth:0}}>
            <div style={{color:C.text,fontSize:13,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{usuario.nombre}</div>
            <div style={{color:C.muted,fontSize:11}}>{usuario.rol}</div>
          </div>
          {!esCelular&&<>
          <button onClick={()=>setShowMiCorreo(true)} style={{background:"none",border:`1px solid ${C.border}`,color:C.muted,borderRadius:8,padding:"4px 12px",cursor:"pointer",fontSize:12}}>✉️ Mi correo</button>
          <button onClick={()=>setShowCambiarPin(true)} style={{background:"none",border:`1px solid ${C.border}`,color:C.muted,borderRadius:8,padding:"4px 12px",cursor:"pointer",fontSize:12}}>🔑 Cambiar mi código</button>
          <button onClick={salir} style={{background:"none",border:`1px solid ${C.border}`,color:C.muted,borderRadius:8,padding:"4px 12px",cursor:"pointer",fontSize:12}}>Salir</button>
          </>}
        </div>
      </div>
      {esCelular ? (!vistaMenu&&(
        <BarraVolver
          atras={seccionDelTab&&tieneLista(seccionDelTab)?seccionDelTab.nombre:null}
          titulo={sinEmoji(tabs.find(t=>t.id===tab)?.label)||(tab==="dashboard"?"Dashboard":"")}
          onVolver={()=>{setSeccionSel(seccionActiva.id);setVistaMenu(true);window.scrollTo(0,0);}}
        />
      )) : null}
      {/* Computador (4-dic, opción A): barra lateral estilo Mac con las mismas
          secciones del celular; el contenido usa el ancho que sobra. */}
      <div style={esCelular?undefined:{display:"flex",alignItems:"flex-start"}}>
      {!esCelular&&<BarraLateral secciones={secciones} tabActivo={tab} onElegir={irATab}/>}
      <div className={esCelular?"main-celular":undefined} style={esCelular?{padding:"14px 12px calc(84px + env(safe-area-inset-bottom))",maxWidth:980,margin:"0 auto"}:{padding:"24px 28px",maxWidth:1280,margin:"0 auto",flex:1,minWidth:0}}>
        {esCelular&&vistaMenu&&(
          <MenuSeccion seccion={seccionMenu} tabActivo={tab} onElegir={irATab}
            cuenta={seccionMenu.id==="mas"?[
              {texto:"Mi correo",onClick:()=>setShowMiCorreo(true)},
              {texto:"Cambiar mi código",onClick:()=>setShowCambiarPin(true)},
              {texto:"Salir",peligro:true,onClick:salir}
            ]:null}/>
        )}
        <div style={{display:esCelular&&vistaMenu?"none":"block"}}>
        {success&&(
          <div style={{background:success.saveError?C.danger+"18":C.green+"18",border:`1px solid ${success.saveError?C.danger:C.green}`,borderRadius:10,padding:14,marginBottom:20}}>
            {success.saveError ? (
              <div style={{color:C.danger,fontWeight:600}}>
                ⚠️ El informe se está mostrando aquí, pero <b>no se pudo guardar de forma permanente</b>.
                Usa el botón "Publicar" arriba para que el guardado funcione de forma estable.
              </div>
            ) : (
              <>
                <div style={{color:C.green,fontWeight:600,marginBottom:6}}>
                  ✅ {success.wasEditing?"Cambios guardados":"Informe guardado"} correctamente
                </div>
                {!success.motivo ? (
                  <div style={{color:C.muted,fontSize:13}}>
                    {success.report.estado==="borrador"
                      ? "📝 Guardado como borrador. El PDF y el correo a los destinatarios salen cuando le des \"Enviar\"."
                      : "Este informe ya se había enviado por correo; no se volvió a mandar."}
                  </div>
                ) : (<>
                <div style={{color:C.text,fontSize:13,marginBottom:4}}>
                  ☁️ Google Drive: {success.driveOk
                    ? <span style={{color:C.green,fontWeight:600}}>✅ Copia guardada en Drive (SYD - Sistema de Gestión de Proyectos)</span>
                    : <span style={{color:C.warn}}>⚠️ No se pudo guardar en Drive ahora — usa el botón de exportar JSON como respaldo</span>
                  }
                </div>
                {success.dest.length>0?(
                  <div style={{color:C.text,fontSize:13,marginTop:6}}>
                    📧 {success.driveOk
                      ? <span style={{color:C.green,fontWeight:600}}>Se notificó por correo a:</span>
                      : <span style={{color:C.warn}}>No se pudo notificar por correo (falló el envío a Drive) a:</span>
                    } <span style={{color:C.muted,fontSize:12}}>{success.dest.join(", ")}</span>
                  </div>
                ):(
                  <div style={{color:C.warn,fontSize:13,marginTop:6}}>⚠️ Sin destinatarios configurados para {success.report.project} — nadie recibirá aviso por correo.</div>
                )}
                {success.motivo==="correccion"&&<div style={{color:C.muted,fontSize:12,marginTop:4}}>El correo salió marcado como [Corrección].</div>}
                </>)}
              </>
            )}
          </div>
        )}
        {tab==="dashboard"&&usuario.rol==="Directivo"&&<ResumenAyer reports={reports} proyectosVisibles={proyectosVisibles} usuario={usuario} autoLeer={recienEntro}/>}
        {tab==="dashboard"&&usuario.rol==="Directivo"&&!usuario.proyectoAsignado&&<ResumenObrasExternas onAbrir={()=>setTab("obras")}/>}
        {tab==="dashboard"&&usuario.rol==="Directivo"&&<Dashboard reports={reports} presupuestos={presupuestos} usuario={usuario} cuentas={cuentasCobro}/>}
      {tab==="informes"&&(
        <div>
          {loadError&&(
            <div style={{background:C.danger+"12",border:`1px solid ${C.danger}`,borderRadius:12,padding:14,marginBottom:16,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
              <div>
                <div style={{color:C.danger,fontWeight:700,fontSize:14}}>⚠️ Error al cargar los informes</div>
                <div style={{color:C.text,fontSize:13,marginTop:2}}>No se pudo conectar con la base de datos. Verifica tu internet e intenta de nuevo.</div>
              </div>
              <button onClick={cargarTodo} style={{background:C.danger,color:"#fff",border:"none",borderRadius:12,padding:"10px 20px",cursor:"pointer",fontWeight:700,fontSize:13,whiteSpace:"nowrap",boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>
                🔄 Reintentar
              </button>
            </div>
          )}
          {localOrfanos.length>0&&(
            <div style={{background:C.warn+"18",border:`1px solid ${C.warn}`,borderRadius:12,padding:16,marginBottom:20}}>
              <div style={{color:C.warn,fontWeight:700,fontSize:14,marginBottom:6}}>
                ⚠️ Se encontraron {localOrfanos.length} informe{localOrfanos.length!==1?"s":""} guardado{localOrfanos.length!==1?"s":""} en este dispositivo que no están en la base de datos compartida.
              </div>
              <div style={{color:C.text,fontSize:13,marginBottom:12}}>
                Estos informes fueron creados antes de la migración a Supabase. Haz clic en "Recuperar" para subirlos al sistema y que todos puedan verlos.
              </div>
              <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:12}}>
                {localOrfanos.map(r=>(
                  <span key={r.id} style={{background:C.warn+"22",color:C.text,borderRadius:8,padding:"4px 10px",fontSize:12}}>
                    {r.project} · {r.date} · {r.author}
                  </span>
                ))}
              </div>
              <button onClick={recuperarLocales} disabled={importando}
                style={{background:importando?C.border:C.warn,color:"#fff",border:"none",borderRadius:12,padding:"10px 20px",cursor:importando?"default":"pointer",fontWeight:700,fontSize:14,boxShadow:importando?"none":"0 1px 2px rgba(0,0,0,0.18)"}}>
                {importando?"Recuperando...":"📤 Recuperar informes en este dispositivo"}
              </button>
            </div>
          )}
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
            <h2 style={{color:C.blue,margin:0,fontWeight:800}}>Informes</h2>
            {reports.length>0&&(
              <button onClick={()=>exportarJSON(reports)}
                style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:"10px 18px",cursor:"pointer",fontWeight:600,fontSize:13,display:"flex",alignItems:"center",gap:8,boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>
                📥 Exportar respaldo completo
              </button>
            )}
          </div>
          <ReportsTable reports={reports} onSelect={setSelected} onEdit={startEdit} onDelete={setDeletingReport} usuario={usuario} destinatarios={destinatarios}/>
        </div>
      )}
        {tab==="presupuestos"&&(usuario.rol==="Directivo"||usuario.rol==="Ingeniero")&&<Presupuestos usuario={usuario} cuentas={cuentasCobro} reports={reports} onRefreshCuentas={async()=>setCuentasCobro(await loadCuentasCobro())}/>}
        {tab==="obras"&&(usuario.rol==="Directivo"||usuario.rol==="Ingeniero")&&!usuario.proyectoAsignado&&<ObrasExternas usuario={usuario} usuarios={usuarios}/>}
        {tab==="itai"&&accesoItai&&<ItaiEquipos usuario={usuario} acceso={accesoItai}/>}
        {tab==="plan"&&(usuario.rol==="Directivo"||usuario.rol==="Ingeniero")&&<PlanSemanal reports={reports} usuario={usuario}/>}
        {tab==="nuevo"&&usuario.rol==="Ingeniero"&&!editingReport&&<ResumenAyer reports={reports} proyectosVisibles={usuario.proyectosACargo||proyectosVisibles} usuario={usuario} autoLeer={recienEntro}/>}
        {tab==="nuevo"&&ingCoord&&!editingReport&&(
          <div style={{display:"flex",gap:10,marginBottom:20}}>
            <button onClick={()=>setDirectivoForm("coord")} style={{flex:1,background:directivoForm==="coord"?C.green:C.bgCard2,color:directivoForm==="coord"?"#fff":C.muted,border:`2px solid ${directivoForm==="coord"?C.green:C.border}`,borderRadius:10,padding:"11px 0",cursor:"pointer",fontWeight:700,fontSize:14}}>📋 Informe semanal (diario de obra)</button>
            <button onClick={()=>setDirectivoForm("ing")} style={{flex:1,background:directivoForm==="ing"?C.blue:C.bgCard2,color:directivoForm==="ing"?"#fff":C.muted,border:`2px solid ${directivoForm==="ing"?C.blue:C.border}`,borderRadius:10,padding:"11px 0",cursor:"pointer",fontWeight:700,fontSize:14}}>🏗️ Informe mensual de Ingeniero</button>
          </div>
        )}
        {tab==="nuevo"&&muestraCoord&&!editingReport&&borradorAtrasado&&(
          <div style={{background:C.danger+"12",border:`1px solid ${C.danger}`,borderRadius:10,padding:"14px 16px",marginBottom:16}}>
            <div style={{color:C.danger,fontWeight:700,fontSize:13,marginBottom:10}}>⚠️ Tienes un informe de la semana del {borradorAtrasado.semana} sin enviar. Debes enviarlo (aunque sea tarde) o descartarlo antes de crear uno nuevo.</div>
            <div style={{display:"flex",gap:10}}>
              <button onClick={()=>setEditingReport(borradorAtrasado)} style={{background:C.blue,color:"#fff",fontWeight:700,border:"none",borderRadius:12,padding:"9px 16px",fontSize:13,cursor:"pointer",boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>Continuar y enviar ese</button>
              <button onClick={()=>setDeletingReport(borradorAtrasado)} style={{background:"none",color:C.danger,fontWeight:700,border:`1px solid ${C.danger}`,borderRadius:8,padding:"9px 16px",fontSize:13,cursor:"pointer"}}>Descartar ese informe</button>
            </div>
          </div>
        )}
        {tab==="nuevo"&&muestraCoord&&!editingReport&&!borradorSemana&&!borradorAtrasado&&(
          yaEnviadoEstaSemana
            ? <div style={{background:C.green+"18",border:`1px solid ${C.green}`,borderRadius:10,padding:"10px 14px",marginBottom:16,color:C.green,fontWeight:600,fontSize:13}}>✅ Ya enviaste el informe de esta semana. Si necesitas corregir algo, hazlo desde "Ver Informes".</div>
            : <div style={{background:C.warn+"18",border:`1px solid ${C.warn}`,borderRadius:10,padding:"10px 14px",marginBottom:16,color:C.warn,fontWeight:600,fontSize:13}}>📌 Recordatorio: aún no envías el informe semanal. No olvides enviarlo antes de que termine la semana.</div>
        )}
        {tab==="nuevo"&&muestraCoord&&(!borradorAtrasado||editingReport)&&<CoordForm onSubmit={submit} editingReport={editingReport||borradorSemana} onCancelEdit={editingReport?cancelEdit:null} usuario={usuario}/>}
        {tab==="nuevo"&&muestraIng&&<IngForm onSubmit={submit} editingReport={editingReport} onCancelEdit={cancelEdit} usuario={usuario} reports={reports}/>}
        {tab==="nuevo"&&usuario.rol==="Directivo"&&(
          <div>
            {!editingReport&&(
              <div style={{display:"flex",gap:10,marginBottom:20}}>
                <button onClick={()=>setDirectivoForm("coord")}
                  style={{flex:1,background:directivoForm==="coord"?C.green:C.bgCard2,color:directivoForm==="coord"?"#fff":C.muted,border:`2px solid ${directivoForm==="coord"?C.green:C.border}`,borderRadius:10,padding:"11px 0",cursor:"pointer",fontWeight:700,fontSize:14,transition:"all .15s"}}>
                  📋 Informe Coordinador
                </button>
                <button onClick={()=>setDirectivoForm("ing")}
                  style={{flex:1,background:directivoForm==="ing"?C.blue:C.bgCard2,color:directivoForm==="ing"?"#fff":C.muted,border:`2px solid ${directivoForm==="ing"?C.blue:C.border}`,borderRadius:10,padding:"11px 0",cursor:"pointer",fontWeight:700,fontSize:14,transition:"all .15s"}}>
                  🏗️ Informe Ingeniero
                </button>
              </div>
            )}
            {directivoForm==="coord"&&<CoordForm onSubmit={submit} editingReport={editingReport} onCancelEdit={cancelEdit} usuario={usuario}/>}
            {directivoForm==="ing"&&<IngForm onSubmit={submit} editingReport={editingReport} onCancelEdit={cancelEdit} usuario={usuario} reports={reports}/>}
          </div>
        )}
        {tab==="consultas"&&(usuario.rol==="Directivo"||usuario.rol==="Ingeniero")&&<ConsultasPanel reports={reports} usuario={usuario} presupuestos={presupuestos}/>}
        {tab==="pagos"&&(usuario.rol==="Directivo"||usuario.rol==="Ingeniero")&&(
          <CuentasCobro cuentas={cuentasCobro} usuario={usuario} onRefresh={async()=>setCuentasCobro(await loadCuentasCobro())}/>
        )}
        {tab==="caja"&&usuario.rol==="Ingeniero"&&<MiCaja/>}
        {tab==="nomina"&&usuario.rol==="Ingeniero"&&<NovedadesNomina/>}
        {tab==="mensajes"&&<Mensajes api={apiMensajes} alCambiarNoLeidos={setNoLeidos}/>}
        {tab==="equipo"&&usuario.rol==="Directivo"&&!usuario.proyectoAsignado&&<PanelAdmin usuarios={usuarios} onUsuariosChange={setUsuarios} usuario={usuario}/>}
        {tab==="destinatarios"&&usuario.rol==="Directivo"&&(
          <div>
            <h2 style={{color:C.blue,marginBottom:20,fontWeight:800}}>Destinatarios por Proyecto</h2>
            <div style={{display:"grid",gap:10}}>
              {!usuario.proyectoAsignado&&(
                <div onClick={()=>{setDestProject("_contabilidad");setShowDest(true);}}
                  style={{background:C.bgCard,border:`1px solid ${C.blueMid}`,borderRadius:12,padding:16,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <div>
                    <div style={{color:C.blueMid,fontWeight:700}}>📧 Contabilidad (Aprobación de Pagos)</div>
                    <div style={{color:C.muted,fontSize:12,marginTop:4}}>
                      {(destinatarios["_contabilidad"]||[]).length>0 ? (destinatarios["_contabilidad"]||[]).join(", ") : "Sin destinatarios"}
                    </div>
                  </div>
                  <span style={{color:C.blueMid,fontSize:13,fontWeight:600}}>Editar →</span>
                </div>
              )}
              {proyectosVisibles.map(p=>(
                <div key={p} onClick={()=>{setDestProject(p);setShowDest(true);}}
                  style={{background:C.bgCard,border:`1px solid ${C.border}`,borderRadius:12,padding:16,cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <div>
                    <div style={{color:C.blue,fontWeight:700}}>{p}</div>
                    <div style={{color:C.muted,fontSize:12,marginTop:4}}>
                      {(destinatarios[p]||[]).length>0 ? (destinatarios[p]||[]).join(", ") : "Sin destinatarios"}
                    </div>
                  </div>
                  <span style={{color:C.blueMid,fontSize:13,fontWeight:600}}>Editar →</span>
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
      </div>
      </div>
      {esCelular&&(
        <BarraSecciones secciones={secciones} activo={vistaMenu?seccionMenu.id:seccionDelTab?.id}
          avisos={seccionMensajes?{[seccionMensajes.id]:noLeidos}:{}}
          onElegir={s=>{setSeccionSel(s.id);if(tieneLista(s))setVistaMenu(true);else irATab(s.tabs[0].id);window.scrollTo(0,0);}}/>
      )}
      {selected&&(
        <>
          <div onClick={()=>setSelected(null)} style={{position:"fixed",inset:0,background:"#0007",zIndex:1000}}/>
          <div style={{position:"fixed",top:0,right:0,bottom:0,width:460,maxWidth:"92vw",background:C.bgCard,boxShadow:"-12px 0 32px #0003",zIndex:1001,overflowY:"auto",padding:20}}>
            <ReportDetail report={selected} onBack={()=>setSelected(null)} usuario={usuario} onEdit={startEdit} onDelete={setDeletingReport}/>
          </div>
        </>
      )}
      {showDest&&(
        <DestinatariosManager key={destProject} project={destProject} destinatarios={destinatarios} onSave={saveDest} onClose={()=>setShowDest(false)}/>
      )}
      {showCambiarPin&&(
        <CambiarPinModal onClose={()=>setShowCambiarPin(false)}/>
      )}
      {showMiCorreo&&(
        <MiCorreoModal usuario={usuario} onClose={()=>setShowMiCorreo(false)}/>
      )}
      {deletingReport&&(
        <ConfirmModal
          title="🗑️ Eliminar informe"
          message={`¿Seguro que quieres eliminar el informe de ${deletingReport.project} (${deletingReport.date})? Esta acción no se puede deshacer.`}
          onConfirm={confirmDelete}
          onCancel={()=>setDeletingReport(null)}
        />
      )}
    </div>
  );
}
