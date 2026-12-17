-- Corrección de permisos ITAI (revisión de seguridad, 17-dic):
-- 1) Las políticas preguntaban por el tipo del equipo con un subquery que
--    también pasa por RLS: un no-admin no ve el carro, el subquery salía
--    vacío y lo dejaba registrar/ver/borrar gastos del carro de Jacoba.
--    Ahora se pregunta con una función security definer.
-- 2) Al editar un registro propio se podía mover al carro (sin chequeo).
-- 3) creado_por / creado_nombre los ponía el navegador: se podía firmar como
--    otro. Ahora los pone un trigger con el usuario de la sesión.

create or replace function itai_es_carro(eq text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from itai_equipos where id = eq and tipo = 'carro');
$$;

create or replace function itai_puede_registro(t text, eq text) returns boolean
language sql stable security definer set search_path = public as $$
  select itai_es_admin() or (itai_es_miembro() and t <> 'dia_carro' and not itai_es_carro(eq));
$$;

drop policy if exists itai_registros_select on itai_registros;
drop policy if exists itai_registros_insert on itai_registros;
drop policy if exists itai_registros_update on itai_registros;
drop policy if exists itai_registros_delete on itai_registros;

create policy itai_registros_select on itai_registros for select to authenticated
  using (itai_puede_registro(tipo, equipo_id));
create policy itai_registros_insert on itai_registros for insert to authenticated
  with check (itai_puede_registro(tipo, equipo_id));
create policy itai_registros_update on itai_registros for update to authenticated
  using (itai_puede_registro(tipo, equipo_id) and (itai_es_admin() or creado_por = auth.uid()))
  with check (itai_puede_registro(tipo, equipo_id) and (itai_es_admin() or creado_por = auth.uid()));
create policy itai_registros_delete on itai_registros for delete to authenticated
  using (itai_puede_registro(tipo, equipo_id));

create or replace function itai_registros_autor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    new.creado_nombre := (select nombre from profiles where id = auth.uid());
    new.created_at := now();
  else
    new.creado_por := old.creado_por;
    new.creado_nombre := old.creado_nombre;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists itai_registros_autor on itai_registros;
create trigger itai_registros_autor before insert or update on itai_registros
  for each row execute function itai_registros_autor();
