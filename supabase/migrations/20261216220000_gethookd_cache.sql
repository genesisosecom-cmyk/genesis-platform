-- Caché compartida de GetHookd y tipo de consulta en el historial de búsquedas.
--
-- gethookd_cache: la misma búsqueda (mismos filtros) dentro de unas horas sale de acá, sin gastar créditos
-- de GetHookd ni búsquedas del alumno. Solo la usa la función gethookd con la service role: sin políticas,
-- ningún alumno la puede leer ni escribir.
--
-- ad_searches.kind: 'search' (búsqueda de anuncios) o 'brand' (reporte de Funnel Hacking de una marca),
-- para llevar un tope diario distinto para cada cosa.

create table if not exists public.gethookd_cache (
  key text primary key,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.gethookd_cache enable row level security;
create index if not exists gethookd_cache_created_idx on public.gethookd_cache (created_at);

alter table public.ad_searches add column if not exists kind text not null default 'search';
create index if not exists ad_searches_user_kind_idx on public.ad_searches (user_id, kind, created_at desc);
