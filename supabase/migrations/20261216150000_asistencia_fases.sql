-- =====================================================================
-- Módulo Asistencia: fases de seguimiento post-clase.
--
-- Cada persona de una clase tiene una fase (Sin contactar, Mensaje enviado, Contestó, Agendado,
-- Pidió la replay, Lead descalificado, No quiere agendar). Es propia de este panel: no toca el
-- estado post-clase del CRM. Clave: clase + email del registro (o el de Zoom si no se registró).
-- Sin fila = la fase por defecto del grupo (Agendado si tiene llamada; si no, Sin contactar).
--
-- Además: duración de la clase configurable (para la barra de minutos) y la hora de salida en
-- el reporte.
-- =====================================================================

create table public.webinar_followup (
  launch_id text not null references public.launches (id) on delete cascade,
  email text not null,
  phase text not null check (phase in (
    'sin_contactar', 'mensaje_enviado', 'contesto', 'agendado', 'pidio_replay', 'descalificado', 'no_quiere_agendar'
  )),
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (launch_id, email)
);
comment on table public.webinar_followup is 'Fase de seguimiento post-clase de cada persona (módulo Asistencia), por clase y email.';

alter table public.webinar_followup enable row level security;
create policy "webinar_followup: solo admin" on public.webinar_followup
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.webinar_followup from anon;
revoke insert, update, delete on public.webinar_followup from authenticated;

create or replace function public.webinar_followup_set(p_launch text, p_email text, p_phase text)
returns public.webinar_followup language plpgsql security definer set search_path = '' as $$
declare
  v_email text := nullif(lower(btrim(p_email)), '');
  r public.webinar_followup;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos para cambiar la fase'; end if;
  if v_email is null then raise exception 'Falta el email'; end if;
  if not exists (select 1 from public.launches where id = p_launch) then raise exception 'Esa clase no existe'; end if;
  insert into public.webinar_followup as f (launch_id, email, phase, updated_at, updated_by)
  values (p_launch, v_email, p_phase, now(), private.actor_name())
  on conflict (launch_id, email) do update set phase = excluded.phase, updated_at = now(), updated_by = excluded.updated_by
  returning * into r;
  return r;
end $$;

revoke all on function public.webinar_followup_set(text, text, text) from public, anon;
grant execute on function public.webinar_followup_set(text, text, text) to authenticated;

alter publication supabase_realtime add table public.webinar_followup;

-- ---------- Duración de la clase (configurable) ----------
alter table public.webinar_attendance_uploads add column class_minutes integer check (class_minutes > 0);

create or replace function public.webinar_attendance_set_class_minutes(p_launch text, p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  update public.webinar_attendance_uploads set class_minutes = nullif(p_minutes, 0) where launch_id = p_launch;
  if not found then raise exception 'Primero cargá la lista de Zoom de esta clase'; end if;
end $$;

revoke all on function public.webinar_attendance_set_class_minutes(text, integer) from public, anon;
grant execute on function public.webinar_attendance_set_class_minutes(text, integer) to authenticated;

-- ---------- Reporte: suma la hora de salida ----------
-- Cambia lo que devuelve, así que se borra y se vuelve a crear (misma lógica que antes).
drop function public.webinar_attendance_report(text);
create function public.webinar_attendance_report(p_launch text)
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
  last_leave timestamptz,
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
      r.califica, r.inversion_meta, r.segment, l.sdr_id, r.pcs, a.minutes, a.joins, a.first_join, a.last_leave, a.matched_by, a.excluded, a.excluded_reason, r.optin_at
    from public.webinar_attendance a
    left join public.leads l on l.id = a.lead_id
    left join reg r on r.lead_id = a.lead_id
    where a.launch_id = p_launch
    union all
    select 'no_asistio', null, r.lead_id, r.ll_id, true, l.full_name, l.email, null, null, l.phone,
      r.califica, r.inversion_meta, r.segment, l.sdr_id, r.pcs, null, null, null, null, null, false, null, r.optin_at
    from reg r join public.leads l on l.id = r.lead_id
    where exists (select 1 from public.webinar_attendance_uploads u where u.launch_id = p_launch)
      and not exists (select 1 from public.webinar_attendance a where a.launch_id = p_launch and a.lead_id = r.lead_id)
  )
  select p.kind, p.att_id, p.lead_id, p.ll_id, p.registered, p.name, p.email, p.zoom_email, p.zoom_name, p.phone,
    p.califica, p.inversion_meta, p.segment, p.sdr_id, p.pcs, p.minutes, p.joins, p.first_join, p.last_leave, p.matched_by, p.excluded, p.excluded_reason, p.optin_at,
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

revoke all on function public.webinar_attendance_report(text) from public, anon;
grant execute on function public.webinar_attendance_report(text) to authenticated;
