-- =====================================================================
-- Módulo Asistencia (admin): quién vino a la clase en vivo y quién no.
--
-- Se carga el reporte de participantes de Zoom (CSV) de cada clase desde el panel. Cada persona
-- queda una vez por email (Zoom repite a quien entra y sale), con los minutos que estuvo.
-- Al cargar se cruza con el lead: primero un registrado de ese ciclo con el mismo email, después
-- una cita de GHL con ese email, después cualquier lead con ese email. Lo que no cruza se puede
-- cruzar a mano desde el panel. El host y la gente del equipo quedan ocultos.
--
-- webinar_attendance_report() arma las dos listas: los que asistieron (con o sin agenda) y los
-- registrados del ciclo que no asistieron. «Agendó» = tiene una cita de GHL no cancelada, por lead,
-- por email o por los últimos 10 dígitos del teléfono.
-- =====================================================================

create table public.webinar_attendance (
  id uuid primary key default gen_random_uuid(),
  launch_id text not null references public.launches (id) on delete cascade,
  email text not null,
  name text not null default '',
  minutes integer not null default 0,
  joins integer not null default 1,
  first_join timestamptz,
  last_leave timestamptz,
  lead_id uuid references public.leads (id) on delete set null,
  -- email | cita | otro_ciclo | manual (null = no cruzó)
  matched_by text,
  matched_set_by text,
  excluded boolean not null default false,
  excluded_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (launch_id, email)
);
comment on table public.webinar_attendance is 'Asistentes a la clase en vivo (reporte de participantes de Zoom), uno por email, cruzados con el lead.';
create index webinar_attendance_lead_idx on public.webinar_attendance (lead_id);

create table public.webinar_attendance_uploads (
  launch_id text primary key references public.launches (id) on delete cascade,
  topic text,
  meeting_id text,
  host_email text,
  started_at timestamptz,
  ended_at timestamptz,
  duration_min integer,
  file_name text,
  rows_in_file integer,
  uploaded_at timestamptz not null default now(),
  uploaded_by text
);
comment on table public.webinar_attendance_uploads is 'Último reporte de Zoom cargado para cada ciclo (datos de la reunión).';

alter table public.webinar_attendance enable row level security;
alter table public.webinar_attendance_uploads enable row level security;
create policy "webinar_attendance: solo admin" on public.webinar_attendance
  for select to authenticated using ((select private.is_superadmin()));
create policy "webinar_attendance_uploads: solo admin" on public.webinar_attendance_uploads
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.webinar_attendance, public.webinar_attendance_uploads from anon;
revoke insert, update, delete on public.webinar_attendance, public.webinar_attendance_uploads from authenticated;

-- Solo dígitos.
create or replace function private.digits(t text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(t, ''), '\D', '', 'g');
$$;

-- Lead de un asistente por email: registrado del ciclo, cita de GHL, o cualquier lead.
create or replace function private.webinar_match_lead(p_launch text, p_email text, out lead_id uuid, out matched_by text)
language plpgsql stable set search_path = '' as $$
begin
  select l.id, 'email' into lead_id, matched_by
    from public.lead_launches ll join public.leads l on l.id = ll.lead_id
    where ll.launch_id = p_launch and lower(l.email) = lower(p_email)
    order by ll.optin_at desc nulls last limit 1;
  if lead_id is not null then return; end if;

  select g.lead_id, 'cita' into lead_id, matched_by
    from public.ghl_appointments g
    where g.lead_id is not null and lower(g.email) = lower(p_email)
    order by g.created_at desc limit 1;
  if lead_id is not null then return; end if;

  select l.id, 'otro_ciclo' into lead_id, matched_by
    from public.leads l where lower(l.email) = lower(p_email)
    order by l.created_at limit 1;
  if lead_id is null then matched_by := null; end if;
end $$;

-- ¿Es del equipo? El host de la reunión, una cuenta de la marca, un admin del panel, o el mismo
-- usuario de email que un admin con otros números al final (matiiaschao1 / matiiaschao2).
create or replace function private.webinar_is_team(p_email text, p_host text)
returns boolean language sql stable set search_path = '' as $$
  select lower(p_email) = lower(coalesce(p_host, ''))
    -- Cuentas de la marca (genesisos.ecom@…).
    or split_part(lower(p_email), '@', 1) like '%genesis%'
    or exists (
      select 1 from public.profiles p
      where p.role = 'superadmin' and p.email is not null and (
        lower(p.email) = lower(p_email)
        or (split_part(lower(p.email), '@', 2) = split_part(lower(p_email), '@', 2)
            and length(regexp_replace(split_part(lower(p.email), '@', 1), '\d+$', '')) >= 5
            and regexp_replace(split_part(lower(p.email), '@', 1), '\d+$', '') = regexp_replace(split_part(lower(p_email), '@', 1), '\d+$', ''))
      )
    );
$$;

-- Carga (o vuelve a cargar) el reporte de un ciclo. p_rows: [{email, name, minutes, joins,
-- first_join, last_leave}], ya agrupado por email. Lo cruzado o ocultado a mano se respeta.
create or replace function public.webinar_attendance_load(p_launch text, p_meta jsonb, p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me text := private.actor_name();
  v_host text := nullif(lower(btrim(p_meta->>'host_email')), '');
  r jsonb;
  v_email text;
  m record;
  n integer := 0;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  if not exists (select 1 from public.launches where id = p_launch) then raise exception 'Ese ciclo no existe'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'El archivo no tiene participantes'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_email := nullif(lower(btrim(r->>'email')), '');
    if v_email is null then continue; end if;
    select * into m from private.webinar_match_lead(p_launch, v_email);
    insert into public.webinar_attendance as a (launch_id, email, name, minutes, joins, first_join, last_leave, lead_id, matched_by, excluded, excluded_reason)
    values (p_launch, v_email, coalesce(r->>'name', ''), coalesce((r->>'minutes')::int, 0), coalesce((r->>'joins')::int, 1),
      nullif(r->>'first_join', '')::timestamptz, nullif(r->>'last_leave', '')::timestamptz, m.lead_id, m.matched_by,
      private.webinar_is_team(v_email, v_host), case when private.webinar_is_team(v_email, v_host) then 'Equipo' end)
    on conflict (launch_id, email) do update set
      name = excluded.name, minutes = excluded.minutes, joins = excluded.joins,
      first_join = excluded.first_join, last_leave = excluded.last_leave,
      lead_id = case when a.matched_by = 'manual' then a.lead_id else excluded.lead_id end,
      matched_by = case when a.matched_by = 'manual' then a.matched_by else excluded.matched_by end,
      updated_at = now();
    n := n + 1;
  end loop;

  delete from public.webinar_attendance a where a.launch_id = p_launch
    and not exists (select 1 from jsonb_array_elements(p_rows) x where lower(btrim(x->>'email')) = a.email);

  insert into public.webinar_attendance_uploads (launch_id, topic, meeting_id, host_email, started_at, ended_at, duration_min, file_name, rows_in_file, uploaded_at, uploaded_by)
  values (p_launch, p_meta->>'topic', p_meta->>'meeting_id', v_host, nullif(p_meta->>'started_at', '')::timestamptz,
    nullif(p_meta->>'ended_at', '')::timestamptz, nullif(p_meta->>'duration_min', '')::int, p_meta->>'file_name',
    nullif(p_meta->>'rows_in_file', '')::int, now(), me)
  on conflict (launch_id) do update set topic = excluded.topic, meeting_id = excluded.meeting_id, host_email = excluded.host_email,
    started_at = excluded.started_at, ended_at = excluded.ended_at, duration_min = excluded.duration_min,
    file_name = excluded.file_name, rows_in_file = excluded.rows_in_file, uploaded_at = now(), uploaded_by = me;
  return n;
end $$;

-- Cruce a mano (o volver al automático con p_lead = null).
create or replace function public.webinar_attendance_set_lead(p_id uuid, p_lead uuid)
returns public.webinar_attendance language plpgsql security definer set search_path = '' as $$
declare
  r public.webinar_attendance;
  m record;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  select * into r from public.webinar_attendance where id = p_id;
  if r.id is null then raise exception 'Ese asistente no existe'; end if;
  if p_lead is null then
    select * into m from private.webinar_match_lead(r.launch_id, r.email);
    update public.webinar_attendance set lead_id = m.lead_id, matched_by = m.matched_by, matched_set_by = null, updated_at = now()
      where id = p_id returning * into r;
  else
    if not exists (select 1 from public.leads where id = p_lead) then raise exception 'Ese lead no existe'; end if;
    update public.webinar_attendance set lead_id = p_lead, matched_by = 'manual', matched_set_by = private.actor_name(), updated_at = now()
      where id = p_id returning * into r;
  end if;
  return r;
end $$;

-- Ocultar (equipo, prueba, falso) o volver a mostrar.
create or replace function public.webinar_attendance_set_excluded(p_id uuid, p_excluded boolean, p_reason text default null)
returns public.webinar_attendance language plpgsql security definer set search_path = '' as $$
declare r public.webinar_attendance;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  update public.webinar_attendance set excluded = p_excluded,
    excluded_reason = case when p_excluded then coalesce(nullif(btrim(p_reason), ''), 'Oculto a mano') end, updated_at = now()
    where id = p_id returning * into r;
  if r.id is null then raise exception 'Ese asistente no existe'; end if;
  return r;
end $$;

-- Las dos listas de un ciclo. kind: «asistio» (cada asistente) o «no_asistio» (registrado del ciclo
-- sin asistencia). appt_*: la cita de GHL no cancelada más reciente de esa persona, si hay.
create or replace function public.webinar_attendance_report(p_launch text)
returns table (
  kind text,
  attendance_id uuid,
  lead_id uuid,
  lead_launch_id uuid,
  registered boolean,
  name text,
  email text,
  zoom_email text,
  zoom_name text,
  phone text,
  califica boolean,
  inversion_meta text,
  segment text,
  sdr_id uuid,
  post_class_status text,
  minutes integer,
  joins integer,
  first_join timestamptz,
  matched_by text,
  excluded boolean,
  excluded_reason text,
  optin_at timestamptz,
  appt_id uuid,
  appt_start timestamptz,
  appt_status text,
  appt_created_at timestamptz,
  appt_closer_id uuid
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  return query
  with reg as (
    select ll.id as ll_id, ll.lead_id, ll.califica, ll.inversion_meta, ll.segment, ll.post_class_status::text as pcs, ll.optin_at
    from public.lead_launches ll where ll.launch_id = p_launch
  ),
  people as (
    select 'asistio'::text as kind, a.id as att_id, a.lead_id,
      coalesce(r.ll_id, (select x.id from public.lead_launches x where x.lead_id = a.lead_id order by x.optin_at desc nulls last, x.created_at desc limit 1)) as ll_id,
      r.ll_id is not null as registered,
      coalesce(nullif(l.full_name, ''), a.name) as name, coalesce(l.email, a.email) as email, a.email as zoom_email, a.name as zoom_name, l.phone,
      r.califica, r.inversion_meta, r.segment, l.sdr_id, r.pcs, a.minutes, a.joins, a.first_join, a.matched_by, a.excluded, a.excluded_reason, r.optin_at
    from public.webinar_attendance a
    left join public.leads l on l.id = a.lead_id
    left join reg r on r.lead_id = a.lead_id
    where a.launch_id = p_launch
    union all
    select 'no_asistio', null, r.lead_id, r.ll_id, true, l.full_name, l.email, null, null, l.phone,
      r.califica, r.inversion_meta, r.segment, l.sdr_id, r.pcs, null, null, null, null, false, null, r.optin_at
    from reg r join public.leads l on l.id = r.lead_id
    where exists (select 1 from public.webinar_attendance_uploads u where u.launch_id = p_launch)
      and not exists (select 1 from public.webinar_attendance a where a.launch_id = p_launch and a.lead_id = r.lead_id)
  )
  select p.kind, p.att_id, p.lead_id, p.ll_id, p.registered, p.name, p.email, p.zoom_email, p.zoom_name, p.phone,
    p.califica, p.inversion_meta, p.segment, p.sdr_id, p.pcs, p.minutes, p.joins, p.first_join, p.matched_by, p.excluded, p.excluded_reason, p.optin_at,
    g.id, g.start_at, g.status, g.created_at, g.closer_id
  from people p
  left join lateral (
    select g.* from public.ghl_appointments g
    where lower(coalesce(g.status, '')) not in ('cancelled', 'invalid')
      and ((p.lead_id is not null and g.lead_id = p.lead_id)
        or (g.email is not null and lower(g.email) in (lower(p.email), lower(p.zoom_email)))
        or (length(private.digits(p.phone)) >= 8 and right(private.digits(g.phone), 10) = right(private.digits(p.phone), 10)))
    order by g.start_at desc nulls last limit 1
  ) g on true;
end $$;

revoke all on function public.webinar_attendance_load(text, jsonb, jsonb) from public, anon;
revoke all on function public.webinar_attendance_set_lead(uuid, uuid) from public, anon;
revoke all on function public.webinar_attendance_set_excluded(uuid, boolean, text) from public, anon;
revoke all on function public.webinar_attendance_report(text) from public, anon;
grant execute on function public.webinar_attendance_load(text, jsonb, jsonb) to authenticated;
grant execute on function public.webinar_attendance_set_lead(uuid, uuid) to authenticated;
grant execute on function public.webinar_attendance_set_excluded(uuid, boolean, text) to authenticated;
grant execute on function public.webinar_attendance_report(text) to authenticated;

alter publication supabase_realtime add table public.webinar_attendance;
