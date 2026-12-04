-- MI CASA CON SYD dentro de Obras externas (pedido de Miguel, 2026-12-04).
-- Casas que SYD construye en lotes vendidos por SYD, financiadas al 0%. Cada
-- negociación tiene su plan de pagos y sus pagos; la construcción arranca
-- cuando el cliente paga el % pactado del valor total del contrato (lote +
-- casa; 56% en el otrosí de Vivante R14). La app calcula el avance, la mora y
-- la fecha en que llegará al %, y avisa un mes antes. El inicio lo aprueba un
-- Directivo y de ahí sale la obra en Obras externas.

create table if not exists oe_casas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references oe_clientes(id) on delete set null,
  proyecto text not null,                       -- Vivante Parque Residencial, Brisas del Lago...
  lote text not null,                           -- "Lote 14 Mz R"
  tipologia text,                               -- "2 pisos" / "1 piso"
  valor_lote numeric not null default 0,
  lote_pagado numeric not null default 0,       -- lo pagado del lote (estado de cuenta del lote)
  valor_casa numeric not null default 0,        -- valor pactado de la construcción
  valor_casa_actualizado numeric,               -- con ajustes de IPC / materiales notificados al cliente
  umbral_pct numeric not null default 56,       -- % del contrato (lote + casa) para iniciar la construcción
  plazo_meses int not null default 6,           -- plazo de ejecución pactado
  fecha_promesa date,
  fecha_otrosi date,
  fecha_escritura date,                         -- fecha límite pactada para escriturar
  dia_pago int,                                 -- día del mes en que vence la cuota (aclarar 15 vs 30)
  plan jsonb not null default '[]',             -- [{n, concepto, fecha, valor}] cuotas de la CASA
  estado text not null default 'recaudo' check (estado in ('recaudo','lista','aprobada','construccion','entregada','desistida')),
  inicio_aprobado_por_nombre text,
  inicio_aprobado_at timestamptz,
  inicio_aprobado_nota text,
  obra_id uuid references oe_obras(id) on delete set null,
  responsable_nombre text,                      -- quién lleva el recaudo (p. ej. Mary Sierra)
  documentos jsonb not null default '[]',       -- [{nombre, url}]
  bitacora jsonb not null default '[]',         -- [{fecha, texto, autor}]
  notas text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);

create table if not exists oe_casa_pagos (
  id uuid primary key default gen_random_uuid(),
  casa_id uuid not null references oe_casas(id) on delete cascade,
  fecha date not null,
  valor numeric not null check (valor > 0),
  concepto text,                                -- "Cuota 20 nov-26", "abono"
  soporte_url text,
  creado_por uuid, creado_nombre text, created_at timestamptz default now(), updated_at timestamptz default now()
);
create index if not exists oe_casa_pagos_casa_idx on oe_casa_pagos (casa_id, fecha);

do $$
declare t text;
begin
  foreach t in array array['oe_casas','oe_casa_pagos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_rw', t);
    execute format('create policy %I on %I for all to authenticated using (puede_obras_externas()) with check (puede_obras_externas())', t || '_rw', t);
    execute format('drop trigger if exists %I on %I', t || '_autor', t);
    execute format('create trigger %I before insert or update on %I for each row execute function oe_autor()', t || '_autor', t);
  end loop;
end $$;

-- Pagado de la casa, % del contrato y cuotas vencidas (lo mismo que calcula la app).
create or replace function public.oe_casa_estado(p_casa uuid)
returns table (pagado_casa numeric, pagado_total numeric, total_contrato numeric, pct numeric, vencido numeric)
language sql stable security definer set search_path = public as $$
  select pc.v, c.lote_pagado + pc.v, c.valor_lote + coalesce(c.valor_casa_actualizado, c.valor_casa),
         case when c.valor_lote + coalesce(c.valor_casa_actualizado, c.valor_casa) > 0
              then round((c.lote_pagado + pc.v) * 100 / (c.valor_lote + coalesce(c.valor_casa_actualizado, c.valor_casa)), 2) else 0 end,
         greatest(0, coalesce((select sum((x->>'valor')::numeric) from jsonb_array_elements(c.plan) x where (x->>'fecha')::date < (now() at time zone 'America/Bogota')::date), 0) - pc.v)
  from oe_casas c, lateral (select coalesce(sum(valor), 0) v from oe_casa_pagos where casa_id = c.id) pc
  where c.id = p_casa;
$$;

-- Aprobar el inicio de la construcción: solo un Directivo, con el % alcanzado
-- y sin cuotas vencidas (si hay mora, debe quedar la nota de por qué se aprueba igual).
create or replace function public.oe_casas_reglas() returns trigger
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if tg_op = 'INSERT' then
    new.inicio_aprobado_por_nombre := null; new.inicio_aprobado_at := null;
    if new.estado in ('aprobada','construccion','entregada') then new.estado := 'recaudo'; end if;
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
  -- Bajar el umbral o el valor después de aprobado requiere Directivo.
  if (new.umbral_pct is distinct from old.umbral_pct or new.valor_casa is distinct from old.valor_casa or new.valor_lote is distinct from old.valor_lote)
     and coalesce(mi_rol(), '') <> 'Directivo' then
    raise exception 'Cambiar valores del contrato o el %% de inicio solo lo hace un Directivo';
  end if;
  return new;
end $$;
drop trigger if exists oe_casas_reglas on oe_casas;
create trigger oe_casas_reglas before insert or update on oe_casas for each row execute function oe_casas_reglas();
