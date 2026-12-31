-- =====================================================================
-- Contenido · Lead magnets: todos los recursos en un lugar, con su link.
--
-- Los de los trial reels NO se guardan acá: el módulo los lee de
-- content_trials (lead_nombre, lead_url), así el de cada día aparece solo.
-- Esta tabla guarda los que se cargan a mano y lo que se corrige de uno
-- que vino de los reels (origen_url = el link con el que lo cargaron).
--
-- No cambia ninguna tabla que ya estaba.
-- Vuelta atrás: supabase/vuelta-atras/20270102000000_lead_magnets.sql
-- =====================================================================
create table public.lead_magnets (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 160),
  tema text not null default '' check (length(tema) <= 300),
  palabra text check (length(trim(palabra)) between 1 and 40),        -- la que comentan en el reel
  url text not null check (url ~ '^https://' and length(url) <= 2000),
  fecha date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  mensaje text not null default '' check (length(mensaje) <= 1000),   -- lo que se pega en WhatsApp junto con el link; vacío = el de siempre
  origen_url text unique check (origen_url ~ '^https://'),            -- null = cargado a mano
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mismo permiso que content_trials: solo superadmin.
alter table public.lead_magnets enable row level security;
create policy "lead_magnets: solo admin" on public.lead_magnets
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
revoke all on public.lead_magnets from anon;
grant select, insert, update, delete on public.lead_magnets to authenticated;

create trigger lead_magnets_touch before update on public.lead_magnets
  for each row execute function private.touch_updated_at();
