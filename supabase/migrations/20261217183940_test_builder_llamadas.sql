-- El cerebro de Genesis suma las llamadas grupales de Manu con los clientes (grabadas en Fathom).
-- El equipo elige qué llamadas entran (una por una, o todas las que tengan cierto título): las
-- llamadas privadas o de negocio no entran nunca solas. Cada llamada entra como una ficha con su
-- fecha; los nombres de los alumnos se reemplazan por "Alumno". Si una llamada choca con una clase,
-- los agentes toman lo más nuevo (por eso cada ficha lleva fecha).

alter table public.kb_docs drop constraint if exists kb_docs_kind_check;
alter table public.kb_docs add constraint kb_docs_kind_check
  check (kind in ('clase', 'skill', 'sop', 'regla', 'fabrica', 'conocimiento', 'recurso', 'llamada'));
alter table public.kb_docs add column if not exists doc_date date;

-- Qué llamadas entran al cerebro. included = false deja afuera una que coincide con el título automático.
create table if not exists public.kb_call_sources (
  fathom_call_id uuid primary key references public.fathom_calls (id) on delete cascade,
  included boolean not null default true,
  label text not null default '' check (char_length(label) <= 120),
  added_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Ajustes de la sincronización (una sola fila).
create table if not exists public.kb_sync_settings (
  id int primary key default 1 check (id = 1),
  -- Las llamadas cuyo título contiene este texto entran solas (vacío = ninguna).
  call_title_contains text not null default '' check (char_length(call_title_contains) <= 80),
  last_calls_sync_at timestamptz,
  last_calls_sync_count int,
  updated_at timestamptz not null default now()
);
insert into public.kb_sync_settings (id) values (1) on conflict (id) do nothing;

alter table public.kb_call_sources enable row level security;
alter table public.kb_sync_settings enable row level security;
create policy "kb_call_sources: solo el equipo" on public.kb_call_sources for all to authenticated
  using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "kb_sync_settings: solo el equipo" on public.kb_sync_settings for all to authenticated
  using ((select private.is_superadmin())) with check ((select private.is_superadmin()));

drop trigger if exists kb_call_sources_touch on public.kb_call_sources;
create trigger kb_call_sources_touch before update on public.kb_call_sources for each row execute function public.tb_touch();
drop trigger if exists kb_sync_settings_touch on public.kb_sync_settings;
create trigger kb_sync_settings_touch before update on public.kb_sync_settings for each row execute function public.tb_touch();

-- Pasa las llamadas elegidas a fichas del cerebro y saca las que ya no están elegidas.
create or replace function public.kb_sync_calls()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  pattern text;
  c record;
  n int := 0;
  body text;
  day date;
  v_slug text;
  keep text[] := '{}';
begin
  -- Desde la web, solo el equipo; el cron corre sin usuario.
  if auth.uid() is not null and not private.is_superadmin() then
    raise exception 'Solo el equipo Genesis puede sincronizar las llamadas';
  end if;
  select nullif(trim(call_title_contains), '') into pattern from public.kb_sync_settings where id = 1;

  for c in
    select f.id, f.title, f.summary_md, f.transcript, f.recorded_by_name,
           coalesce(f.recording_start_time, f.scheduled_start_time, f.fathom_created_at) as at,
           s.label
    from public.fathom_calls f
    left join public.kb_call_sources s on s.fathom_call_id = f.id
    where coalesce(s.included, pattern is not null and f.title ilike '%' || pattern || '%')
      and (f.summary_md is not null or f.transcript is not null)
  loop
    day := (c.at at time zone 'America/Argentina/Buenos_Aires')::date;
    -- Transcripción: el que grabó (el equipo) con su nombre de pila; todos los demás, "Alumno".
    select string_agg(
             case when coalesce(t->'speaker'->>'display_name', '') ilike 'manu%' then 'Manu'
                  when nullif(c.recorded_by_name, '') is not null
                   and coalesce(t->'speaker'->>'display_name', '') ilike split_part(c.recorded_by_name, ' ', 1) || '%'
                  then split_part(c.recorded_by_name, ' ', 1)
                  else 'Alumno' end || ': ' || coalesce(t->>'text', ''),
             E'\n' order by ord)
      into body
      from jsonb_array_elements(coalesce(c.transcript, '[]'::jsonb)) with ordinality as x(t, ord);
    body := '# Llamada grupal del ' || to_char(day, 'DD/MM/YYYY') || coalesce(': ' || nullif(c.label, ''), '') || E'\n\n'
         || 'Es lo que el equipo Genesis dijo en una llamada grupal con alumnos. Si choca con una clase o una ficha más vieja, manda esta por ser más nueva.' || E'\n\n'
         || coalesce('## Resumen' || E'\n\n' || c.summary_md || E'\n\n', '')
         || coalesce('## Transcripción' || E'\n\n' || left(body, 150000), '');
    v_slug := 'llamadas/' || to_char(day, 'YYYY-MM-DD') || '-' || left(c.id::text, 8);
    insert into public.kb_docs (slug, kind, title, agents, source, body, doc_date)
    values (v_slug, 'llamada',
            'Llamada grupal del ' || to_char(day, 'DD/MM/YYYY') || coalesce(': ' || nullif(c.label, ''), ''),
            '{}', 'fathom', body, day)
    on conflict (slug) do update set title = excluded.title, body = excluded.body, doc_date = excluded.doc_date, kind = excluded.kind;
    keep := keep || v_slug;
    n := n + 1;
  end loop;

  delete from public.kb_docs d where d.kind = 'llamada' and not (d.slug = any (keep));
  update public.kb_sync_settings set last_calls_sync_at = now(), last_calls_sync_count = n where id = 1;
  return n;
end;
$$;

revoke all on function public.kb_sync_calls() from public, anon;
grant execute on function public.kb_sync_calls() to authenticated;

-- La búsqueda devuelve también la fecha de la ficha (las llamadas la tienen).
drop function if exists public.kb_search(text, text, int);
create or replace function public.kb_search(q text, agent text default null, n int default 6)
returns table (slug text, kind text, title text, snippet text, rank real, doc_date date)
language sql
stable
security invoker
set search_path = ''
as $$
  with query as (select websearch_to_tsquery('spanish', coalesce(q, '')) as tq)
  select d.slug, d.kind, d.title,
         ts_headline('spanish', d.body, query.tq,
           'MaxWords=60, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "') as snippet,
         ts_rank(d.tsv, query.tq) as rank,
         d.doc_date
  from public.kb_docs d, query
  where d.tsv @@ query.tq
    and (agent is null or d.agents = '{}' or agent = any (d.agents))
  order by rank desc
  limit least(greatest(coalesce(n, 6), 1), 12);
$$;

-- Cada hora entra lo nuevo de Fathom que cumpla con la regla del título.
select cron.unschedule('kb-sync-llamadas') where exists (select 1 from cron.job where jobname = 'kb-sync-llamadas');
select cron.schedule('kb-sync-llamadas', '23 * * * *', 'select public.kb_sync_calls()');
