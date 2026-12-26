-- Descarga de la app de escritorio (Genesis Campus) desde /descargar.
-- Cada fila es un link de descarga que pidió un usuario con su sesión: vence a los 10 minutos y
-- queda registrado quién bajó qué. La escribe solo la Edge Function `lp` (service role). El admin la lee.
create table public.app_downloads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  os text not null check (os in ('win', 'mac')),
  canal text not null default 'alumnos' check (canal in ('alumnos', 'prueba')),
  version text not null,
  file text not null,
  token text not null unique,
  expires_at timestamptz not null,
  uses integer not null default 0,
  last_used_at timestamptz
);
create index app_downloads_user on public.app_downloads (user_id, created_at desc);

alter table public.app_downloads enable row level security;
create policy "app_downloads: admin ve" on public.app_downloads
  for select to authenticated using ((select private.is_superadmin()));
