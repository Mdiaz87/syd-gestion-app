-- PIN de 6 dígitos en Técnica (23-dic, pedido de Miguel: "también Técnica con
-- PIN de 6 dígitos", igual que en SYD Gestión).
-- Quien entra con su PIN viejo de 4 dígitos crea su PIN nuevo de 6 antes de
-- recibir la sesión. Quien recibe un PIN puesto por otro (persona nueva o
-- "Resetear código") queda marcado aquí y también lo cambia al entrar.
-- Solo el servidor (clave de servicio) lee o escribe esta tabla.
create table if not exists public.pin_cambio_pendiente (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  motivo text not null,
  created_at timestamptz not null default now()
);
alter table public.pin_cambio_pendiente enable row level security;
revoke all on public.pin_cambio_pendiente from anon, authenticated;
