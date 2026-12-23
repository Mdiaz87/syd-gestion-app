import { useState, useEffect } from "react";
import { C, INP, BTN_SM, PROJECTS, PROYECTOS_SIN_OBRA } from "../lib/constants.js";
import { crearUsuario, editarUsuario, setUsuarioActivo, resetearPinDeOtro, loadContactosNotificacion, guardarContactoNotificacion, loadObligacionesInformes, guardarObligacionInforme } from "../lib/api.js";
import { Card, SectionTitle } from "./ui.jsx";

// ── PANEL ADMIN ───────────────────────────────────────────────────────────────
export function PanelAdmin({usuarios, onUsuariosChange, usuario}){
  const [editando,setEditando]=useState(null);
  const [editNombre,setEditNombre]=useState("");
  const [editRol,setEditRol]=useState("");
  const [nuevoPin,setNuevoPin]=useState(null);
  const [showAdd,setShowAdd]=useState(false);
  const [addNombre,setAddNombre]=useState("");
  const [addRol,setAddRol]=useState("Coordinador");
  const [reseteando,setReseteando]=useState(null);
  const [correos,setCorreos]=useState({});
  const [editCorreo,setEditCorreo]=useState("");
  const [obligaciones,setObligaciones]=useState([]);
  useEffect(()=>{
    loadContactosNotificacion().then(setCorreos);
    loadObligacionesInformes().then(setObligaciones);
  },[]);

  const [editIngCoord,setEditIngCoord]=useState(false);
  const [editACargo,setEditACargo]=useState([]);
  const startEdit=u=>{setEditando(u.id);setEditNombre(u.nombre);setEditRol(u.rol);setEditCorreo(correos[u.id]||"");setEditIngCoord(!!u.ingeniero_coordinador);setEditACargo(u.proyectos_a_cargo||[]);};
  const saveEdit=async u=>{
    const correo=editCorreo.trim();
    if(correo&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)){ alert("⚠️ El correo no parece válido."); return; }
    const extra={ingeniero_coordinador:editRol==="Ingeniero"&&editIngCoord,proyectos_a_cargo:editRol==="Directivo"||!editACargo.length?null:editACargo};
    const ok=await editarUsuario(u.id,editNombre,editRol,extra);
    if(ok) onUsuariosChange(usuarios.map(x=>x.id===u.id?{...x,nombre:editNombre,rol:editRol,...extra}:x));
    else alert("⚠️ No se pudieron guardar los cambios de la persona (sin conexión o sin permiso).");
    if(correo!==(correos[u.id]||"")){
      const okCorreo=await guardarContactoNotificacion(u.id,correo);
      if(okCorreo) setCorreos(c=>{const n={...c}; if(correo) n[u.id]=correo; else delete n[u.id]; return n;});
      else alert("⚠️ No se pudo guardar el correo.");
    }
    setEditando(null);
  };
  const cambiarObligacion=async(o,cambios)=>{
    const nueva={...o,...cambios};
    setObligaciones(os=>os.map(x=>x.project===o.project?nueva:x));
    const ok=await guardarObligacionInforme(o.project,{coord_semanal:nueva.coord_semanal,ing_mensual:nueva.ing_mensual,ing_mensual_desde:nueva.ing_mensual_desde||null,plan_semanal:nueva.plan_semanal,coord_responsable:nueva.coord_responsable||null,ing_responsable:nueva.ing_responsable||null});
    if(!ok){ alert("⚠️ No se pudo guardar el cambio."); setObligaciones(os=>os.map(x=>x.project===o.project?o:x)); }
  };
  const toggleActivo=async u=>{
    const ok=await setUsuarioActivo(u.id,!u.activo);
    if(ok) onUsuariosChange(usuarios.map(x=>x.id===u.id?{...x,activo:!u.activo}:x));
    else alert(`⚠️ No se pudo ${u.activo?"desactivar":"activar"} a ${u.nombre} (sin conexión o sin permiso).`);
  };
  const resetPin=async u=>{
    setReseteando(u.id);
    const pin=await resetearPinDeOtro(u.id);
    setReseteando(null);
    if(pin){ setNuevoPin({nombre:u.nombre,pin}); }
    else alert("⚠️ No se pudo resetear el código. Intenta de nuevo.");
  };
  const addUser=async()=>{
    if(!addNombre.trim()) return;
    const creado=await crearUsuario(addNombre.trim(),addRol);
    if(!creado){
      // Se deja el formulario abierto con lo escrito para reintentar.
      alert("⚠️ No se pudo crear la persona (sin conexión o sin permiso). Intenta de nuevo.");
      return;
    }
    onUsuariosChange([...usuarios,{id:creado.id,nombre:creado.nombre,rol:creado.rol,activo:true}]);
    setNuevoPin({nombre:creado.nombre,pin:creado.pin});
    setShowAdd(false); setAddNombre(""); setAddRol("Coordinador");
  };

  const selectResponsable=(o,campo,rol)=>(
    <select value={o[campo]||""} onChange={e=>cambiarObligacion(o,{[campo]:e.target.value||null})} style={{...INP,padding:"2px 6px",width:170}} title={`Responsable (${rol})`}>
      <option value="">{rol}: automático</option>
      {usuarios.filter(u=>u.activo&&u.rol===rol).sort((a,b)=>a.nombre.localeCompare(b.nombre,"es")).map(u=><option key={u.id} value={u.id}>{u.nombre}{correos[u.id]?"":" (sin correo)"}</option>)}
    </select>
  );

  const sorted=[...usuarios].sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
  const ROL_C={Directivo:C.blue,Ingeniero:C.yellow,Coordinador:C.green};

  return (
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
        <h2 style={{color:C.blue,margin:0,fontWeight:800}}>👥 Equipo</h2>
        <button onClick={()=>setShowAdd(true)} style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:"8px 18px",cursor:"pointer",fontWeight:600,fontSize:13,boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>+ Agregar persona</button>
      </div>
      <div style={{color:C.muted,fontSize:12,marginBottom:16}}>
        Cada persona cambia su propio código desde su sesión ("Cambiar mi código", arriba a la derecha).
        {usuario?.esSuperAdmin
          ? " Si alguien lo olvidó y no puede entrar, podés resetearlo vos mismo con el botón \"Resetear código\" de su fila."
          : " Si alguien lo olvidó y no puede entrar, contactá a quien administra el sistema."}
      </div>
      {nuevoPin&&(
        <div style={{background:C.green+"18",border:`1px solid ${C.green}`,borderRadius:10,padding:16,marginBottom:16}}>
          <div style={{color:C.green,fontWeight:700,marginBottom:4}}>✅ Código para <b>{nuevoPin.nombre}</b></div>
          <div style={{fontSize:14}}>Código: <b style={{fontSize:22,letterSpacing:6,color:C.blue}}>{nuevoPin.pin}</b></div>
          <div style={{color:C.muted,fontSize:12,marginTop:4}}>Anota este código — no se vuelve a mostrar igual. Al entrar con él, la persona crea su propio código de 6 números.</div>
          <button onClick={()=>setNuevoPin(null)} style={{...BTN_SM,marginTop:8}}>Entendido</button>
        </div>
      )}
      {showAdd&&(
        <Card style={{marginBottom:16,border:`1px solid ${C.blue}44`}}>
          <SectionTitle>Nueva persona</SectionTitle>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
            <div>
              <label style={{color:C.muted,fontSize:12}}>Nombre completo</label>
              <input style={INP} value={addNombre} onChange={e=>setAddNombre(e.target.value)} placeholder="Ej: Juan Pérez"/>
            </div>
            <div>
              <label style={{color:C.muted,fontSize:12}}>Rol</label>
              <select style={INP} value={addRol} onChange={e=>setAddRol(e.target.value)}>
                {["Coordinador","Ingeniero","Directivo"].map(r=><option key={r}>{r}</option>)}
              </select>
            </div>
          </div>
          <div style={{color:C.muted,fontSize:12,marginBottom:12}}>El código se genera automáticamente y se muestra una sola vez. Si alguien olvida su código más adelante, puede cambiarlo él mismo desde su sesión ("Cambiar mi código" arriba a la derecha).</div>
          <div style={{display:"flex",gap:10}}>
            <button onClick={()=>{setShowAdd(false);setAddNombre("");}} style={{...BTN_SM,flex:1,padding:10}}>Cancelar</button>
            <button onClick={addUser} disabled={!addNombre.trim()}
              style={{background:addNombre.trim()?C.blue:C.border,color:"#fff",border:"none",borderRadius:12,padding:10,flex:1,cursor:addNombre.trim()?"pointer":"not-allowed",fontWeight:600,boxShadow:addNombre.trim()?"0 1px 2px rgba(0,0,0,0.18)":"none"}}>Agregar</button>
          </div>
        </Card>
      )}
      <div style={{display:"grid",gap:8}}>
        {sorted.map(u=>(
          <div key={u.id} style={{background:C.bgCard,border:`1px solid ${C.border}`,borderRadius:12,padding:14,opacity:u.activo?1:0.55}}>
            {editando===u.id?(
              <div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
                  <input style={INP} value={editNombre} onChange={e=>setEditNombre(e.target.value)}/>
                  <select style={INP} value={editRol} onChange={e=>setEditRol(e.target.value)}>
                    {["Coordinador","Ingeniero","Directivo"].map(r=><option key={r}>{r}</option>)}
                  </select>
                </div>
                {editRol==="Ingeniero"&&(
                  <label style={{display:"flex",gap:8,alignItems:"center",fontSize:13,marginBottom:10,cursor:"pointer"}}>
                    <input type="checkbox" checked={editIngCoord} onChange={e=>setEditIngCoord(e.target.checked)}/> Ingeniero coordinador (también llena el informe semanal de obra)
                  </label>
                )}
                {editRol!=="Directivo"&&(
                  <div style={{marginBottom:10}}>
                    <label style={{color:C.muted,fontSize:12}}>Proyectos a cargo (limita sus formularios de informes)</label>
                    <div style={{display:"flex",flexWrap:"wrap",gap:"4px 12px",marginTop:4}}>
                      {PROJECTS.filter(p=>!PROYECTOS_SIN_OBRA.includes(p)).map(p=>(
                        <label key={p} style={{display:"flex",gap:5,alignItems:"center",fontSize:12,cursor:"pointer"}}>
                          <input type="checkbox" checked={editACargo.includes(p)} onChange={e=>setEditACargo(l=>e.target.checked?[...l,p]:l.filter(x=>x!==p))}/> {p}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{marginBottom:10}}>
                  <label style={{color:C.muted,fontSize:12}}>Correo para recordatorios (opcional)</label>
                  <input style={INP} type="email" value={editCorreo} onChange={e=>setEditCorreo(e.target.value)} placeholder="nombre@correo.com"/>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <button onClick={()=>setEditando(null)} style={{...BTN_SM,flex:1,padding:8}}>Cancelar</button>
                  <button onClick={()=>saveEdit(u)} style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:8,flex:1,cursor:"pointer",fontWeight:600,boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>Guardar</button>
                </div>
              </div>
            ):(
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}>
                <div>
                  <span style={{color:C.text,fontWeight:600,fontSize:14}}>{u.nombre}</span>
                  {!u.activo&&<span style={{color:C.muted,fontSize:12,marginLeft:8}}>(inactivo)</span>}
                  <div style={{color:correos[u.id]?C.muted:C.warn,fontSize:12,marginTop:2}}>{correos[u.id]?`✉️ ${correos[u.id]}`:"✉️ Sin correo para recordatorios"}</div>
                  <div style={{marginTop:4}}>
                    <span style={{background:ROL_C[u.rol]+"18",color:ROL_C[u.rol],borderRadius:20,padding:"2px 10px",fontSize:11,fontWeight:600,letterSpacing:"0.1px"}}>{u.ingeniero_coordinador?"Ingeniero coordinador":u.rol}</span>
                    {u.proyectos_a_cargo?.length>0&&<span style={{color:C.muted,fontSize:12,marginLeft:8}}>{u.proyectos_a_cargo.join(", ")}</span>}
                  </div>
                </div>
                <div style={{display:"flex",gap:6,flexShrink:0}}>
                  <button onClick={()=>startEdit(u)} style={{...BTN_SM,color:C.blueMid,borderColor:C.blueMid}}>✏️ Editar</button>
                  {usuario?.esSuperAdmin&&u.id!==usuario.id&&(
                    <button onClick={()=>resetPin(u)} disabled={reseteando===u.id} style={{...BTN_SM,color:C.warn,borderColor:C.warn}}>
                      {reseteando===u.id?"Reseteando...":"🔑 Resetear código"}
                    </button>
                  )}
                  <button onClick={()=>toggleActivo(u)} style={{...BTN_SM,color:u.activo?C.danger:C.green,borderColor:u.activo?C.danger:C.green}}>{u.activo?"Desactivar":"Activar"}</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <h3 style={{color:C.blue,margin:"28px 0 6px",fontWeight:800}}>📋 Informes obligatorios por proyecto</h3>
      <div style={{color:C.muted,fontSize:12,marginBottom:12}}>
        Solo los proyectos marcados generan recordatorios en el Dashboard y por correo (cada 2 días, 7 a.m.). El semanal de Coordinador vence el lunes a las 12 m; el mensual de Ingeniero, el día 5 del mes siguiente. "Desde" es el primer mes que se exige (para proyectos nuevos). Si no eliges responsable, el correo le llega a quien hizo el último informe de ese proyecto.
      </div>
      <div style={{display:"grid",gap:6}}>
        {obligaciones.map(o=>(
          <div key={o.project} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",background:C.bgCard,border:`1px solid ${C.border}`,borderRadius:12,padding:"10px 14px",fontSize:13}}>
            <span style={{fontWeight:600,color:C.text}}>{o.project}{o.nota&&<div style={{fontWeight:400,color:C.muted,fontSize:11}}>{o.nota}</div>}</span>
            <span style={{display:"flex",gap:16,alignItems:"center",flexWrap:"wrap"}}>
              <label style={{display:"flex",gap:6,alignItems:"center",cursor:"pointer"}}>
                <input type="checkbox" checked={o.coord_semanal} onChange={e=>cambiarObligacion(o,{coord_semanal:e.target.checked})}/> Semanal Coordinador
              </label>
              {o.coord_semanal&&selectResponsable(o,"coord_responsable","Coordinador")}
              <label style={{display:"flex",gap:6,alignItems:"center",cursor:"pointer"}}>
                <input type="checkbox" checked={o.ing_mensual} onChange={e=>cambiarObligacion(o,{ing_mensual:e.target.checked})}/> Mensual Ingeniero
              </label>
              <label style={{display:"flex",gap:6,alignItems:"center",cursor:"pointer"}}>
                <input type="checkbox" checked={!!o.plan_semanal} onChange={e=>cambiarObligacion(o,{plan_semanal:e.target.checked})}/> Plan semanal
              </label>
              {(o.ing_mensual||o.plan_semanal)&&selectResponsable(o,"ing_responsable","Ingeniero")}
              {o.ing_mensual&&(
                <label style={{display:"flex",gap:6,alignItems:"center",color:C.muted}}>
                  desde <input type="month" value={o.ing_mensual_desde||""} onChange={e=>cambiarObligacion(o,{ing_mensual_desde:e.target.value||null})} style={{...INP,padding:"2px 6px",width:150}}/>
                </label>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
