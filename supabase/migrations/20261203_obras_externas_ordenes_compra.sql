-- Obras externas: ÓRDENES DE COMPRA del cliente (pedido de Miguel, 2026-12-03).
-- "Sin el aprobado de la orden de compra por parte del cliente o tercero los
-- ingenieros no pueden proceder a trabajar."
--
-- Una orden de compra (OC) cubre actividades de la obra con su cantidad. El
-- cliente la aprueba de dos formas:
--   1. enlace: el ingeniero la "envía" y la app genera un enlace único; el
--      cliente la abre (sin usuario), escribe nombre y documento y aprueba o
--      rechaza. Lo guarda la función oe-oc-cliente.
--   2. soporte: el cliente firmó la OC en papel o mandó su propia OC por correo;
--      un DIRECTIVO la registra como aprobada adjuntando el soporte.
-- Sin una OC aprobada la base de datos no deja: iniciar la obra, registrar
-- diarios, pedidos, gastos ni subcontratos; y en el diario solo se pueden
-- registrar actividades cubiertas, sin pasarse de la cantidad aprobada.

create table if not exists oe_ordenes_compra (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  numero int not null default 1,
  numero_cliente text,                         -- consecutivo de la OC del cliente, si tiene
  fecha date not null default current_date,
  descripcion text,
  items jsonb not null default '[]',           -- [{item_id, descripcion, unidad, cantidad, precio_unitario}]
  base numeric not null default 0,
  total numeric not null default 0,            -- con AIU / IVA de la obra
  estado text not null default 'borrador' check (estado in ('borrador','enviada','aprobada','rechazada','anulada')),
  token text unique,
  token_vence timestamptz,
  enviada_at timestamptz,
  aprobado_medio text check (aprobado_medio in ('enlace','soporte')),
  aprobado_por_nombre text,                    -- quien aprobó o rechazó por el cliente
  aprobado_por_documento text,
  aprobado_por_cargo text,
  aprobado_at timestamptz,
  aprobado_ip text,
  motivo_rechazo text,
  soporte_url text,                            -- OC firmada / correo del cliente (aprobación con soporte)
  registrado_por_nombre text,                  -- Directivo que registró la aprobación con soporte
  anulada_motivo text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists oe_ordenes_compra_obra_idx on oe_ordenes_compra (obra_id);

alter table oe_ordenes_compra enable row level security;
drop policy if exists oe_ordenes_compra_rw on oe_ordenes_compra;
create policy oe_ordenes_compra_rw on oe_ordenes_compra for all to authenticated using (puede_obras_externas()) with check (puede_obras_externas());
drop trigger if exists oe_ordenes_compra_autor on oe_ordenes_compra;
create trigger oe_ordenes_compra_autor before insert or update on oe_ordenes_compra for each row execute function oe_autor();

-- Reglas del ciclo de la OC.
create or replace function public.oe_oc_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  servidor boolean := coalesce(auth.role(), '') = 'service_role';
  enviando boolean := coalesce(current_setting('oe.oc_enviar', true), '') = '1';
  directivo boolean := coalesce(mi_rol(), '') = 'Directivo';
begin
  if tg_op = 'DELETE' then
    if old.estado <> 'borrador' and not servidor then raise exception 'Solo se puede borrar una orden de compra en borrador'; end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if not servidor then
      new.estado := 'borrador'; new.token := null; new.token_vence := null; new.enviada_at := null;
      new.aprobado_medio := null; new.aprobado_por_nombre := null; new.aprobado_por_documento := null; new.aprobado_por_cargo := null;
      new.aprobado_at := null; new.aprobado_ip := null; new.motivo_rechazo := null; new.registrado_por_nombre := null; new.anulada_motivo := null;
    end if;
    return new;
  end if;

  if servidor then return new; end if;  -- la función del enlace ya validó todo

  -- Los datos de aprobación y el enlace solo los pone el sistema.
  if not enviando then
    new.token := old.token; new.token_vence := old.token_vence; new.enviada_at := old.enviada_at;
  end if;

  -- Contenido bloqueado una vez enviada.
  if old.estado <> 'borrador' and (new.items is distinct from old.items or new.base is distinct from old.base or new.total is distinct from old.total
      or new.descripcion is distinct from old.descripcion or new.numero is distinct from old.numero or new.obra_id is distinct from old.obra_id
      or new.numero_cliente is distinct from old.numero_cliente or new.fecha is distinct from old.fecha) then
    raise exception 'La orden de compra ya se envió al cliente: no se puede modificar. Retírala del envío o haz una nueva.';
  end if;

  if new.estado is distinct from old.estado then
    if old.estado = 'borrador' and new.estado = 'enviada' then
      if not enviando then raise exception 'Usa el botón "Enviar al cliente"'; end if;
    elsif old.estado = 'enviada' and new.estado = 'borrador' then
      new.token := null; new.token_vence := null; new.enviada_at := null;    -- el enlace deja de servir
    elsif old.estado in ('borrador','enviada') and new.estado in ('aprobada','rechazada') then
      if not directivo then raise exception 'La orden de compra la aprueba el cliente por el enlace. Registrarla con soporte solo lo puede hacer un Directivo.'; end if;
      if coalesce(trim(new.soporte_url), '') = '' then raise exception 'Adjunta el soporte (OC firmada o correo del cliente)'; end if;
      if coalesce(trim(new.aprobado_por_nombre), '') = '' then raise exception 'Falta el nombre de quien aprobó por el cliente'; end if;
      new.aprobado_medio := 'soporte'; new.aprobado_at := now(); new.aprobado_ip := null;
      new.registrado_por_nombre := (select nombre from profiles where id = auth.uid());
      new.token := null; new.token_vence := null;
      return new;
    elsif old.estado = 'aprobada' and new.estado = 'anulada' then
      if not directivo then raise exception 'Solo un Directivo anula una orden de compra aprobada'; end if;
      if coalesce(trim(new.anulada_motivo), '') = '' then raise exception 'Escribe el motivo de la anulación'; end if;
      return new;
    else
      raise exception 'Cambio de estado no permitido (% → %)', old.estado, new.estado;
    end if;
  end if;

  -- Fuera de esas transiciones, los datos de aprobación no se tocan.
  new.aprobado_medio := old.aprobado_medio; new.aprobado_por_nombre := old.aprobado_por_nombre; new.aprobado_por_documento := old.aprobado_por_documento;
  new.aprobado_por_cargo := old.aprobado_por_cargo; new.aprobado_at := old.aprobado_at; new.aprobado_ip := old.aprobado_ip;
  new.motivo_rechazo := old.motivo_rechazo; new.registrado_por_nombre := old.registrado_por_nombre;
  if new.estado <> 'anulada' then new.anulada_motivo := old.anulada_motivo; end if;
  if new.estado = 'borrador' then new.soporte_url := new.soporte_url; else new.soporte_url := old.soporte_url; end if;
  return new;
end $$;
drop trigger if exists oe_oc_reglas on oe_ordenes_compra;
create trigger oe_oc_reglas before insert or update or delete on oe_ordenes_compra for each row execute function oe_oc_reglas();

-- "Enviar al cliente": genera el enlace (vale 30 días) y bloquea la OC.
create or replace function public.oe_oc_enviar(p_id uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text; o oe_ordenes_compra;
begin
  if not puede_obras_externas() then raise exception 'Sin permiso'; end if;
  select * into o from oe_ordenes_compra where id = p_id;
  if o.id is null then raise exception 'No existe la orden de compra'; end if;
  if o.estado not in ('borrador','enviada') then raise exception 'La orden de compra ya está %', o.estado; end if;
  if jsonb_array_length(o.items) = 0 then raise exception 'La orden de compra no tiene actividades'; end if;
  t := encode(gen_random_bytes(24), 'hex');
  perform set_config('oe.oc_enviar', '1', true);
  update oe_ordenes_compra set estado = 'enviada', token = t, token_vence = now() + interval '30 days', enviada_at = now() where id = p_id;
  perform set_config('oe.oc_enviar', '', true);
  return t;
end $$;
revoke all on function public.oe_oc_enviar(uuid) from public, anon;
grant execute on function public.oe_oc_enviar(uuid) to authenticated;

-- ── LO QUE HABILITA UNA OC APROBADA ──────────────────────────────────────────
create or replace function public.oe_obra_tiene_oc(p_obra uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from oe_ordenes_compra where obra_id = p_obra and estado = 'aprobada');
$$;

create or replace function public.oe_cantidad_autorizada(p_item uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum((x->>'cantidad')::numeric), 0)
  from oe_ordenes_compra oc, jsonb_array_elements(oc.items) x
  where oc.estado = 'aprobada' and x->>'item_id' = p_item::text;
$$;

create or replace function public.oe_requiere_oc() returns trigger
language plpgsql security definer set search_path = public as $$
declare a jsonb; it record; autorizado numeric; ejecutado numeric;
begin
  if tg_table_name = 'oe_obras' then
    if new.estado = 'en_ejecucion' and old.estado is distinct from new.estado and not oe_obra_tiene_oc(new.id) then
      raise exception 'No se puede iniciar la obra: falta la orden de compra aprobada por el cliente';
    end if;
    return new;
  end if;

  if not oe_obra_tiene_oc(new.obra_id) then
    raise exception 'Esta obra no tiene una orden de compra aprobada por el cliente: no se puede registrar trabajo, pedidos, gastos ni subcontratos';
  end if;

  if tg_table_name = 'oe_diarios' then
    for a in select * from jsonb_array_elements(coalesce(new.actividades, '[]'::jsonb)) loop
      if coalesce(a->>'item_id', '') = '' then continue; end if;
      select id, descripcion, unidad into it from oe_obra_items where id = (a->>'item_id')::uuid;
      autorizado := oe_cantidad_autorizada((a->>'item_id')::uuid);
      if autorizado <= 0 then
        raise exception '"%" no tiene orden de compra aprobada por el cliente', coalesce(it.descripcion, 'La actividad');
      end if;
      select coalesce(sum((x->>'cantidad')::numeric), 0) into ejecutado
      from oe_diarios dd, jsonb_array_elements(dd.actividades) x
      where dd.obra_id = new.obra_id and dd.id <> new.id and x->>'item_id' = a->>'item_id';
      -- también suma otras líneas de este mismo diario con la misma actividad
      select ejecutado + coalesce(sum((x->>'cantidad')::numeric), 0) into ejecutado
      from jsonb_array_elements(new.actividades) x where x->>'item_id' = a->>'item_id';
      if ejecutado > autorizado + 0.0001 then
        raise exception '"%": con este registro van % % y la orden de compra aprobada cubre %. Pide al cliente una OC por la diferencia.',
          it.descripcion, round(ejecutado, 2), coalesce(it.unidad, ''), round(autorizado, 2);
      end if;
      -- evita repetir el chequeo de la misma actividad
    end loop;
  elsif tg_table_name in ('oe_pedidos', 'oe_gastos') then
    if new.item_id is not null and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id) and oe_cantidad_autorizada(new.item_id) <= 0 then
      raise exception '"%" no tiene orden de compra aprobada por el cliente', (select descripcion from oe_obra_items where id = new.item_id);
    end if;
  elsif tg_table_name = 'oe_actas_cobro' then
    for a in select * from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) loop
      if coalesce((a->>'cantidad')::numeric, 0) > 0 and oe_cantidad_autorizada((a->>'item_id')::uuid) <= 0 then
        raise exception '"%" no tiene orden de compra aprobada: no se puede cobrar', (select descripcion from oe_obra_items where id = (a->>'item_id')::uuid);
      end if;
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists oe_obras_requiere_oc on oe_obras;
create trigger oe_obras_requiere_oc before update on oe_obras for each row execute function oe_requiere_oc();
drop trigger if exists oe_diarios_requiere_oc on oe_diarios;
create trigger oe_diarios_requiere_oc before insert or update on oe_diarios for each row execute function oe_requiere_oc();
drop trigger if exists oe_pedidos_requiere_oc on oe_pedidos;
create trigger oe_pedidos_requiere_oc before insert on oe_pedidos for each row execute function oe_requiere_oc();
drop trigger if exists oe_gastos_requiere_oc on oe_gastos;
create trigger oe_gastos_requiere_oc before insert or update of item_id on oe_gastos for each row execute function oe_requiere_oc();
drop trigger if exists oe_subcontratos_requiere_oc on oe_subcontratos;
create trigger oe_subcontratos_requiere_oc before insert on oe_subcontratos for each row execute function oe_requiere_oc();
drop trigger if exists oe_actas_requiere_oc on oe_actas_cobro;
create trigger oe_actas_requiere_oc before insert or update of items on oe_actas_cobro for each row execute function oe_requiere_oc();
