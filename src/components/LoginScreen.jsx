import { useState, useEffect } from "react";
import { C, INP } from "../lib/constants.js";
import { login } from "../lib/api.js";
import { SydLogo } from "./ui.jsx";

const formatoEspera = (segs) => {
  const m = Math.floor(segs/60), s = segs%60;
  return m>0 ? `${m} min ${s.toString().padStart(2,"0")} s` : `${s} s`;
};

// ── LOGIN ─────────────────────────────────────────────────────────────────────
export function LoginScreen({usuarios, loadFailed, onRetry, onLogin}){
  const activos = usuarios.filter(u=>u.activo);
  const nombreCount = {};
  activos.forEach(u=>{ const p=u.nombre.split(" ")[0]; nombreCount[p]=(nombreCount[p]||0)+1; });
  const label = u => nombreCount[u.nombre.split(" ")[0]]>1 ? `${u.nombre} — ${u.rol}` : u.nombre;
  const sorted = [...activos].sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
  const [selId,setSelId]=useState(()=>String(sorted[0]?.id||""));
  const [pin,setPin]=useState("");
  const [error,setError]=useState(false);
  const [errorServidor,setErrorServidor]=useState(false);
  const [verificando,setVerificando]=useState(false);
  const [bloqueoSegs,setBloqueoSegs]=useState(0);
  // PIN de 6 dígitos (23-dic): con el PIN viejo de 4, o uno puesto por otro,
  // la persona crea aquí su código nuevo antes de entrar.
  const [cambiando,setCambiando]=useState(null); // null | "corto" | "puesto"
  const [nuevoPin,setNuevoPin]=useState("");
  const [confirmaPin,setConfirmaPin]=useState("");
  const [errorNuevo,setErrorNuevo]=useState("");

  useEffect(()=>{
    if(bloqueoSegs<=0) return;
    const t = setInterval(()=>setBloqueoSegs(s=>Math.max(0,s-1)), 1000);
    return ()=>clearInterval(t);
  },[bloqueoSegs>0]);

  const pinListo = pin.length===4 || pin.length===6;
  const nuevoListo = nuevoPin.length===6 && confirmaPin.length===6;
  const reiniciar=()=>{ setError(false); setPin(""); setBloqueoSegs(0); setCambiando(null); setNuevoPin(""); setConfirmaPin(""); setErrorNuevo(""); };

  const check=async()=>{
    const profile=activos.find(u=>String(u.id)===selId);
    if(!profile) return;
    if(cambiando){
      if(nuevoPin.length!==6){ setErrorNuevo("El código nuevo debe tener 6 números."); return; }
      if(nuevoPin!==confirmaPin){ setErrorNuevo("Los dos códigos nuevos no coinciden."); return; }
    }
    setVerificando(true);
    const u=await login(profile, pin, cambiando?nuevoPin:undefined);
    setVerificando(false);
    setErrorServidor(false);
    if(u?.debeCambiarPin){ setCambiando(u.motivo||"corto"); setErrorNuevo(""); }
    else if(u?.pinNuevoInvalido){ setErrorNuevo(u.pinNuevoInvalido); setNuevoPin(""); setConfirmaPin(""); }
    else if(u?.bloqueado){ reiniciar(); setBloqueoSegs(u.segundosRestantes); }
    else if(u?.errorServidor){ setErrorServidor(true); if(!cambiando) setPin(""); }
    else if(u){ onLogin(u); }
    else{ reiniciar(); setError(true); }
  };

  const card = (
    <div style={{background:C.bgCard,borderRadius:20,padding:"40px 48px",boxShadow:"0 8px 32px #1b3a6b18",maxWidth:400,width:"100%"}}>
      <div style={{display:"flex",justifyContent:"center",marginBottom:6}}><SydLogo size={34}/></div>
      <div style={{color:C.muted,fontSize:12,letterSpacing:2,textTransform:"uppercase",textAlign:"center",marginBottom:6}}>Sistema de Gestión de Proyectos</div>
      <div style={{width:50,height:3,background:`linear-gradient(90deg,${C.blue},${C.yellow},${C.green})`,borderRadius:2,margin:"0 auto 28px"}}/>
      {activos.length===0&&loadFailed?(
        <div style={{textAlign:"center"}}>
          <div style={{fontSize:32,marginBottom:12}}>📡</div>
          <p style={{color:C.text,fontWeight:600,marginBottom:8}}>No se pudo conectar</p>
          <p style={{color:C.muted,fontSize:13,marginBottom:20}}>Revisa tu conexión a internet e intenta de nuevo.</p>
          <button onClick={onRetry} style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:"10px 24px",cursor:"pointer",fontWeight:600,fontSize:14,boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>🔄 Reintentar</button>
        </div>
      ):activos.length===0?(
        <div style={{textAlign:"center"}}>
          <div style={{fontSize:32,marginBottom:12}}>⚠️</div>
          <p style={{color:C.text,fontWeight:600,marginBottom:8}}>No hay usuarios configurados</p>
          <p style={{color:C.muted,fontSize:13,marginBottom:20}}>Ejecuta el SQL de configuración en Supabase para crear la tabla de usuarios y recarga la página.</p>
          <button onClick={()=>window.location.reload()} style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:"10px 24px",cursor:"pointer",fontWeight:600,fontSize:14,boxShadow:"0 1px 2px rgba(0,0,0,0.18)"}}>🔄 Recargar</button>
        </div>
      ):(
        <>
          <div style={{marginBottom:14}}>
            <label style={{color:C.muted,fontSize:12,display:"block",marginBottom:6}}>¿Quién eres?</label>
            <select style={{...INP,fontSize:14}} value={selId} onChange={e=>{setSelId(e.target.value);reiniciar();}}>
              {sorted.map(u=><option key={u.id} value={String(u.id)}>{label(u)}</option>)}
            </select>
          </div>
          <div style={{marginBottom:error||cambiando?8:20}}>
            <label style={{color:C.muted,fontSize:12,display:"block",marginBottom:6}}>Código personal (6 números)</label>
            <input type="password" inputMode="numeric" maxLength={6} autoFocus disabled={bloqueoSegs>0||!!cambiando}
              style={{...INP,textAlign:"center",fontSize:22,letterSpacing:6,opacity:bloqueoSegs>0||cambiando?0.6:1}}
              placeholder="••••••" value={pin}
              onChange={e=>{setPin(e.target.value.replace(/[^0-9]/g,"").slice(0,6));setError(false);}}
              onKeyDown={e=>e.key==="Enter"&&pinListo&&!verificando&&bloqueoSegs===0&&check()}/>
          </div>
          {cambiando&&(
            <div style={{marginBottom:16}}>
              <div style={{color:C.text,fontSize:13,margin:"8px 0 12px",lineHeight:1.45}}>
                {cambiando==="puesto"
                  ? "Este código te lo dio otra persona. Para entrar, crea tu propio código de 6 números."
                  : "Ahora el código es de 6 números. Para entrar, crea tu código nuevo."}
                {" "}Que no sea fácil (como 123456 o 111111).
              </div>
              <label style={{color:C.muted,fontSize:12,display:"block",marginBottom:6}}>Código nuevo (6 números)</label>
              <input type="password" inputMode="numeric" maxLength={6} autoFocus
                style={{...INP,textAlign:"center",fontSize:22,letterSpacing:6,marginBottom:10}}
                placeholder="••••••" value={nuevoPin}
                onChange={e=>{setNuevoPin(e.target.value.replace(/[^0-9]/g,"").slice(0,6));setErrorNuevo("");}}/>
              <label style={{color:C.muted,fontSize:12,display:"block",marginBottom:6}}>Repite el código nuevo</label>
              <input type="password" inputMode="numeric" maxLength={6}
                style={{...INP,textAlign:"center",fontSize:22,letterSpacing:6}}
                placeholder="••••••" value={confirmaPin}
                onChange={e=>{setConfirmaPin(e.target.value.replace(/[^0-9]/g,"").slice(0,6));setErrorNuevo("");}}
                onKeyDown={e=>e.key==="Enter"&&nuevoListo&&!verificando&&check()}/>
              {errorNuevo&&<div style={{color:C.danger,fontSize:13,textAlign:"center",marginTop:10}}>{errorNuevo}</div>}
              <button onClick={reiniciar} style={{background:"none",border:"none",color:C.muted,fontSize:12,cursor:"pointer",marginTop:8,padding:0}}>Cancelar</button>
            </div>
          )}
          {error&&<div style={{color:C.danger,fontSize:13,textAlign:"center",marginBottom:16}}>Código incorrecto. Intenta de nuevo.</div>}
          {errorServidor&&<div style={{color:C.danger,fontSize:13,textAlign:"center",marginBottom:16}}>No se pudo verificar el código en este momento (problema del servidor, no de tu código). Intenta de nuevo en un minuto.</div>}
          {bloqueoSegs>0&&<div style={{color:C.danger,fontSize:13,textAlign:"center",marginBottom:16}}>🔒 Demasiados intentos fallidos. Intenta de nuevo en {formatoEspera(bloqueoSegs)}.</div>}
          {(()=>{ const listo = cambiando ? nuevoListo&&!verificando : pinListo&&!verificando&&bloqueoSegs===0; return (
          <button onClick={check} disabled={!listo}
            style={{background:listo?C.blue:C.border,color:"#fff",fontWeight:700,border:"none",borderRadius:12,padding:13,fontSize:15,cursor:listo?"pointer":"not-allowed",width:"100%",boxShadow:listo?"0 1px 2px rgba(0,0,0,0.18)":"none"}}>
            {verificando?"Verificando...":bloqueoSegs>0?"Bloqueado temporalmente":cambiando?"Guardar código nuevo y entrar":"Entrar"}
          </button> ); })()}
        </>
      )}
    </div>
  );

  return (
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:20}}>
      {card}
    </div>
  );
}
