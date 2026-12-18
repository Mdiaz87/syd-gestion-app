-- Auditoría 17-dic (parte 2, se aplica DESPUÉS de desplegar iniciar-sesion y la
-- app con el login nuevo).

-- S4: la lista de usuarios ya no se puede leer sin entrar. La pantalla de
-- login usa usuarios_login() (solo id, nombre, rol y activo).
drop policy if exists profiles_select_public on profiles;
create policy profiles_select_authenticated on profiles for select to authenticated using (true);
revoke select on profiles from anon;
grant execute on function public.usuarios_login() to anon, authenticated;

-- S4: las contraseñas de Supabase Auth de los usuarios de la app se cambian
-- por unas aleatorias, así ya no se puede adivinar el PIN directo contra Auth
-- (el formato viejo era derivable). El hash actual queda guardado aparte y el
-- login del servidor lo acepta: nadie pierde su PIN. Al primer login exitoso
-- queda la contraseña nueva y se borra la copia.
insert into privado.auth_legado (user_id, hash)
select u.id, u.encrypted_password
from auth.users u join public.profiles p on p.id = u.id
where coalesce(u.encrypted_password, '') <> ''
on conflict (user_id) do nothing;

update auth.users u
set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf'))
where u.id in (select user_id from privado.auth_legado);

-- Una cotización = una obra (evita obras duplicadas al reintentar).
create unique index if not exists oe_obras_cotizacion_unica on oe_obras (cotizacion_id) where cotizacion_id is not null;
