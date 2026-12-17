-- Módulo ITAI Equipos (17-dic-2026): control de flota y maquinaria de ITAI.
-- Viene del artefacto "Itai Equipos — App Oficial v4" (claude.ai, 9-sep),
-- que no guardaba nada. Solo lo ven Miguel, Iván y Felipe (pedido de Miguel).
-- Ganancias: Miguel ve todo; cada miembro ve solo su parte en los equipos
-- donde es socio. El carro de plataforma (de Jacoba) solo lo ve Miguel.

create table if not exists itai_miembros (
  profile_id uuid primary key references profiles(id) on delete cascade,
  es_admin boolean not null default false
);

create or replace function itai_es_miembro() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from itai_miembros where profile_id = auth.uid());
$$;
create or replace function itai_es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from itai_miembros where profile_id = auth.uid() and es_admin);
$$;

create table if not exists itai_equipos (
  id text primary key,
  tipo text not null check (tipo in ('volqueta','maquinaria','carro')),
  nombre text not null,
  placa text,
  descripcion text,
  conductor text,            -- conductor u operador habitual
  responsable text,
  propietario text,
  tarifa_diaria numeric,     -- carros de plataforma
  pago_hora_operador numeric not null default 0,
  gps_app text,
  soat_vence date,
  tecno_vence date,
  seguro_vence date,
  activo boolean not null default true,
  orden int not null default 0
);

create table if not exists itai_sociedades (
  id uuid primary key default gen_random_uuid(),
  equipo_id text not null references itai_equipos(id) on delete cascade,
  socio_nombre text not null,
  socio_id uuid references profiles(id),
  pct numeric not null check (pct > 0 and pct <= 100)
);

create table if not exists itai_config (
  clave text primary key,
  valor jsonb not null
);

-- Todos los registros de la operación en una tabla: viaje, jornada,
-- combustible, mantenimiento, evidencia, imprevisto y dia_carro.
create table if not exists itai_registros (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('viaje','jornada','combustible','mantenimiento','evidencia','imprevisto','dia_carro')),
  equipo_id text references itai_equipos(id),
  fecha date not null,
  costo numeric not null default 0,
  datos jsonb not null default '{}',
  creado_por uuid default auth.uid(),
  creado_nombre text,
  created_at timestamptz not null default now()
);
create index if not exists itai_registros_fecha on itai_registros (fecha);
create index if not exists itai_registros_equipo on itai_registros (equipo_id, tipo);

alter table itai_miembros enable row level security;
alter table itai_equipos enable row level security;
alter table itai_sociedades enable row level security;
alter table itai_config enable row level security;
alter table itai_registros enable row level security;

create policy itai_miembros_select on itai_miembros for select to authenticated using (itai_es_miembro());

create policy itai_equipos_select on itai_equipos for select to authenticated
  using (itai_es_admin() or (itai_es_miembro() and tipo <> 'carro'));
create policy itai_equipos_admin on itai_equipos for all to authenticated
  using (itai_es_admin()) with check (itai_es_admin());

create policy itai_sociedades_select on itai_sociedades for select to authenticated
  using (itai_es_admin() or (itai_es_miembro() and socio_id = auth.uid()));
create policy itai_sociedades_admin on itai_sociedades for all to authenticated
  using (itai_es_admin()) with check (itai_es_admin());

create policy itai_config_select on itai_config for select to authenticated using (itai_es_miembro());
create policy itai_config_admin on itai_config for all to authenticated
  using (itai_es_admin()) with check (itai_es_admin());

create policy itai_registros_select on itai_registros for select to authenticated
  using (itai_es_admin() or (itai_es_miembro() and tipo <> 'dia_carro'
    and not exists (select 1 from itai_equipos e where e.id = equipo_id and e.tipo = 'carro')));
create policy itai_registros_insert on itai_registros for insert to authenticated
  with check (itai_es_admin() or (itai_es_miembro() and tipo <> 'dia_carro'
    and not exists (select 1 from itai_equipos e where e.id = equipo_id and e.tipo = 'carro')));
create policy itai_registros_update on itai_registros for update to authenticated
  using (itai_es_admin() or (itai_es_miembro() and creado_por = auth.uid()))
  with check (itai_es_admin() or (itai_es_miembro() and creado_por = auth.uid()));
create policy itai_registros_delete on itai_registros for delete to authenticated
  using (itai_es_admin() or (itai_es_miembro() and tipo <> 'dia_carro'
    and not exists (select 1 from itai_equipos e where e.id = equipo_id and e.tipo = 'carro')));

-- ── Datos iniciales (los del artefacto) ──────────────────────────────────────
insert into itai_miembros (profile_id, es_admin) values
  ('8851c998-4d08-4835-b8a6-65a69dce88c2', true),   -- Miguel
  ('cd54a3e2-0ce3-4562-8f0a-857698dc9db2', false),  -- Iván
  ('85524f2b-b676-412a-a5b1-777f3bed9d49', false)   -- Felipe
on conflict do nothing;

insert into itai_equipos (id, tipo, nombre, placa, descripcion, conductor, responsable, orden) values
  ('htj479','volqueta','HTJ 479 — Doble Amarilla','HTJ 479','Doble Amarilla','Inmer','Miguel',1),
  ('uaa919','volqueta','UAA 919 — Doble Roja','UAA 919','Doble Roja','El Menor','Iván',2),
  ('rei967','volqueta','REI 967 — Chevrolet Verde','REI 967','Chevrolet Verde','José Benito','Iván',3),
  ('pbb853','volqueta','PBB 853 — Chevrolet Roja','PBB 853','Chevrolet Roja','Silvio','Miguel',4),
  ('minicargador','maquinaria','Mini Cargador CAT',null,null,'Jhoset','Felipe',5),
  ('d5hcabinado','maquinaria','D5H Cabinado',null,null,'Porto','Iván',6),
  ('d5hnormal','maquinaria','D5H Normal',null,null,'Gabriel','Gabrielito',7)
on conflict (id) do nothing;
insert into itai_equipos (id, tipo, nombre, placa, descripcion, conductor, propietario, tarifa_diaria, gps_app, orden) values
  ('gwm888','carro','GWM 888 — Volkswagen Virtus','GWM 888','Volkswagen Virtus Comfortline','José Castro','Jacoba Nieuwhof',100000,'GPSSEC',8)
on conflict (id) do nothing;

insert into itai_sociedades (equipo_id, socio_nombre, socio_id, pct)
select * from (values
  ('htj479','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,100),
  ('pbb853','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,100),
  ('uaa919','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,40),
  ('uaa919','Rafa','134a3c94-5b96-4231-83d1-9b0c7b94ab91'::uuid,20),
  ('uaa919','Felipe','85524f2b-b676-412a-a5b1-777f3bed9d49'::uuid,20),
  ('uaa919','Iván','cd54a3e2-0ce3-4562-8f0a-857698dc9db2'::uuid,20),
  ('rei967','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,40),
  ('rei967','Rafa','134a3c94-5b96-4231-83d1-9b0c7b94ab91'::uuid,20),
  ('rei967','Felipe','85524f2b-b676-412a-a5b1-777f3bed9d49'::uuid,20),
  ('rei967','Iván','cd54a3e2-0ce3-4562-8f0a-857698dc9db2'::uuid,20),
  ('minicargador','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,40),
  ('minicargador','Felipe','85524f2b-b676-412a-a5b1-777f3bed9d49'::uuid,30),
  ('minicargador','Iván','cd54a3e2-0ce3-4562-8f0a-857698dc9db2'::uuid,30),
  ('d5hnormal','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,50),
  ('d5hnormal','Gabriel',null,50),
  ('d5hcabinado','Susana','d6ff4bab-79b0-4527-b0c3-16b955dbf97e'::uuid,30),
  ('d5hcabinado','Miguel','8851c998-4d08-4835-b8a6-65a69dce88c2'::uuid,30),
  ('d5hcabinado','Felipe','85524f2b-b676-412a-a5b1-777f3bed9d49'::uuid,20),
  ('d5hcabinado','Iván','cd54a3e2-0ce3-4562-8f0a-857698dc9db2'::uuid,20)
) v where not exists (select 1 from itai_sociedades);

insert into itai_config (clave, valor) values
  ('tarifas_material', '{"Arena":0,"Triturado":0,"Piedra":0,"Zahorra":0,"Polvillo":0,"China":0,"Descapote":0,"Abono":0,"Interno":0}'),
  ('pago_dia_conductor', '100000')
on conflict (clave) do nothing;

-- Lo que se le cobra al cliente por hora de máquina (el artefacto no lo tenía:
-- la maquinaria salía con facturado en cero).
alter table itai_equipos add column if not exists tarifa_hora numeric not null default 0;
