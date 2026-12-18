-- Las llamadas grupales de Fathom no tienen título propio (quedan como "Impromptu Google Meet
-- Meeting") y siempre las da Manu o José, así que ni el título ni el anfitrión sirven para
-- reconocerlas. Regla nueva, por participantes: entra sola una llamada de al menos 20 minutos en la
-- que hablan 2 o más alumnos del campus (se cruzan los nombres de quienes hablan con los perfiles de
-- alumnos) o 4 o más personas distintas. Una por una, el equipo puede sacar o sumar cualquiera.
-- SOLO EN LA RAMA DE PRUEBA: no está aplicada en la base.

alter table public.kb_sync_settings
  add column if not exists auto_group boolean not null default true,
  add column if not exists auto_min_students int not null default 2 check (auto_min_students between 1 and 50),
  add column if not exists auto_min_speakers int not null default 4 check (auto_min_speakers between 2 and 50),
  add column if not exists auto_min_minutes int not null default 20 check (auto_min_minutes between 0 and 600);

-- Quiénes hablan en una llamada y cuántos son alumnos del campus.
create or replace function private.kb_call_people(p_call uuid)
returns table (speakers int, students int)
language sql
stable
security definer
set search_path = ''
as $$
  with sp as (
    select distinct lower(btrim(t->'speaker'->>'display_name')) as nm
    from public.fathom_calls f, jsonb_array_elements(f.transcript) t
    where f.id = p_call and coalesce(btrim(t->'speaker'->>'display_name'), '') <> ''
  ), al as (
    select lower(btrim(full_name)) as fn from public.profiles
    where role = 'member' and coalesce(btrim(full_name), '') <> ''
  )
  select count(*)::int,
         count(*) filter (where exists (
           select 1 from al where al.fn = sp.nm or (length(sp.nm) > 3 and al.fn like sp.nm || ' %')
         ))::int
  from sp;
$$;
revoke all on function private.kb_call_people(uuid) from public, anon, authenticated;

-- Si la llamada cumple la regla automática por participantes.
create or replace function private.kb_call_is_group(p_call uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(s.auto_group, false)
     and coalesce(f.duration_sec, 0) >= s.auto_min_minutes * 60
     and (p.students >= s.auto_min_students or p.speakers >= s.auto_min_speakers)
  from public.fathom_calls f
  cross join public.kb_sync_settings s
  cross join lateral private.kb_call_people(f.id) p
  where f.id = p_call and s.id = 1;
$$;
revoke all on function private.kb_call_is_group(uuid) from public, anon, authenticated;

-- Para el admin: qué llamadas entran solas por la regla, con cuántos hablan y cuántos son alumnos.
create or replace function public.kb_calls_auto()
returns table (fathom_call_id uuid, speakers int, students int, auto boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_superadmin() then
    raise exception 'Solo el equipo Genesis';
  end if;
  return query
    select f.id, p.speakers, p.students, coalesce(private.kb_call_is_group(f.id), false)
    from public.fathom_calls f
    cross join lateral private.kb_call_people(f.id) p;
end;
$$;
revoke all on function public.kb_calls_auto() from public, anon;
grant execute on function public.kb_calls_auto() to authenticated;

-- La sincronización suma la regla por participantes (además de la del título y la elección a mano).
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
    where coalesce(s.included,
                   (pattern is not null and f.title ilike '%' || pattern || '%')
                   or coalesce(private.kb_call_is_group(f.id), false))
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
