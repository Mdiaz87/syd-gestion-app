-- Auditoría 17-dic-2026: cierre de huecos de seguridad y reglas de negocio en la base.
-- (El cambio de contraseñas y el cierre de la lectura anónima de profiles van
-- en 20261217e, después de desplegar el login nuevo.)

-- ═══ S1 / P9: cuentas de cobro ═══════════════════════════════════════════════
-- Al CREAR una cuenta (desde la app) siempre nace pendiente de Contabilidad,
-- a nombre de quien la crea y sin firmas, pagos ni datos de revisión.
create or replace function public.cuentas_cobro_al_crear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- servidor (clave de servicio)
  new.estado := 'pendiente_contable';
  new.autor_id := auth.uid();
  new.autor := coalesce((select nombre from profiles where id = auth.uid()), new.autor);
  new.pago_realizado := false;
  new.valor_final_pagar := null;
  new.retencion := 0;
  new.aprobaciones_gerencia := '[]'::jsonb;
  new.comprobantes_pago := '[]'::jsonb;
  new.avance_gestion := null;
  new.condicion := null; new.motivo_rechazo := null;
  new.revisado_por := null; new.revisado_at := null;
  new.legalizacion_estado := null; new.legalizacion_error := null;
  new.revision_contable_estado := null; new.revision_contable_error := null;
  new.aprobacion_cxp_estado := null; new.aprobacion_cxp_error := null;
  new.factura_legalizacion_url := null; new.factura_legalizacion_estado := null;
  new.factura_legalizacion_error := null; new.factura_legalizacion_urls := '[]'::jsonb;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists trg_cuentas_cobro_al_crear on cuentas_cobro;
create trigger trg_cuentas_cobro_al_crear before insert on cuentas_cobro
  for each row execute function cuentas_cobro_al_crear();

-- Al MODIFICAR: un Directivo ya no puede aprobar, firmar ni cambiar valores
-- directamente (eso va por Contabilidad y la cadena de firmas, en el servidor).
-- Puede marcar el pago, subir comprobantes y asociar la partida.
create or replace function public.cuentas_cobro_guardia() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_rol text;
  v_cambios text[];
  v_permitidos text[];
  v_seguimiento text[] := array['historial', 'revision_contable_estado', 'revision_contable_error',
    'legalizacion_estado', 'legalizacion_error', 'aprobacion_cxp_estado', 'aprobacion_cxp_error'];
  v_autor text[] := array['project', 'empresa', 'centro_costo', 'categoria', 'subcategoria', 'proveedor',
    'concepto', 'cantidad', 'unidad', 'valor', 'observaciones', 'soportes', 'partida_linaje', 'estado', 'tipo_soporte'];
begin
  if auth.uid() is null then return new; end if;
  v_rol := mi_rol();

  select coalesce(array_agg(k), '{}') into v_cambios
  from jsonb_object_keys(to_jsonb(new)) k
  where to_jsonb(new) -> k is distinct from to_jsonb(old) -> k;

  if old.estado in ('pendiente_contable', 'devuelto') and old.autor_id = auth.uid() then
    if new.estado is distinct from old.estado and not (old.estado = 'devuelto' and new.estado = 'pendiente_contable') then
      raise exception 'Solo Contabilidad y Gerencia pueden cambiar el estado de la cuenta.';
    end if;
    v_permitidos := v_seguimiento || v_autor;
  elsif v_rol = 'Directivo' then
    v_permitidos := v_seguimiento || array['partida_linaje', 'comprobantes_pago'];
    if old.estado = 'aprobado_total' then v_permitidos := v_permitidos || array['pago_realizado']; end if;
    -- Antes de Contabilidad puede corregir los datos, pero no el estado.
    if old.estado in ('pendiente_contable', 'devuelto') then v_permitidos := v_permitidos || array_remove(v_autor, 'estado'); end if;
  elsif old.estado = 'aprobado_total' and v_rol = 'Ingeniero' then
    v_permitidos := v_seguimiento || array['partida_linaje'];
  else
    raise exception 'No tienes permiso para modificar esta cuenta.';
  end if;

  if exists (select 1 from unnest(v_cambios) c where c <> all (v_permitidos)) then
    raise exception 'No tienes permiso para cambiar: %',
      (select string_agg(c, ', ') from unnest(v_cambios) c where c <> all (v_permitidos));
  end if;
  return new;
end $$;

-- ═══ S2 / S3: usuarios (profiles) ═══════════════════════════════════════════
-- Correo único: el login entrega la sesión del correo del perfil.
create unique index if not exists profiles_email_unico on profiles (lower(email)) where email is not null;

-- Solo Directivos sin restricción de proyecto administran usuarios, y nadie
-- desde la app cambia correo, clave heredada ni el super admin; nadie toca la
-- fila del super admin salvo él mismo, ni se cambia su propio rol o proyectos.
create or replace function public.profiles_guardia() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return coalesce(new, old); end if;  -- servidor
  if tg_op = 'DELETE' then
    if not es_super_admin() then raise exception 'Solo el administrador principal elimina usuarios'; end if;
    if old.id = auth.uid() then raise exception 'No puedes eliminar tu propio usuario'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then raise exception 'Los usuarios se crean desde el panel de administración'; end if;
  if new.id is distinct from old.id or new.email is distinct from old.email
     or new.legacy_id is distinct from old.legacy_id or new.es_super_admin is distinct from old.es_super_admin then
    raise exception 'Ese dato del usuario no se puede cambiar desde la app';
  end if;
  if old.es_super_admin and old.id <> auth.uid() then
    raise exception 'No puedes modificar al administrador principal';
  end if;
  if old.id = auth.uid() and not es_super_admin() and (new.rol is distinct from old.rol
     or new.proyecto_asignado is distinct from old.proyecto_asignado or new.activo is distinct from old.activo) then
    raise exception 'No puedes cambiar tu propio rol, proyectos o estado';
  end if;
  return new;
end $$;
drop trigger if exists trg_profiles_guardia on profiles;
create trigger trg_profiles_guardia before insert or update or delete on profiles
  for each row execute function profiles_guardia();

drop policy if exists profiles_update_directivo on profiles;
create policy profiles_update_directivo on profiles for update to authenticated
  using (mi_rol() = 'Directivo' and mis_proyectos() is null)
  with check (mi_rol() = 'Directivo' and mis_proyectos() is null);
drop policy if exists profiles_delete_directivo on profiles;
create policy profiles_delete_directivo on profiles for delete to authenticated
  using (es_super_admin());

-- ═══ S6 / S7: tabla vieja `usuarios` y funciones abiertas ═══════════════════
drop policy if exists usuarios_todo on usuarios;
revoke all on usuarios from anon, authenticated;
revoke execute on function public.crear_usuario(text, text) from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in
             ('crear_usuario','editar_usuario','listar_usuarios','regenerar_pin','set_usuario_activo',
              'verificar_pin','registrar_intento_fallido','intentos_restantes','ip_actual')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'oe_recalcular'
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- mis_proyectos sin search_path fijo.
alter function public.mis_proyectos() set search_path = public;

-- ═══ S5: intentos de login atómicos ════════════════════════════════════════
-- Reserva el intento ANTES de verificar el PIN, con candado por persona e IP:
-- peticiones en paralelo ya no se saltan el límite. Si el PIN es correcto, el
-- servidor borra los intentos de esa persona.
create or replace function public.login_reservar_intento(p_profile uuid, p_ip text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_desde timestamptz := now() - interval '15 minutes';
  v_persona int; v_ip int; v_seg int := 0; v_primero timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('login:' || p_profile::text));
  if p_ip is not null then perform pg_advisory_xact_lock(hashtext('login-ip:' || p_ip)); end if;
  select count(*), min(creado_at) into v_persona, v_primero from login_intentos where profile_id = p_profile and creado_at >= v_desde;
  if v_persona >= 5 then
    v_seg := greatest(1, ceil(extract(epoch from (v_primero + interval '15 minutes' - now())))::int);
  end if;
  if p_ip is not null then
    select count(*), min(creado_at) into v_ip, v_primero from login_intentos where ip = p_ip and creado_at >= v_desde;
    if v_ip >= 20 then
      v_seg := greatest(v_seg, 1, ceil(extract(epoch from (v_primero + interval '15 minutes' - now())))::int);
    end if;
  end if;
  if v_seg > 0 then return json_build_object('segundos', v_seg, 'fallos', v_persona); end if;
  if not exists (select 1 from profiles where id = p_profile) then return json_build_object('segundos', 0, 'fallos', 0); end if;
  insert into login_intentos (profile_id, ip) values (p_profile, p_ip);
  return json_build_object('segundos', 0, 'fallos', v_persona);
end $$;
revoke execute on function public.login_reservar_intento(uuid, text) from public, anon, authenticated;
grant execute on function public.login_reservar_intento(uuid, text) to service_role;

-- ═══ S4: contraseñas viejas (derivables) ═══════════════════════════════════
-- Se guarda aparte el hash actual de cada usuario para que su PIN siga
-- sirviendo en el login del servidor; luego (20261217e) la contraseña de
-- Supabase Auth se reemplaza por una aleatoria, así ya no se puede adivinar
-- directamente contra Auth. El primer login exitoso deja la contraseña nueva.
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
create table if not exists privado.auth_legado (user_id uuid primary key, hash text not null, guardado_at timestamptz not null default now());
revoke all on privado.auth_legado from public, anon, authenticated;

create or replace function public.verificar_password_legado(p_user_id uuid, p_password text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select l.hash = extensions.crypt(p_password, l.hash) from privado.auth_legado l where l.user_id = p_user_id), false);
$$;
create or replace function public.borrar_password_legado(p_user_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from privado.auth_legado where user_id = p_user_id;
$$;
revoke execute on function public.verificar_password_legado(uuid, text) from public, anon, authenticated;
revoke execute on function public.borrar_password_legado(uuid) from public, anon, authenticated;
grant execute on function public.verificar_password_legado(uuid, text) to service_role;
grant execute on function public.borrar_password_legado(uuid) to service_role;

-- ═══ Informes: se crean a nombre de quien entra (Directivo puede por otro) ═══
drop policy if exists reports_insert_authenticated on reports;
create policy reports_insert_authenticated on reports for insert to authenticated
  with check ((mis_proyectos() is null or (data->>'project') = any (mis_proyectos()))
    and (mi_rol() = 'Directivo' or (data->>'author') = (select nombre from profiles where id = auth.uid())));

-- ═══ Plan semanal: una vez enviado queda fijo (solo se agrega la revisión) ═══
create or replace function public.planes_sin_motivo(a jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(a) = 'array'
    then coalesce((select jsonb_agg(case when jsonb_typeof(x) = 'object' then x - 'motivo' else x end order by o)
                   from jsonb_array_elements(a) with ordinality t(x, o)), '[]'::jsonb)
    else a end;
$$;
create or replace function public.planes_semanales_fijo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(mi_rol(), '') = 'Directivo' then return new; end if;
  -- El motivo de una actividad no cumplida sí se puede escribir después.
  if old.estado like 'enviado%' and (planes_sin_motivo(new.actividades) is distinct from planes_sin_motivo(old.actividades)
     or new.estado is distinct from old.estado or new.semana is distinct from old.semana
     or new.project is distinct from old.project or new.enviado_at is distinct from old.enviado_at) then
    raise exception 'El plan ya fue enviado y quedó fijo; pídele a un Directivo si hay que corregirlo';
  end if;
  return new;
end $$;
drop trigger if exists trg_planes_semanales_fijo on planes_semanales;
create trigger trg_planes_semanales_fijo before update on planes_semanales
  for each row execute function planes_semanales_fijo();

-- ═══ P6: Mi Casa — el 56 % y los datos del contrato solo los toca un Directivo ═══
create or replace function public.oe_casas_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if tg_op = 'INSERT' then
    new.inicio_aprobado_por_nombre := null; new.inicio_aprobado_at := null;
    if new.estado in ('aprobada','construccion','entregada') then new.estado := 'recaudo'; end if;
    if coalesce(mi_rol(), '') <> 'Directivo' and auth.uid() is not null then new.umbral_pct := 56; end if;
    return new;
  end if;
  if new.estado = 'aprobada' and old.estado is distinct from 'aprobada' and old.estado in ('recaudo','lista') then
    if coalesce(mi_rol(), '') <> 'Directivo' then raise exception 'Solo un Directivo aprueba el inicio de la construcción'; end if;
    select * into e from oe_casa_estado(new.id);
    if e.pct < new.umbral_pct then raise exception 'El cliente lleva % %% del contrato y se necesita % %%', e.pct, new.umbral_pct; end if;
    if e.vencido > 0 and coalesce(trim(new.inicio_aprobado_nota), '') = '' then
      raise exception 'El cliente tiene cuotas vencidas: escribe en la nota por qué se aprueba igual';
    end if;
    new.inicio_aprobado_por_nombre := (select nombre from profiles where id = auth.uid());
    new.inicio_aprobado_at := now();
  elsif new.estado in ('construccion','entregada') and old.inicio_aprobado_at is null then
    raise exception 'Primero un Directivo debe aprobar el inicio de la construcción';
  else
    new.inicio_aprobado_por_nombre := old.inicio_aprobado_por_nombre;
    new.inicio_aprobado_at := old.inicio_aprobado_at;
    if new.estado = 'aprobada' and old.estado = 'aprobada' then new.inicio_aprobado_nota := old.inicio_aprobado_nota; end if;
  end if;
  if (new.umbral_pct is distinct from old.umbral_pct or new.valor_casa is distinct from old.valor_casa
      or new.valor_lote is distinct from old.valor_lote or new.lote_pagado is distinct from old.lote_pagado
      or new.valor_casa_actualizado is distinct from old.valor_casa_actualizado)
     and auth.uid() is not null and coalesce(mi_rol(), '') <> 'Directivo' then
    raise exception 'Cambiar valores del contrato, lo pagado del lote o el %% de inicio solo lo hace un Directivo';
  end if;
  return new;
end $$;

-- ═══ P7: Obras externas — con OC aprobada, los ítems originales quedan fijos ═══
-- (los ítems de órdenes de cambio sí se pueden agregar; un Directivo puede corregir).
create or replace function public.oe_obra_items_fijos() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_obra uuid := coalesce(new.obra_id, old.obra_id);
begin
  if auth.uid() is null or coalesce(mi_rol(), '') = 'Directivo' then return coalesce(new, old); end if;
  if not oe_obra_tiene_oc(v_obra) then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.orden_cambio_id is null then raise exception 'La OC del cliente ya está aprobada: no se pueden quitar actividades'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.orden_cambio_id is null then raise exception 'La OC del cliente ya está aprobada: las actividades nuevas van por orden de cambio'; end if;
    return new;
  end if;
  if old.orden_cambio_id is null and (new.cantidad is distinct from old.cantidad
     or new.precio_unitario is distinct from old.precio_unitario or new.obra_id is distinct from old.obra_id
     or new.orden_cambio_id is distinct from old.orden_cambio_id) then
    raise exception 'La OC del cliente ya está aprobada: cantidades y precios quedan fijos';
  end if;
  return new;
end $$;
drop trigger if exists trg_oe_obra_items_fijos on oe_obra_items;
create trigger trg_oe_obra_items_fijos before insert or update or delete on oe_obra_items
  for each row execute function oe_obra_items_fijos();

-- ═══ P8: una sola versión N por presupuesto base ═══
create unique index if not exists presupuestos_version_unica on presupuestos (base_id, version) where base_id is not null;

-- ═══ I5: ITAI — cada quien borra solo lo suyo (Miguel, todo) ═══
drop policy if exists itai_registros_delete on itai_registros;
create policy itai_registros_delete on itai_registros for delete to authenticated
  using (itai_puede_registro(tipo, equipo_id) and (itai_es_admin() or creado_por = auth.uid()));
