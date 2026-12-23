import { supabase } from "../supabase.js";
import { enviarAlertaPresupuesto, enviarNotificacionPago, subirSoporteCuentaCobro } from "./pdf.js";
import { hoyCO } from "./helpers.js";

// ── INFORMES ──────────────────────────────────────────────────────────────────
export async function loadReports(){
  const { data, error } = await supabase
    .from('reports')
    .select('data')
    .order('id', { ascending: true });
  if(error){ console.error('Error cargando informes:', error); return null; }
  return (data || []).map(row => row.data);
}
// Cuántas fotos trae el informe (solo viajan en el PDF/correo: la base no
// las guarda).
export const contarFotos = (report) =>
  [...(report?.days||[]), ...(report?.frentes||[])].reduce((n,x)=>n+(x.photos||[]).length, 0);

export async function saveReport(report, isEdit = false){
  const sinFotos = JSON.parse(JSON.stringify(report));
  if(sinFotos.days)    sinFotos.days    = sinFotos.days.map(d=>({...d,photos:[]}));
  if(sinFotos.frentes) sinFotos.frentes = sinFotos.frentes.map(f=>({...f,photos:[]}));
  // Las fotos no se guardan en la base (sin bucket). En un borrador se deja
  // constancia de cuántas se quitaron, para avisar al enviarlo si ya no están.
  const fotos = contarFotos(report);
  if(report.estado==="borrador" && fotos>0) sinFotos.fotosNoGuardadas = Math.max(fotos, +report.fotosNoGuardadas||0);
  // .select('id'): si RLS bloquea la fila, Supabase no da error, solo afecta
  // 0 filas — sin esto la app decía "guardado" sin haber guardado nada.
  const { data, error } = isEdit
    ? await supabase.from('reports').update({ data: sinFotos }).eq('id', report.id).select('id')
    : await supabase.from('reports').insert({ id: report.id, data: sinFotos }).select('id');
  if(error){ console.error('Error guardando informe:', error); return false; }
  if(!data?.length){ console.error('Guardado de informe bloqueado (0 filas afectadas) para', report.id); return false; }
  return true;
}
export async function deleteReport(id){
  const { data, error } = await supabase.from('reports').delete().eq('id', id).select('id');
  if(error){ console.error('Error eliminando informe:', error); return false; }
  if(!data?.length){ console.error('Borrado de informe bloqueado (0 filas afectadas) para', id); return false; }
  return true;
}

// ── DESTINATARIOS ─────────────────────────────────────────────────────────────
export async function loadDestinatarios(){
  const { data, error } = await supabase.from('destinatarios').select('project, emails');
  if(error){ console.error('Error cargando destinatarios:', error); return {}; }
  return Object.fromEntries((data || []).map(row => [row.project, row.emails]));
}
export async function saveDestinatarios(project, emails){
  const { error } = await supabase
    .from('destinatarios')
    .upsert({ project, emails }, { onConflict: 'project' });
  if(error){ console.error('Error guardando destinatarios:', error); return false; }
  return true;
}

// ── USUARIOS (Supabase Auth real — el PIN nunca se guarda en una tabla) ──────
// null = falló la conexión (distinto de "no hay usuarios"), para que la
// pantalla de login no diga "no hay usuarios configurados" ante un simple
// corte de red.
export async function loadUsuarios(){
  // Sin sesión (pantalla de login) solo se puede ver id, nombre, rol y activo
  // (auditoría 17-dic: la lista completa ya no es pública).
  const { data:{ session } } = await supabase.auth.getSession();
  if(!session){
    const { data, error } = await supabase.rpc('usuarios_login');
    if(error){ console.error('Error cargando usuarios:', error); return null; }
    return data || [];
  }
  const { data, error } = await supabase.from('profiles').select('id,nombre,rol,activo,email,legacy_id,es_super_admin,proyecto_asignado,ingeniero_coordinador,proyectos_a_cargo').order('nombre');
  if(error){ console.error('Error cargando usuarios:', error); return null; }
  return data || [];
}
// Arma el objeto de sesión (camelCase) a partir de una fila cruda de
// `profiles` (snake_case) — usado tanto en login directo como al restaurar
// sesión, para que ambos caminos queden siempre consistentes.
export function shapeUsuario(profile){
  const { id, nombre, rol, activo, es_super_admin, proyecto_asignado, ingeniero_coordinador, proyectos_a_cargo } = profile;
  return { id, nombre, rol, activo, esSuperAdmin: !!es_super_admin, proyectoAsignado: proyecto_asignado || null,
    ingenieroCoordinador: !!ingeniero_coordinador, proyectosACargo: proyectos_a_cargo || null };
}
// Antes de intentar el login se consulta el bloqueo por fuerza bruta
// (RPC server-side, no depende de nada guardado en el navegador — ver
// [[project_syd]] para el diseño). Si está bloqueado, ni siquiera se
// intenta la contraseña, así nunca se revela si el PIN es correcto.
// Login por servidor (Edge Function iniciar-sesion): bloqueo real de
// intentos y contraseña no derivable desde el navegador. En prueba: solo con
// ?login=v2 en la URL; el resto sigue con el login de siempre.
// Devuelve { usuario } | { bloqueado, segundosRestantes } | { fallo: true } (PIN
// incorrecto) | { error } (el servidor no respondió bien: se usa el login viejo).
async function loginServidor(profile, pin, nuevoPin){
  const { data, error } = await supabase.functions.invoke('iniciar-sesion', { body: { profileId: profile.id, pin, ...(nuevoPin ? { nuevoPin } : {}) } });
  if(error || !data){ console.error('Error en iniciar-sesion:', error); return { error: true }; }
  if(data.bloqueado) return { bloqueado: true, segundosRestantes: data.segundosRestantes };
  if(data.debeCambiarPin) return { debeCambiarPin: true, motivo: data.motivo };
  if(data.pinNuevoInvalido) return { pinNuevoInvalido: data.pinNuevoInvalido };
  if(data.error) return { error: true };
  if(!data.ok || !data.tokenHash) return { fallo: true };
  let r = await supabase.auth.verifyOtp({ token_hash: data.tokenHash, type: 'magiclink' });
  if(r.error) r = await supabase.auth.verifyOtp({ token_hash: data.tokenHash, type: 'email' });
  if(r.error){ console.error('Error canjeando la sesión:', r.error); return { error: true }; }
  // Con sesión ya se puede leer la fila completa (proyecto asignado, super
  // admin, etc.); la lista del login solo trae id, nombre, rol y activo.
  const { data: completo } = await supabase.from('profiles').select('id,nombre,rol,activo,es_super_admin,proyecto_asignado,ingeniero_coordinador,proyectos_a_cargo').eq('id', profile.id).maybeSingle();
  return { usuario: shapeUsuario(completo || profile) };
}

// Login solo por servidor (Edge Function iniciar-sesion): bloqueo real de
// intentos y contraseña con secreto del servidor. El login viejo directo
// contra Supabase Auth se quitó (auditoría 17-dic): permitía adivinar PINs.
// PIN de 6 dígitos (23-dic): con el PIN viejo de 4, o con uno puesto por otro,
// responde { debeCambiarPin } y se vuelve a llamar con nuevoPin.
export async function login(profile, pin, nuevoPin){
  const r = await loginServidor(profile, pin, nuevoPin);
  if(r.usuario) return r.usuario;
  if(r.bloqueado || r.debeCambiarPin || r.pinNuevoInvalido) return r;
  if(r.fallo) return null;
  return { errorServidor: true };
}
// Solo puede usarla la cuenta marcada como es_super_admin en profiles —
// corre en una Edge Function con la clave de servicio, nunca en el cliente.
export async function resetearPinDeOtro(targetId){
  const { data, error } = await supabase.functions.invoke('smooth-api', { body: { targetId } });
  if(error){ console.error('Error reseteando código:', error); return null; }
  return data?.pin || null;
}
// El PIN nuevo lo procesa el servidor (Edge Function cambiar-pin): la
// contraseña ya no se arma en el navegador.
// Devuelve true, o el motivo si el servidor lo rechazó (ej. código muy fácil).
export async function cambiarMiPin(nuevoPin){
  const { data, error } = await supabase.functions.invoke('cambiar-pin', { body: { pin: nuevoPin } });
  if(error || !data?.ok){
    console.error('Error cambiando código:', error || data?.error);
    let motivo = data?.error;
    try { motivo = motivo || (await error?.context?.json())?.error; } catch { /* sin cuerpo */ }
    return motivo || false;
  }
  return true;
}
// Crear personas lo hace el servidor (Edge Function crear-usuario), solo para
// Directivos sin restricción de proyecto. Ya no se usa el registro abierto.
export async function crearUsuario(nombre, rol){
  const { data, error } = await supabase.functions.invoke('crear-usuario', { body: { nombre, rol } });
  if(error || !data?.ok){ console.error('Error creando usuario:', error || data?.error); return null; }
  return { id: data.id, nombre: data.nombre, rol: data.rol, pin: data.pin };
}
export async function editarUsuario(id, nombre, rol, extra={}){
  const { data, error } = await supabase.from('profiles').update({ nombre, rol, ...extra }).eq('id', id).select('id');
  if(error){ console.error('Error editando usuario:', error); return false; }
  if(!data?.length){ console.error('Edición de usuario bloqueada (0 filas afectadas) para', id); return false; }
  return true;
}
export async function setUsuarioActivo(id, activo){
  const { data, error } = await supabase.from('profiles').update({ activo }).eq('id', id).select('id');
  if(error){ console.error('Error activando/desactivando usuario:', error); return false; }
  if(!data?.length){ console.error('Cambio de estado de usuario bloqueado (0 filas afectadas) para', id); return false; }
  return true;
}

// ── PRESUPUESTO POR PROYECTO ──────────────────────────────────────────────────
export async function loadPresupuestoProyecto(project){
  const { data, error } = await supabase.from('presupuesto_proyecto').select('*').eq('project', project).order('id', {ascending:true});
  if(error){ console.error('Error cargando presupuesto:', error); return null; }
  return data || [];
}
export async function savePresupuestoProyecto(project, items){
  const rows = items.filter(it=>it.item&&it.item.trim()).map(it=>({
    project,
    categoria: it.item,
    presupuesto: +it.presupuesto || 0,
    is_custom: !!it.isCustom,
    fase: it.fase||"operativa"
  }));
  if(!rows.length) return true;
  const { error } = await supabase.from('presupuesto_proyecto').upsert(rows, {onConflict:'project,categoria'});
  if(error){ console.error('Error guardando presupuesto:', error); return false; }
  return true;
}
export async function loadAllPresupuestoProyecto(){
  const { data, error } = await supabase.from('presupuesto_proyecto').select('*').order('project').order('id', {ascending:true});
  if(error){ console.error('Error cargando presupuestos:', error); return []; }
  return data || [];
}

// Revisa cada categoría del proyecto contra su presupuesto y dispara una
// alerta por correo a los Directivos la primera vez que cruza 90% o 100%
// (nunca se repite: queda marcada en alertado_90/alertado_100).
export async function verificarAlertasPresupuesto(project, financiero, cumAnterior){
  const { data: cats, error } = await supabase.from('presupuesto_proyecto').select('*').eq('project', project);
  if(error || !cats) return;

  const { data: directivos } = await supabase.from('profiles').select('email_notificaciones').eq('rol','Directivo').eq('activo',true);
  const destinatarios = (directivos||[]).map(d=>d.email_notificaciones).filter(Boolean);
  if(!destinatarios.length) return;

  for(const cat of cats){
    if(!cat.presupuesto || cat.presupuesto<=0) continue;
    const item = financiero.find(f=>f.item===cat.categoria);
    const ejecItem = item ? (+item.ejecutado||0) : 0;
    const acumuladoAnterior = (cumAnterior && cumAnterior[cat.categoria]) || 0;
    const ejecutado = acumuladoAnterior + ejecItem;
    const pct = ejecutado/cat.presupuesto*100;

    // Solo se marca como alertada si el correo salió; si falla, se reintenta
    // en el próximo informe.
    if(pct>=100 && !cat.alertado_100){
      const ok = await enviarAlertaPresupuesto({project, categoria:cat.categoria, presupuesto:cat.presupuesto, ejecutado, pct, umbral:100, destinatarios});
      if(ok) await supabase.from('presupuesto_proyecto').update({alertado_100:true, alertado_90:true}).eq('id', cat.id);
    } else if(pct>=90 && !cat.alertado_90){
      const ok = await enviarAlertaPresupuesto({project, categoria:cat.categoria, presupuesto:cat.presupuesto, ejecutado, pct, umbral:90, destinatarios});
      if(ok) await supabase.from('presupuesto_proyecto').update({alertado_90:true}).eq('id', cat.id);
    }
  }
}

// ── CUENTAS DE COBRO (Aprobación de Pagos) ────────────────────────────────────
export async function loadCuentasCobro(){
  const { data, error } = await supabase.from('cuentas_cobro').select('*').order('created_at', {ascending:false});
  if(error){ console.error('Error cargando cuentas de cobro:', error); return []; }
  return data || [];
}

export async function crearCuentaCobro({project, empresa, centroCosto, categoria, subcategoria, proveedor, concepto, cantidad, unidad, valor, observaciones, soportes, autor, autorId, partidaLinaje, tipoSoporte}){
  const row = {
    id: Date.now(),
    project, empresa: empresa||null, centro_costo: centroCosto||null, categoria: categoria||null, subcategoria: subcategoria||null, proveedor, concepto,
    cantidad: cantidad===""?null:+cantidad,
    unidad: unidad||null,
    valor: +valor||0,
    observaciones: observaciones||null,
    soportes: soportes||[],
    tipo_soporte: tipoSoporte||null,
    partida_linaje: partidaLinaje||null,
    estado: 'pendiente_contable',
    autor, autor_id: autorId,
    historial: [{accion:'Creado', por:autor, fecha:new Date().toISOString()}],
  };
  const { error } = await supabase.from('cuentas_cobro').insert(row);
  if(error){ console.error('Error creando cuenta de cobro:', error); return false; }
  return row.id;
}

export { subirSoporteCuentaCobro };

// Usada por el Directivo para aprobar/devolver/rechazar.
export async function actualizarEstadoCuentaCobro(id, estado, {condicion, motivoRechazo}, revisadoPor){
  const { data: actual } = await supabase.from('cuentas_cobro').select('historial').eq('id', id).single();
  const accionLabel = estado==='aprobado_total' ? 'Aprobado' : estado==='devuelto' ? 'Devuelto' : 'Rechazado';
  const detalle = estado==='devuelto' ? condicion : estado==='rechazado' ? motivoRechazo : null;
  const historial = [...(actual?.historial||[]), {accion:accionLabel, detalle, por:revisadoPor, fecha:new Date().toISOString()}];
  const { data, error } = await supabase.from('cuentas_cobro').update({
    estado, condicion: condicion||null, motivo_rechazo: motivoRechazo||null,
    revisado_por: revisadoPor, revisado_at: new Date().toISOString(), historial,
  }).eq('id', id).select('id');
  if(error){ console.error('Error actualizando cuenta de cobro:', error); return false; }
  if(!data?.length){ console.error('Actualización de cuenta bloqueada (0 filas afectadas) para', id); return false; }
  return true;
}

// Marca/desmarca si el pago ya se realizó (uso interno de SYD, no se manda
// a ninguna app externa). Solo tiene sentido en cuentas ya aprobadas.
export async function marcarPagoRealizado(id, pagado, por, comprobantesNuevos = []){
  const { data: actual } = await supabase.from('cuentas_cobro').select('historial, comprobantes_pago').eq('id', id).single();
  const historial = [...(actual?.historial||[]), {accion: pagado ? `Marcado como pagado${comprobantesNuevos.length ? ` (con comprobante)` : ''}` : 'Marcado como pendiente de pago', por, fecha:new Date().toISOString()}];
  const cambios = { pago_realizado: pagado, historial };
  if (comprobantesNuevos.length) cambios.comprobantes_pago = [...(actual?.comprobantes_pago||[]), ...comprobantesNuevos];
  // .select() al final es necesario: si RLS bloquea la fila, Supabase no lanza
  // error, simplemente actualiza 0 filas — sin esto no hay forma de notarlo.
  const { data, error } = await supabase.from('cuentas_cobro').update(cambios).eq('id', id).select('id');
  if(error){ console.error('Error marcando pago realizado:', error); return false; }
  if(!data?.length){ console.error('Actualización de pago bloqueada por permisos (0 filas afectadas) para cuenta', id); return false; }
  return true;
}

// Agrega comprobantes de pago a una cuenta ya pagada (los que faltaron al marcarla).
export async function agregarComprobantesPago(id, nuevos, por){
  const { data: actual } = await supabase.from('cuentas_cobro').select('historial, comprobantes_pago').eq('id', id).single();
  const historial = [...(actual?.historial||[]), {accion: `Comprobante de pago agregado (${nuevos.map(n=>n.nombre).join(', ')})`, por, fecha:new Date().toISOString()}];
  const { data, error } = await supabase.from('cuentas_cobro').update({ comprobantes_pago: [...(actual?.comprobantes_pago||[]), ...nuevos], historial }).eq('id', id).select('id');
  if(error || !data?.length){ console.error('Error guardando comprobante de pago:', error); return false; }
  return true;
}

// Usada por el Ingeniero (autor) para corregir su propia cuenta antes de que
// se apruebe. Si estaba "devuelto", la reenvía (vuelve a "pendiente_contable"
// para que pase de nuevo por la revisión de contabilidad).
export async function actualizarCuentaCobro(id, {project, empresa, centroCosto, categoria, subcategoria, proveedor, concepto, cantidad, unidad, valor, observaciones, soportes, partidaLinaje, tipoSoporte}, editor, estabaDevuelto){
  const { data: actual } = await supabase.from('cuentas_cobro').select('historial').eq('id', id).single();
  const accion = estabaDevuelto ? 'Corregido y reenviado' : 'Editado';
  const historial = [...(actual?.historial||[]), {accion, por:editor, fecha:new Date().toISOString()}];
  const { data, error } = await supabase.from('cuentas_cobro').update({
    project, empresa: empresa||null, centro_costo: centroCosto||null, categoria: categoria||null, subcategoria: subcategoria||null, proveedor, concepto,
    cantidad: cantidad===""?null:+cantidad,
    unidad: unidad||null,
    valor: +valor||0,
    observaciones: observaciones||null,
    soportes: soportes||[],
    tipo_soporte: tipoSoporte||null,
    partida_linaje: partidaLinaje||null,
    estado: estabaDevuelto ? 'pendiente_contable' : undefined,
    historial,
  }).eq('id', id).select('id');
  if(error){ console.error('Error editando cuenta de cobro:', error); return false; }
  if(!data?.length){ console.error('Edición de cuenta bloqueada (0 filas afectadas) para', id); return false; }
  return true;
}

export async function notificarPagoAprobado(cuenta){
  const { data } = await supabase.from('destinatarios').select('emails').eq('project','_contabilidad').single();
  const destinatarios = data?.emails || [];
  if(!destinatarios.length) return false;
  const soportes = cuenta.soportes?.length ? cuenta.soportes : (cuenta.link_soporte ? [{nombre:'Soporte', url:cuenta.link_soporte}] : []);
  const linkSoporte = soportes.map((s,i)=> soportes.length>1 ? `${i+1}. ${s.nombre}: ${s.url}` : s.url).join('\n');
  return await enviarNotificacionPago({
    project: cuenta.project, proveedor: cuenta.proveedor, concepto: cuenta.concepto,
    cantidad: cuenta.cantidad, unidad: cuenta.unidad, valor: cuenta.valor,
    estado: cuenta.estado, condicion: cuenta.condicion, linkSoporte,
    destinatarios,
  });
}

// Al aprobar totalmente una cuenta de cobro, empuja el registro a la app
// administrativa de contabilidad (Edge Function `legalizar-pago`, que a su
// vez llama al webhook de esa app — la llave nunca sale del servidor). Si
// falla, la aprobación en SYD ya quedó guardada de todos modos; solo marca
// legalizacion_estado='error' para poder reintentar con este mismo llamado.
export async function legalizarPago(cuentaId){
  const { data, error } = await supabase.functions.invoke('legalizar-pago', { body: { cuentaId } });
  if(error){ console.error('Error invocando legalizar-pago:', error); return false; }
  return !!data?.ok;
}

// Al aprobar totalmente una cuenta de cobro, además de legalizar-pago, crea
// la obligación correspondiente en Cuentas por Pagar de la otra app
// (Edge Function `aprobacion-cuenta-cobro`). Si falla, no bloquea nada —
// solo marca aprobacion_cxp_estado='error' para poder reintentar.
export async function aprobarCuentaPorPagar(cuentaId){
  const { data, error } = await supabase.functions.invoke('aprobacion-cuenta-cobro', { body: { cuentaId } });
  if(error){ console.error('Error invocando aprobacion-cuenta-cobro:', error); return false; }
  return !!data?.ok;
}

// Sube la factura definitiva de legalización (llega DESPUÉS del pago, la
// entrega el proveedor — distinta del soporte inicial) y la asocia al
// registro correcto en la app de contabilidad vía referenciaExterna.
// facturas: [{nombre, url}] — puede ser la factura más sus anexos.
export async function enviarFacturaLegalizacion(cuentaId, facturas){
  const { data, error } = await supabase.functions.invoke('enviar-factura-legalizacion', { body: { cuentaId, facturas } });
  if(error){ console.error('Error invocando enviar-factura-legalizacion:', error); return false; }
  return !!data?.ok;
}

// Reenvía a SYD Gestión una cuenta ya aprobada por Contabilidad, para la
// aprobación de Susana Sierra -> Miguel Díaz (solo Directivo; normalmente el
// envío es automático al aprobar Contabilidad).
// Cadena de firmas de Gerencia en SYD Técnica por proyecto ('*' = por defecto).
export async function loadAprobadoresGerencia(){
  const { data, error } = await supabase.from('aprobadores_gerencia').select('project, orden, profile_id, profiles(nombre)');
  if(error){ console.error('Error cargando aprobadores:', error); return null; }
  return (data||[]).map(a=>({ project:a.project, orden:a.orden, profile_id:a.profile_id, nombre:a.profiles?.nombre||'' }));
}
// decision: 'aprobar' | 'devolver' | 'rechazar' (estos dos con motivo).
export async function firmarGerencia(cuentaId, decision, motivo){
  const { data, error } = await supabase.functions.invoke('aprobar-gerencia-tecnica', { body: { cuentaId, decision, motivo } });
  if(error){
    let msg = null;
    try{ msg = (await error.context?.json())?.error; }catch(e){}
    console.error('Error invocando aprobar-gerencia-tecnica:', error);
    return { ok:false, error: msg };
  }
  return data || { ok:false };
}

export async function enviarAGerencia(cuentaId){
  const { data, error } = await supabase.functions.invoke('enviar-a-gerencia', { body: { cuentaId } });
  if(error){ console.error('Error invocando enviar-a-gerencia:', error); return false; }
  return !!data?.ok;
}

// Empuja la cuenta de cobro a la app administrativa para que Contabilidad
// la revise ANTES de la aprobación final del Directivo. Se llama al
// registrar una cuenta nueva o al reenviarla tras un "devuelto".
export async function enviarRevisionContable(cuentaId){
  const { data, error } = await supabase.functions.invoke('revision-cuenta-cobro', { body: { cuentaId } });
  if(error){ console.error('Error invocando revision-cuenta-cobro:', error); return false; }
  return !!data?.ok;
}

// Avisos que manda la app de Recaudo y Cartera (cron-legalizaciones) cuando
// una cuenta ya pagada está por vencer o venció sin factura de legalización.
// referencia_externa = cuentas_cobro.id (tal cual se mandó en legalizar-pago).
export async function loadAlertasLegalizacion(){
  const { data, error } = await supabase.from('legalizaciones_alertas_externas').select('referencia_externa,evento,fecha_limite,dias_restantes').not('referencia_externa','is',null);
  if(error){ console.error('Error cargando alertas de legalización:', error); return []; }
  return data || [];
}

// Qué informes debe entregar cada proyecto (recordatorios).
export async function loadObligacionesInformes(){
  const { data, error } = await supabase.from('obligaciones_informes').select('*').order('project');
  if(error){ console.error('Error cargando obligaciones de informes:', error); return []; }
  return data || [];
}
export async function guardarObligacionInforme(project, cambios){
  const { error } = await supabase.from('obligaciones_informes').upsert({ project, ...cambios, updated_at: new Date().toISOString() });
  if(error){ console.error('Error guardando obligación de informe:', error); return false; }
  return true;
}

// Correos reales para recordatorios (tabla aparte de profiles, solo Directivos).
export async function loadContactosNotificacion(){
  const { data, error } = await supabase.from('contactos_notificacion').select('profile_id,email');
  if(error){ console.error('Error cargando correos:', error); return {}; }
  return Object.fromEntries((data||[]).map(c=>[c.profile_id, c.email]));
}
export async function loadMiCorreo(profileId){
  const { data } = await supabase.from('contactos_notificacion').select('email').eq('profile_id', profileId).maybeSingle();
  return data?.email || "";
}
export async function guardarContactoNotificacion(profileId, email){
  const limpio = (email||'').trim();
  const { error } = limpio
    ? await supabase.from('contactos_notificacion').upsert({ profile_id: profileId, email: limpio, updated_at: new Date().toISOString() })
    : await supabase.from('contactos_notificacion').delete().eq('profile_id', profileId);
  if(error){ console.error('Error guardando correo:', error); return false; }
  return true;
}

// Plan semanal de los ingenieros (se coteja con los registros de coordinadores).
export async function loadPlanesSemanales(){
  const desde = hoyCO(new Date(Date.now()-120*86400000));
  const { data, error } = await supabase.from('planes_semanales').select('*').gte('semana', desde).order('semana', {ascending:false});
  if(error){ console.error('Error cargando planes semanales:', error); return []; }
  return data || [];
}
export async function guardarPlanSemanal(plan){
  const { id, created_at, ...resto } = plan;
  const { error } = await supabase.from('planes_semanales').upsert({ ...resto, updated_at: new Date().toISOString() }, { onConflict: 'project,semana' });
  if(error){ console.error('Error guardando plan semanal:', error); return false; }
  return true;
}

// ── PRESUPUESTOS DE OBRA ──────────────────────────────────────────────────────
export async function loadPresupuestos(){
  const { data, error } = await supabase.from('presupuestos').select('*').order('project').order('nombre').order('version', {ascending:false});
  if(error){ console.error('Error cargando presupuestos:', error); return []; }
  return data || [];
}
export async function loadPartidas(presupuestoId){
  const { data, error } = await supabase.from('partidas').select('*').eq('presupuesto_id', presupuestoId).order('orden');
  if(error){ console.error('Error cargando partidas:', error); return []; }
  // Actividades primero, cada una seguida de sus subactividades, en su orden.
  const acts = (data||[]).filter(p=>!p.padre_id);
  return acts.flatMap(a=>[a, ...(data||[]).filter(p=>p.padre_id===a.id)]);
}
// Crea (sin id) o actualiza un presupuesto. Devuelve la fila guardada o null.
export async function guardarPresupuesto(campos){
  const q = campos.id
    ? supabase.from('presupuestos').update(campos).eq('id', campos.id)
    : supabase.from('presupuestos').insert(campos);
  const { data, error } = await q.select().single();
  if(error){ console.error('Error guardando presupuesto:', error); alert(`⚠️ ${error.message}`); return null; }
  return data;
}
// Guarda todas las partidas: borra las que se quitaron y guarda el resto con su orden.
export async function guardarPartidas(presupuestoId, partidas, anteriores){
  const vigentes = new Set(partidas.map(p=>p.id));
  const quitadas = anteriores.filter(p=>!vigentes.has(p.id)).map(p=>p.id);
  if(quitadas.length){
    const { error } = await supabase.from('partidas').delete().in('id', quitadas);
    if(error){ console.error('Error quitando partidas:', error); return false; }
  }
  if(!partidas.length) return true;
  const num = v => v===''||v==null ? null : +v;
  const filas = partidas.map((p,i)=>({ id:p.id, presupuesto_id:presupuestoId, padre_id:p.padre_id||null, fase:p.fase, orden:i,
    ...(p.linaje ? { linaje:p.linaje } : {}),
    soportes:Array.isArray(p.soportes) ? p.soportes : [],
    nombre:p.nombre.trim(), unidad:p.unidad||null, cantidad:num(p.cantidad), precio_unitario:num(p.precio_unitario),
    fecha_inicio:p.fecha_inicio||null, fecha_fin:p.fecha_fin||null, notas:p.notas||null }));
  // Primero actividades y después subactividades, por la referencia al padre.
  const { error } = await supabase.from('partidas').upsert([...filas.filter(f=>!f.padre_id), ...filas.filter(f=>f.padre_id)]);
  if(error){ console.error('Error guardando partidas:', error); return false; }
  return true;
}
export async function borrarPresupuesto(id){
  const { error } = await supabase.from('presupuestos').delete().eq('id', id);
  if(error){ console.error('Error borrando presupuesto:', error); alert(`⚠️ ${error.message}`); return false; }
  return true;
}
// Copia un presupuesto vigente como borrador de la versión siguiente.
export async function crearVersionPresupuesto(pres, partidas, usuario){
  const nuevo = await guardarPresupuesto({ project:pres.project, nombre:pres.nombre, version:pres.version+1, base_id:pres.id,
    fecha_inicio:pres.fecha_inicio, fecha_fin:pres.fecha_fin, creado_por:usuario.id, creado_nombre:usuario.nombre });
  if(!nuevo) return null;
  const ids = {}; partidas.forEach(p=>{ ids[p.id]=crypto.randomUUID(); });
  // Mismo linaje: lo ejecutado (cuentas de cobro, ejecución manual) sigue a la actividad en la versión nueva.
  const copia = partidas.map(p=>({ ...p, id:ids[p.id], padre_id:p.padre_id?ids[p.padre_id]:null, linaje:p.linaje }));
  if(!(await guardarPartidas(nuevo.id, copia, []))) return null;
  // El análisis de precios unitarios también pasa a la versión nueva.
  const apu = await loadApu(partidas.map(p=>p.id));
  if(apu.length){
    const { error } = await supabase.from('apu_insumos').insert(apu.map(({id, partida_id, ...x})=>({ ...x, partida_id: ids[partida_id] })));
    if(error) console.error('Error copiando APU:', error);
  }
  return nuevo;
}

// Actividades de los presupuestos vigentes del proyecto a las que se puede
// cargar una cuenta de cobro (subactividades y actividades sin subactividades).
export async function loadPartidasVigentes(project){
  // null = no se pudo consultar (el formulario no deja enviar); [] = el proyecto
  // de verdad no tiene presupuesto vigente (auditoría 25-nov).
  const { data: pres, error } = await supabase.from('presupuestos').select('id,nombre').eq('project', project).eq('estado','vigente');
  if(error){ console.error('Error cargando presupuestos:', error); return null; }
  if(!pres?.length) return [];
  const { data: parts, error: errParts } = await supabase.from('partidas').select('*').in('presupuesto_id', pres.map(p=>p.id)).order('orden');
  if(errParts){ console.error('Error cargando actividades:', errParts); return null; }
  const { hojas, codigos } = await import('./controlPresupuesto.js');
  return pres.flatMap(pr=>{
    const ps = (parts||[]).filter(p=>p.presupuesto_id===pr.id);
    const cod = codigos(ps), padre = Object.fromEntries(ps.map(p=>[p.id,p]));
    return hojas(ps).map(p=>({ linaje:p.linaje, presupuesto:pr.nombre,
      nombre:p.nombre, label:`${cod[p.id]} ${p.padre_id ? `${padre[p.padre_id]?.nombre} › ` : ''}${p.nombre}` }));
  });
}
export async function loadEjecucionManual(project){
  const { data, error } = await supabase.from('ejecucion_manual').select('*').eq('project', project).order('mes');
  if(error){ console.error('Error cargando ejecución manual:', error); return []; }
  return data || [];
}
export async function guardarEjecucionManual(fila){
  const { error } = await supabase.from('ejecucion_manual').insert(fila);
  if(error){ console.error('Error guardando ejecución manual:', error); alert(`⚠️ ${error.message}`); return false; }
  return true;
}
export async function borrarEjecucionManual(id){
  const { error } = await supabase.from('ejecucion_manual').delete().eq('id', id);
  if(error){ console.error('Error borrando ejecución manual:', error); return false; }
  return true;
}
// Avance físico: el último registro por actividad es el vigente.
export async function loadAvances(project){
  const { data, error } = await supabase.from('avance_fisico').select('*').eq('project', project).order('created_at');
  if(error){ console.error('Error cargando avance físico:', error); return []; }
  return data || [];
}
export async function registrarAvance(fila){
  const { error } = await supabase.from('avance_fisico').insert(fila);
  if(error){ console.error('Error registrando avance:', error); alert(`⚠️ ${error.message}`); return false; }
  return true;
}
// Análisis de precios unitarios.
export async function loadApu(partidaIds){
  if(!partidaIds.length) return [];
  const { data, error } = await supabase.from('apu_insumos').select('*').in('partida_id', partidaIds).order('orden');
  if(error){ console.error('Error cargando APU:', error); return []; }
  return data || [];
}
export async function guardarApu(partidaId, insumos){
  const { error: e1 } = await supabase.from('apu_insumos').delete().eq('partida_id', partidaId);
  if(e1){ console.error('Error guardando APU:', e1); alert(`⚠️ ${e1.message}`); return false; }
  if(!insumos.length) return true;
  const num = v => v===''||v==null ? null : +v;
  const { error } = await supabase.from('apu_insumos').insert(insumos.map((x,i)=>({ partida_id:partidaId, tipo:x.tipo, descripcion:x.descripcion.trim(), unidad:x.unidad||null, cantidad:num(x.cantidad), precio:num(x.precio), orden:i })));
  if(error){ console.error('Error guardando APU:', error); alert(`⚠️ ${error.message}`); return false; }
  return true;
}
// Costo compartido: un gasto repartido entre actividades de varios proyectos.
export async function guardarCostoCompartido(partes, valorTotal, mes, nota){
  const grupo = crypto.randomUUID();
  const filas = partes.map(p=>({ project:p.project, linaje:p.linaje, mes, grupo_id:grupo, pct:+p.pct,
    valor: Math.round(valorTotal * (+p.pct) / 100), nota:`Compartido ${p.pct}% de $${Math.round(valorTotal).toLocaleString('es-CO')}${nota ? ` — ${nota}` : ''}` }));
  const { error } = await supabase.from('ejecucion_manual').insert(filas);
  if(error){ console.error('Error guardando costo compartido:', error); alert(`⚠️ ${error.message}`); return false; }
  return true;
}
// Todo lo necesario para el control de los presupuestos vigentes (Dashboard, informe mensual).
export async function loadControlVigentes(proyectos){
  let q = supabase.from('presupuestos').select('*').eq('estado','vigente');
  if(proyectos) q = q.in('project', proyectos);
  const { data: pres, error } = await q;
  if(error || !pres?.length) return [];
  const projs = [...new Set(pres.map(p=>p.project))];
  const [{ data: parts }, { data: manuales }, { data: avances }] = await Promise.all([
    supabase.from('partidas').select('*').in('presupuesto_id', pres.map(p=>p.id)).order('orden'),
    supabase.from('ejecucion_manual').select('*').in('project', projs),
    supabase.from('avance_fisico').select('*').in('project', projs),
  ]);
  return pres.map(p=>({ pres:p, partidas:(parts||[]).filter(x=>x.presupuesto_id===p.id),
    manuales:(manuales||[]).filter(x=>x.project===p.project), avances:(avances||[]).filter(x=>x.project===p.project) }));
}

// Carga una cuenta de cobro ya aprobada a una actividad del presupuesto.
export async function asignarPartidaCuenta(cuentaId, linaje, por){
  const { data: actual } = await supabase.from('cuentas_cobro').select('historial').eq('id', cuentaId).single();
  const historial = [...(actual?.historial||[]), {accion:'Cargada a actividad del presupuesto', por, fecha:new Date().toISOString()}];
  const { data, error } = await supabase.from('cuentas_cobro').update({ partida_linaje: linaje, historial }).eq('id', cuentaId).select('id');
  if(error || !data?.length){ console.error('Error asignando partida:', error); return false; }
  return true;
}

export async function loadProveedores(){
  const { data, error } = await supabase.from('proveedores').select('nombre,nit').eq('estado','activo').order('nombre');
  if(error){ console.error('Error cargando proveedores:', error); return []; }
  return data || [];
}
