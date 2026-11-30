-- Módulo "Obras externas" (2026-11-30): construcción para terceros, aparte de
-- las obras propias de SYD. Contrata y factura SYD Inversiones.
--   Parte 1: catálogo de precios (mano de obra / materiales / todo costo, con
--            análisis por insumos que se recalcula solo) y cotizador
--            (pre-cotización y cotización formal con AIU o precio final).
--   Parte 2: gestión de la obra ganada: presupuesto y cronograma, diario de
--            obra, pedidos de materiales, gastos reales, subcontratistas,
--            órdenes de cambio, actas de cobro al cliente, consultas técnicas
--            (RFI), actas de reunión, seguridad (SST) y personal con ARL.
-- Lo ven y lo trabajan los Ingenieros y los Directivos (no los coordinadores
-- ni las cuentas limitadas a un proyecto), costos y utilidades incluidos.

create or replace function public.puede_obras_externas() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(mi_rol() = any (array['Ingeniero','Directivo']) and mis_proyectos() is null, false);
$$;

-- Autor y fechas los pone la base de datos con la sesión real.
create or replace function public.oe_autor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    new.creado_nombre := (select nombre from profiles where id = auth.uid());
    new.created_at := now();
  else
    new.creado_por := old.creado_por; new.creado_nombre := old.creado_nombre; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ── PARTE 1: CATÁLOGO ─────────────────────────────────────────────────────────
create table if not exists oe_insumos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null default 'material' check (tipo in ('material','mano_obra','equipo','transporte')),
  nombre text not null,
  unidad text,
  precio numeric not null default 0,
  ejemplo boolean not null default false,   -- precio de ejemplo, por ajustar con la lista real
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_catalogo (
  id uuid primary key default gen_random_uuid(),
  capitulo text not null,
  codigo text,
  descripcion text not null,
  unidad text not null default 'm²',
  costo_mo numeric not null default 0,        -- mano de obra por unidad
  costo_material numeric not null default 0,  -- materiales por unidad (todo costo = mo + material)
  rendimiento text,                           -- ej. "12 m²/día, oficial + ayudante"
  palabras text,                              -- sinónimos para buscar / proponer
  notas text,
  activo boolean not null default true,
  ejemplo boolean not null default false,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

-- Análisis por insumos (opcional). Si una actividad lo tiene, sus costos salen de aquí.
create table if not exists oe_catalogo_apu (
  id uuid primary key default gen_random_uuid(),
  catalogo_id uuid not null references oe_catalogo(id) on delete cascade,
  insumo_id uuid not null references oe_insumos(id) on delete restrict,
  cantidad numeric not null default 0,        -- por unidad de la actividad
  desperdicio_pct numeric not null default 0
);
create index if not exists oe_catalogo_apu_cat_idx on oe_catalogo_apu (catalogo_id);
create index if not exists oe_catalogo_apu_ins_idx on oe_catalogo_apu (insumo_id);

create table if not exists oe_precios_historial (
  id bigserial primary key,
  catalogo_id uuid not null references oe_catalogo(id) on delete cascade,
  costo_mo numeric, costo_material numeric,
  por_nombre text,
  fecha timestamptz not null default now()
);
create index if not exists oe_precios_historial_cat_idx on oe_precios_historial (catalogo_id, fecha);

-- Recalcula los costos de las actividades que tienen análisis por insumos.
create or replace function public.oe_recalcular(p_catalogo uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update oe_catalogo c set
    costo_mo = round(coalesce(x.mo,0), 2),
    costo_material = round(coalesce(x.mat,0), 2)
  from (
    select a.catalogo_id,
      sum(case when i.tipo = 'mano_obra' then a.cantidad * i.precio * (1 + a.desperdicio_pct/100) else 0 end) mo,
      sum(case when i.tipo <> 'mano_obra' then a.cantidad * i.precio * (1 + a.desperdicio_pct/100) else 0 end) mat
    from oe_catalogo_apu a join oe_insumos i on i.id = a.insumo_id
    where a.catalogo_id = any (p_catalogo)
    group by a.catalogo_id
  ) x
  where c.id = x.catalogo_id
    and (c.costo_mo, c.costo_material) is distinct from (round(coalesce(x.mo,0),2), round(coalesce(x.mat,0),2));
end $$;

create or replace function public.oe_apu_cambio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform oe_recalcular(array[coalesce(new.catalogo_id, old.catalogo_id)]);
  return null;
end $$;
drop trigger if exists oe_apu_cambio on oe_catalogo_apu;
create trigger oe_apu_cambio after insert or update or delete on oe_catalogo_apu for each row execute function oe_apu_cambio();

create or replace function public.oe_insumo_precio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.precio is distinct from old.precio or new.tipo is distinct from old.tipo then
    perform oe_recalcular(array(select distinct catalogo_id from oe_catalogo_apu where insumo_id = new.id));
  end if;
  return null;
end $$;
drop trigger if exists oe_insumo_precio on oe_insumos;
create trigger oe_insumo_precio after update on oe_insumos for each row execute function oe_insumo_precio();

create or replace function public.oe_catalogo_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or (new.costo_mo, new.costo_material) is distinct from (old.costo_mo, old.costo_material) then
    insert into oe_precios_historial (catalogo_id, costo_mo, costo_material, por_nombre)
    values (new.id, new.costo_mo, new.costo_material, coalesce((select nombre from profiles where id = auth.uid()), 'Recálculo por insumos'));
  end if;
  return null;
end $$;
drop trigger if exists oe_catalogo_historial on oe_catalogo;
create trigger oe_catalogo_historial after insert or update on oe_catalogo for each row execute function oe_catalogo_historial();

-- ── CLIENTES Y COTIZACIONES ───────────────────────────────────────────────────
create table if not exists oe_clientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  nit text, contacto text, telefono text, email text, direccion text, ciudad text, notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create sequence if not exists oe_cotizacion_consecutivo start 1;
create table if not exists oe_cotizaciones (
  id uuid primary key default gen_random_uuid(),
  consecutivo int not null default nextval('oe_cotizacion_consecutivo'),
  version int not null default 1,
  base_id uuid references oe_cotizaciones(id) on delete set null,
  cliente_id uuid references oe_clientes(id) on delete set null,
  tipo text not null default 'pre' check (tipo in ('pre','formal')),
  modalidad text not null default 'todo_costo' check (modalidad in ('mano_obra','todo_costo')),
  forma_precio text not null default 'aiu' check (forma_precio in ('aiu','final')),
  titulo text not null,
  descripcion text,
  lugar text,
  admin_pct numeric not null default 10,
  imprev_pct numeric not null default 5,
  util_pct numeric not null default 10,
  iva_pct numeric not null default 19,
  validez_dias int not null default 30,
  plazo_dias int,
  forma_pago text,
  anticipo_pct numeric not null default 30,
  condiciones text,
  estado text not null default 'borrador' check (estado in ('borrador','enviada','aprobada','perdida','reemplazada')),
  motivo_perdida text,
  enviada_at timestamptz,
  decidida_at timestamptz,
  obra_id uuid,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_cotizacion_items (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references oe_cotizaciones(id) on delete cascade,
  orden int not null default 0,
  catalogo_id uuid references oe_catalogo(id) on delete set null,
  capitulo text,
  descripcion text not null,
  unidad text,
  cantidad numeric not null default 0,
  costo_mo numeric not null default 0,        -- copia del catálogo al momento de cotizar
  costo_material numeric not null default 0
);
create index if not exists oe_cotizacion_items_cot_idx on oe_cotizacion_items (cotizacion_id);

-- Una cotización enviada o decidida ya no cambia de contenido: se hace versión nueva.
create or replace function public.oe_cotizacion_items_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_estado text;
begin
  select estado into v_estado from oe_cotizaciones where id = coalesce(new.cotizacion_id, old.cotizacion_id);
  if v_estado is not null and v_estado <> 'borrador' then
    raise exception 'La cotización ya se envió: crea una versión nueva para cambiarla';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists oe_cotizacion_items_reglas on oe_cotizacion_items;
create trigger oe_cotizacion_items_reglas before insert or update or delete on oe_cotizacion_items for each row execute function oe_cotizacion_items_reglas();

create or replace function public.oe_cotizaciones_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.estado <> 'borrador'
     and (new.tipo, new.modalidad, new.forma_precio, new.admin_pct, new.imprev_pct, new.util_pct, new.iva_pct, new.cliente_id, new.titulo, new.anticipo_pct)
         is distinct from (old.tipo, old.modalidad, old.forma_precio, old.admin_pct, old.imprev_pct, old.util_pct, old.iva_pct, old.cliente_id, old.titulo, old.anticipo_pct) then
    raise exception 'La cotización ya se envió: crea una versión nueva para cambiarla';
  end if;
  if tg_op = 'UPDATE' and old.estado = 'reemplazada' and new.estado <> 'reemplazada' then
    raise exception 'Esta versión fue reemplazada';
  end if;
  if tg_op = 'UPDATE' and new.estado = 'enviada' and old.estado = 'borrador' then new.enviada_at := now(); end if;
  if tg_op = 'UPDATE' and new.estado in ('aprobada','perdida') and old.estado is distinct from new.estado then new.decidida_at := now(); end if;
  return new;
end $$;
drop trigger if exists oe_cotizaciones_reglas on oe_cotizaciones;
create trigger oe_cotizaciones_reglas before update on oe_cotizaciones for each row execute function oe_cotizaciones_reglas();

create or replace function public.oe_cotizaciones_borrar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.estado <> 'borrador' then raise exception 'Solo se puede borrar una cotización en borrador'; end if;
  return old;
end $$;
drop trigger if exists oe_cotizaciones_borrar on oe_cotizaciones;
create trigger oe_cotizaciones_borrar before delete on oe_cotizaciones for each row execute function oe_cotizaciones_borrar();

-- ── PARTE 2: OBRAS ────────────────────────────────────────────────────────────
create table if not exists oe_obras (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references oe_clientes(id) on delete set null,
  cotizacion_id uuid references oe_cotizaciones(id) on delete set null,
  nombre text not null,
  direccion text,
  estado text not null default 'por_iniciar' check (estado in ('por_iniciar','en_ejecucion','suspendida','terminada','liquidada')),
  fecha_inicio date,
  fecha_fin date,
  responsable_id uuid references profiles(id) on delete set null,
  responsable_nombre text,
  -- Condiciones económicas (copiadas de la cotización ganada)
  modalidad text not null default 'todo_costo',
  forma_precio text not null default 'aiu',
  admin_pct numeric not null default 0,
  imprev_pct numeric not null default 0,
  util_pct numeric not null default 0,
  iva_pct numeric not null default 0,
  anticipo_pct numeric not null default 0,
  anticipo_recibido_at date,
  retencion_pct numeric not null default 5,   -- retención de garantía en cada acta
  notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table oe_cotizaciones drop constraint if exists oe_cotizaciones_obra_fk;
alter table oe_cotizaciones add constraint oe_cotizaciones_obra_fk foreign key (obra_id) references oe_obras(id) on delete set null;

create table if not exists oe_obra_items (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  orden int not null default 0,
  capitulo text,
  descripcion text not null,
  unidad text,
  cantidad numeric not null default 0,
  precio_unitario numeric not null default 0,  -- de venta (antes de AIU si la obra es por AIU)
  costo_unitario numeric not null default 0,   -- costo directo presupuestado
  fecha_inicio date,
  fecha_fin date,
  orden_cambio_id uuid
);
create index if not exists oe_obra_items_obra_idx on oe_obra_items (obra_id);

create table if not exists oe_diarios (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  fecha date not null,
  clima text,
  personal int,
  actividades jsonb not null default '[]',    -- [{item_id, cantidad, nota}]
  novedades text,
  fotos jsonb not null default '[]',
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists oe_diarios_obra_idx on oe_diarios (obra_id, fecha);

create table if not exists oe_subcontratos (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  subcontratista text not null,
  nit text, telefono text,
  objeto text,
  valor numeric not null default 0,
  retencion_pct numeric not null default 5,
  poliza_numero text, poliza_aseguradora text, poliza_vence date,
  estado text not null default 'activo' check (estado in ('activo','terminado','liquidado')),
  notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_pedidos (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  item_id uuid references oe_obra_items(id) on delete set null,
  material text not null,
  unidad text, cantidad numeric,
  proveedor text,
  valor_estimado numeric,
  valor_real numeric,
  fecha_necesaria date,
  estado text not null default 'solicitado' check (estado in ('solicitado','aprobado','comprado','entregado','rechazado')),
  aprobado_por_nombre text,
  notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

-- Gastos reales de la obra (la base de la utilidad real). Un pago a un
-- subcontratista o la compra de un pedido también quedan aquí.
create table if not exists oe_gastos (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  fecha date not null default current_date,
  tipo text not null default 'material' check (tipo in ('material','mano_obra','subcontrato','equipo','transporte','otro')),
  item_id uuid references oe_obra_items(id) on delete set null,
  subcontrato_id uuid references oe_subcontratos(id) on delete set null,
  pedido_id uuid references oe_pedidos(id) on delete set null,
  descripcion text not null,
  proveedor text,
  valor numeric not null default 0,
  soporte_url text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists oe_gastos_obra_idx on oe_gastos (obra_id);

create table if not exists oe_ordenes_cambio (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  numero int not null default 1,
  descripcion text not null,
  motivo text,
  items jsonb not null default '[]',          -- [{descripcion, unidad, cantidad, precio_unitario, costo_unitario, capitulo}]
  dias_adicionales int not null default 0,
  estado text not null default 'propuesta' check (estado in ('propuesta','aprobada','rechazada')),
  aprobado_cliente_por text,                  -- nombre de quien aprobó por el cliente
  aprobado_at timestamptz,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table oe_obra_items drop constraint if exists oe_obra_items_oc_fk;
alter table oe_obra_items add constraint oe_obra_items_oc_fk foreign key (orden_cambio_id) references oe_ordenes_cambio(id) on delete set null;

create table if not exists oe_actas_cobro (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  numero int not null default 1,
  fecha date not null default current_date,
  periodo text,
  items jsonb not null default '[]',          -- [{item_id, cantidad}] ejecutado que se cobra en este corte
  base numeric not null default 0,            -- Σ cantidad × precio unitario
  total numeric not null default 0,           -- con AIU / IVA
  amortizacion numeric not null default 0,    -- anticipo que se descuenta
  retencion numeric not null default 0,       -- retención de garantía
  neto numeric not null default 0,            -- lo que paga el cliente
  estado text not null default 'borrador' check (estado in ('borrador','enviada','aprobada','pagada')),
  pagada_at date,
  notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_rfi (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  numero int not null default 1,
  pregunta text not null,
  dirigido_a text,
  responsable text,
  fecha_limite date,
  respuesta text,
  estado text not null default 'abierta' check (estado in ('abierta','respondida','cerrada')),
  adjunto_url text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_actas_reunion (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  fecha date not null default current_date,
  asistentes text,
  temas text,
  compromisos jsonb not null default '[]',    -- [{texto, responsable, fecha, hecho}]
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_sst (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  fecha date not null default current_date,
  tipo text not null default 'charla' check (tipo in ('charla','inspeccion','incidente','entrega_epp')),
  descripcion text not null,
  asistentes text,
  acciones text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_personal (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references oe_obras(id) on delete cascade,
  nombre text not null,
  cedula text,
  cargo text,
  empresa text,                               -- SYD o el subcontratista
  arl_hasta date,                             -- vigencia de la afiliación / pago ARL
  pila_mes text,                              -- último mes de seguridad social pagado (AAAA-MM)
  activo boolean not null default true,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

-- ── PERMISOS Y AUTOR ──────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['oe_insumos','oe_catalogo','oe_catalogo_apu','oe_precios_historial','oe_clientes','oe_cotizaciones',
    'oe_cotizacion_items','oe_obras','oe_obra_items','oe_diarios','oe_subcontratos','oe_pedidos','oe_gastos',
    'oe_ordenes_cambio','oe_actas_cobro','oe_rfi','oe_actas_reunion','oe_sst','oe_personal'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_rw', t);
    execute format('create policy %I on %I for all to authenticated using (puede_obras_externas()) with check (puede_obras_externas())', t || '_rw', t);
  end loop;
  foreach t in array array['oe_insumos','oe_catalogo','oe_clientes','oe_cotizaciones','oe_obras','oe_diarios','oe_subcontratos',
    'oe_pedidos','oe_gastos','oe_ordenes_cambio','oe_actas_cobro','oe_rfi','oe_actas_reunion','oe_sst','oe_personal'] loop
    execute format('drop trigger if exists %I on %I', t || '_autor', t);
    execute format('create trigger %I before insert or update on %I for each row execute function oe_autor()', t || '_autor', t);
  end loop;
end $$;

-- El historial de precios solo lo escribe el trigger.
drop policy if exists oe_precios_historial_rw on oe_precios_historial;
create policy oe_precios_historial_r on oe_precios_historial for select to authenticated using (puede_obras_externas());

-- Aprobar o rechazar un pedido de materiales: solo un Directivo.
create or replace function public.oe_pedidos_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado in ('aprobado','rechazado') and (tg_op = 'INSERT' or old.estado is distinct from new.estado) then
    if mi_rol() <> 'Directivo' then raise exception 'Solo un Directivo aprueba o rechaza pedidos de materiales'; end if;
    new.aprobado_por_nombre := (select nombre from profiles where id = auth.uid());
  elsif tg_op = 'UPDATE' then
    new.aprobado_por_nombre := old.aprobado_por_nombre;
  else
    new.aprobado_por_nombre := null;
  end if;
  if tg_op = 'UPDATE' and old.estado = 'solicitado' and new.estado in ('comprado','entregado') then
    raise exception 'El pedido debe aprobarse antes de comprarlo';
  end if;
  return new;
end $$;
drop trigger if exists oe_pedidos_reglas on oe_pedidos;
create trigger oe_pedidos_reglas before insert or update on oe_pedidos for each row execute function oe_pedidos_reglas();
