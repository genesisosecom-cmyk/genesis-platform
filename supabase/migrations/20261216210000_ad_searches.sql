-- Búsquedas en la biblioteca de anuncios (GetHookd): sirven para el tope diario por usuario.
create table if not exists public.ad_searches (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  query text not null,
  results int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ad_searches_user_created on public.ad_searches (user_id, created_at desc);
alter table public.ad_searches enable row level security;
-- Solo la función (service role) escribe; cada usuario puede ver las suyas y el admin todas.
create policy "ad_searches: ver las propias" on public.ad_searches for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_superadmin()));
