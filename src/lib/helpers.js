import { ITEMS_PREOP, ITEMS_OP, TRAMITES, PROJECTS, PROYECTOS_SIN_OBRA, MESES } from "./constants.js";

export const fmt = n => n ? new Intl.NumberFormat("es-CO",{style:"currency",currency:"COP",maximumFractionDigits:0}).format(+n) : "-";

// Lunes de esta semana en hora LOCAL. Antes usaba toISOString() (UTC): en
// Colombia, después de las 7 p.m. la fecha se corría al día siguiente.
// Proyectos en los que esta persona puede llenar informes.
export const proyectosDeInformes = (usuario) => {
  const base = usuario?.proyectosACargo?.length ? usuario.proyectosACargo : (usuario?.proyectoAsignado || PROJECTS);
  return base.filter(p => !PROYECTOS_SIN_OBRA.includes(p));
};

export function getMondayStr(){
  const d=new Date();
  d.setDate(d.getDate()-((d.getDay()+6)%7));
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

export function semaforo(avObra,avRec,actP,actE,presup,ejec){
  let f=[];
  if(presup&&ejec){const r=ejec/presup;f.push(r>1.05?"rojo":r>0.95?"verde":"amarillo");}
  if(actP&&actE!==undefined){const c=actE/actP;f.push(c>=0.9?"verde":c>=0.7?"amarillo":"rojo");}
  const ef=(avObra||0)-(avRec||0);
  if(ef>5)f.push("verde");else if(ef<-5)f.push("rojo");
  if(f.includes("rojo"))return"rojo";if(f.includes("amarillo"))return"amarillo";return"verde";
}

export function exportarJSON(reports){
  const fecha = hoyCO();
  const data = {
    exportado: new Date().toISOString(),
    totalInformes: reports.length,
    informes: reports
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `SYD_Informes_${fecha}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Quién puede editar/borrar/reenviar un informe. Directivo: todos, salvo que
// esté limitado a un proyecto (proyectoAsignado), en cuyo caso solo los de ese
// proyecto. Los demás: los suyos — por id de perfil cuando el informe lo tiene
// (autorId en informes nuevos, coordinadorId en los de coordinador) o, como
// antes, por nombre (informes viejos sin id).
export function puedeGestionar(report,usuario){
  if(!report||!usuario) return false;
  if(usuario.rol==="Directivo"){
    const asignados=usuario.proyectoAsignado;
    return !asignados?.length || asignados.includes(report.project);
  }
  if(report.autorId && report.autorId===usuario.id) return true;
  if(report.coordinadorId && report.coordinadorId===usuario.id) return true;
  return report.author===usuario.nombre;
}

export const emptyAct = () => ({id:Date.now()+Math.random(),actividad:"",actividadOtro:"",equipo:"",equipoOtro:"",personal:"",personalOtro:"",cantidad:"",unidad:"m³",unidadOtro:"",etapa:"Etapa 1",observaciones:""});
export const emptyDay=()=>({id:Date.now()+Math.random(),date:"",climaPrincipal:"Soleado",inicioJornada:"7:30",finJornada:"16:30",activities:[emptyAct()],novelties:"",photos:[]});
export const emptyGasto=()=>({id:Date.now()+Math.random(),proveedor:"",estado:"Aprobado",descripcion:"",valor:"",centroCosto:""});
export const emptyFrente=(nombre)=>({id:Date.now()+Math.random(),nombre:nombre||"Otro",descripcion:"",gastos:[emptyGasto()],photos:[],lotesData:null});
export const emptyFinanciero=()=>[
  ...ITEMS_PREOP.map(item=>({item,presupuesto:"",ejecutado:"",fase:"pre_operativa"})),
  ...ITEMS_OP.map(item=>({item,presupuesto:"",ejecutado:"",fase:"operativa"})),
];
export const emptyTramite=()=>TRAMITES.map(t=>({tramite:t,pct:""}));

// ── TEXTO EN HTML ─────────────────────────────────────────────────────────────
// Escapa cualquier texto del usuario antes de meterlo en HTML armado como
// string (innerHTML, document.write). Incluye comillas para que también sirva
// dentro de atributos (src="...", title="...").
export const esc = (t) => String(t ?? "")
  .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
  .replace(/"/g,"&quot;").replace(/'/g,"&#39;");

// ── FECHAS EN HORA DE COLOMBIA ────────────────────────────────────────────────
// toISOString() da la fecha UTC: en Colombia, después de las 7 p.m. ya es el
// día siguiente. Todo "hoy" de la app sale de aquí.
export const ZONA_CO = "America/Bogota";
export function hoyCO(d = new Date()){
  // en-CA da el formato AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA",{timeZone:ZONA_CO,year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
}
// Fecha y hora legible (es-CO) de un timestamp (created_at, aprobado_at...).
export function fechaHoraCO(ts, opciones){
  if(!ts) return "";
  const d = new Date(ts);
  if(isNaN(d)) return String(ts);
  return d.toLocaleString("es-CO",{timeZone:ZONA_CO,...(opciones||{})});
}
export function fechaCO(ts, opciones){
  if(!ts) return "";
  const d = new Date(ts);
  if(isNaN(d)) return String(ts);
  return d.toLocaleDateString("es-CO",{timeZone:ZONA_CO,...(opciones||{})});
}

// ── NÚMEROS ESCRITOS A MANO (formato colombiano) ──────────────────────────────
// En Colombia "." separa miles y "," decimales. Reglas:
//  - Se ignoran "$", "COP" y espacios.
//  - Con "." y "," a la vez: el último que aparece es el decimal
//    ("1.234.567,89" → 1234567.89; "1,250,000.50" → 1250000.5).
//  - Solo comas: varias = miles ("1,250,000" → 1250000); una sola = decimal
//    ("2,5" → 2.5; "1,250" → 1.25).
//  - Solo puntos: varios = miles ("1.234.567" → 1234567); uno solo seguido de
//    exactamente 3 dígitos = miles ("1.500" → 1500), salvo que empiece por 0
//    ("0.500" → 0.5); con otra cantidad de dígitos = decimal ("2.5" → 2.5).
// Devuelve null si está vacío o no es un número.
export function parseNumeroCO(entrada){
  if(typeof entrada==="number") return Number.isFinite(entrada) ? entrada : null;
  let s = String(entrada ?? "").replace(/COP/gi,"").replace(/[$\s\u00a0]/g,"");
  if(!s) return null;
  let signo = 1;
  if(s[0]==="-"){ signo=-1; s=s.slice(1); }
  if(!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return null;
  const puntos=(s.match(/\./g)||[]).length, comas=(s.match(/,/g)||[]).length;
  let entero=s, decimal="";
  const partir=(sepDecimal)=>{ const i=s.lastIndexOf(sepDecimal); entero=s.slice(0,i); decimal=s.slice(i+1); };
  if(puntos&&comas){
    const sep = s.lastIndexOf(",")>s.lastIndexOf(".") ? "," : ".";
    partir(sep);
    if(entero.includes(sep)) return null;
  } else if(comas){
    if(comas===1) partir(",");
  } else if(puntos===1){
    const [a,b]=s.split(".");
    if(!(b.length===3 && a.length>0 && !/^0+$/.test(a))) partir(".");
  }
  // Los separadores de miles que queden se quitan.
  entero=entero.replace(/[.,]/g,"");
  if(!entero&&!decimal) return null;
  const n=Number(`${entero||"0"}.${decimal||"0"}`);
  return Number.isFinite(n) ? signo*n : null;
}
// Para cantidades guardadas como texto en el formulario ("2,5", "1.500").
export const numCO = (v) => parseNumeroCO(v) ?? 0;

// ── PERIODOS DEL INFORME DE INGENIERO ─────────────────────────────────────────
// El informe de Ingeniero trae "mes" ("Diciembre 2026") y su financiero es lo
// ejecutado EN ese periodo. Para acumulados se usa una sola fuente por mes:
//  - Periodo = r.mes (o, si no tiene, el mes de r.date). Clave "AAAA-MM".
//  - Un mensual/semanal cubre su mes; un trimestral cubre su mes y los dos
//    anteriores.
//  - Si hay varios informes que cubren el mismo mes, gana el mensual (o
//    semanal) sobre el trimestral, y entre iguales el más reciente (id mayor).
//    Un informe que se cruce con meses ya tomados se descarta entero, para no
//    sumar mensual + trimestral dos veces.
const norm = (t) => String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export function periodoInforme(r){
  const partes=String(r?.mes||"").trim().split(/\s+/);
  const i=MESES.findIndex(m=>norm(m)===norm(partes[0]));
  const anio=parseInt(partes[1],10);
  if(i>=0&&Number.isFinite(anio)) return `${anio}-${String(i+1).padStart(2,"0")}`;
  if(r?.date&&/^\d{4}-\d{2}/.test(r.date)) return r.date.slice(0,7);
  return null;
}
const mesMenos=(clave,n)=>{
  const [y,m]=clave.split("-").map(Number);
  const t=y*12+(m-1)-n;
  return `${Math.floor(t/12)}-${String(t%12+1).padStart(2,"0")}`;
};
export function mesesCubiertos(r){
  const p=periodoInforme(r);
  if(!p) return [];
  return r.type==="trimestral" ? [mesMenos(p,2),mesMenos(p,1),p] : [p];
}
// Informes de Ingeniero del proyecto que cuentan para acumulados, del más
// viejo al más nuevo. excluirId: el informe que se está editando.
export function informesIngParaAcumulado(reports, project, excluirId){
  const todos=(reports||[]).filter(r=>r.role==="Ingeniero"&&r.project===project&&r.id!==excluirId&&periodoInforme(r));
  const semanales=todos.filter(r=>r.type==="semanal"), cands=todos.filter(r=>r.type!=="semanal");
  const prioridad=r=>r.type==="trimestral"?1:0;
  cands.sort((a,b)=>prioridad(a)-prioridad(b)||(+b.id||0)-(+a.id||0));
  const tomados=new Set(), elegidos=[];
  for(const r of cands){
    const meses=mesesCubiertos(r);
    if(meses.some(m=>tomados.has(m))) continue;
    meses.forEach(m=>tomados.add(m));
    elegidos.push(r);
  }
  // Los semanales se suman todos dentro de su mes, salvo que ese mes ya lo
  // cubra un mensual o trimestral.
  semanales.forEach(r=>{ if(!tomados.has(periodoInforme(r))) elegidos.push(r); });
  return elegidos.sort((a,b)=>periodoInforme(a).localeCompare(periodoInforme(b)));
}
const sumarFinanciero=(lista)=>{
  const acc={};
  lista.forEach(r=>(r.financiero||[]).forEach(f=>{
    if(!f.item) return;
    acc[f.item]=(acc[f.item]||0)+(+f.ejecutado||0);
  }));
  return acc;
};
// Acumulado por categoría de los periodos ESTRICTAMENTE anteriores al informe
// actual ({project, mes, type, id}).
export function acumuladoAnterior(reports, actual){
  const desde=mesesCubiertos(actual)[0];
  if(!desde) return {};
  const lista=informesIngParaAcumulado(reports, actual.project, actual.id)
    .filter(r=>{ const m=mesesCubiertos(r); return m[m.length-1]<desde; });
  return sumarFinanciero(lista);
}
// Acumulado total por categoría del proyecto (todos los periodos).
export function acumuladoProyecto(reports, project){
  return sumarFinanciero(informesIngParaAcumulado(reports, project));
}
// Ejecutado por periodo: { "AAAA-MM": { categoria: valor } }.
export function ejecutadoPorPeriodo(reports, project){
  const acc={};
  informesIngParaAcumulado(reports, project).forEach(r=>{
    // La selección deja a lo sumo un informe por periodo.
    acc[periodoInforme(r)]=sumarFinanciero([r]);
  });
  return acc;
}
// ¿El informe es del último periodo reportado del proyecto (o más nuevo)?
// Solo ese puede actualizar el presupuesto vigente del proyecto.
export function esUltimoPeriodo(reports, actual){
  const p=periodoInforme(actual);
  if(!p) return false;
  return !(reports||[]).some(r=>r.role==="Ingeniero"&&r.project===actual.project&&r.id!==actual.id&&(periodoInforme(r)||"")>p);
}
// Último informe de Ingeniero del proyecto (por periodo; a igual periodo, el más reciente).
export function ultimoInformeIng(reports, project){
  const lista=(reports||[]).filter(r=>r.role==="Ingeniero"&&r.project===project);
  if(!lista.length) return null;
  return [...lista].sort((a,b)=>(periodoInforme(a)||"").localeCompare(periodoInforme(b)||"")||(+a.id||0)-(+b.id||0)).pop();
}
