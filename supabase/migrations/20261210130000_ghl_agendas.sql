-- =====================================================================
-- Agendas de GoHighLevel (calendario «Prioritario») en el panel de admin.
--
-- GHL avisa con un workflow: disparador «Cita agendada» (y, si se quiere, «Cambió el estado de
-- la cita») filtrado por el calendario, y acción «Webhook» (POST) a
--   /functions/v1/ingest/agenda?key=<token ghl_agenda de private.webhook_tokens>
-- La función de abajo guarda (o actualiza, por appointment_id) cada cita y la cruza con el lead
-- por email o, si no, por los últimos 10 dígitos del teléfono. Las citas que todavía no cruzan
-- se vuelven a intentar en cada aviso nuevo. Se guarda el payload crudo para no perder datos.
-- Una cita es «prioritaria» si el nombre del calendario dice «priorit».
-- =====================================================================

create table public.ghl_appointments (
  id uuid primary key default gen_random_uuid(),
  appointment_id text not null unique,
  calendar_id text,
  calendar_name text not null default '',
  prioritario boolean generated always as (calendar_name ilike '%priorit%') stored,
  status text,
  start_at timestamptz,
  end_at timestamptz,
  timezone text,
  contact_id text,
  full_name text not null default '',
  email text,
  phone text,
  notes text,
  lead_id uuid references public.leads(id) on delete set null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.ghl_appointments is 'Citas de los calendarios de GoHighLevel (llegan por webhook a ingest/agenda), cruzadas con el lead por email o teléfono.';
create index ghl_appointments_lead_idx on public.ghl_appointments (lead_id);
create index ghl_appointments_start_idx on public.ghl_appointments (start_at);

alter table public.ghl_appointments enable row level security;
create policy "ghl_appointments: solo admin" on public.ghl_appointments
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.ghl_appointments from anon;
revoke insert, update, delete on public.ghl_appointments from authenticated;

-- Texto de fecha de GHL → timestamptz. Con zona («Z», «+03:00») se respeta; sin zona es hora local
-- del calendario (selectedTimezone), o de Argentina si no viene.
create or replace function private.ghl_ts(t text, tz text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  if t ~ '^\d+$' then return to_timestamp(t::numeric / case when length(t) > 11 then 1000 else 1 end); end if;
  if t ~ '(Z|[+-]\d\d:?\d\d)$' then return t::timestamptz; end if;
  return t::timestamp at time zone coalesce(nullif(tz, ''), 'America/Argentina/Buenos_Aires');
exception when others then
  return null;
end $$;

-- Lead por email o por los últimos 10 dígitos del teléfono.
create or replace function private.ghl_match_lead(p_email text, p_phone text)
returns uuid language sql stable set search_path = '' as $$
  select coalesce(
    (select id from public.leads where p_email is not null and lower(email) = lower(p_email) order by created_at limit 1),
    (select id from public.leads
      where length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 8
        and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
      order by created_at limit 1)
  );
$$;

create or replace function public.ingest_agenda(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cal jsonb := coalesce(p->'calendar', '{}'::jsonb);
  cd jsonb := coalesce(p->'customData', p->'custom_data', '{}'::jsonb);
  v_appt text := nullif(btrim(coalesce(cd->>'appointment_id', cal->>'appointmentId', cal->>'appointment_id', cal->>'id', p->>'appointment_id', p->>'appointmentId')), '');
  v_tz text := nullif(coalesce(cd->>'timezone', cal->>'selectedTimezone', cal->>'timezone', p->>'timezone'), '');
  v_email text := nullif(lower(btrim(coalesce(cd->>'email', p->>'email', p->'contact'->>'email'))), '');
  v_phone text := nullif(btrim(coalesce(cd->>'phone', p->>'phone', p->'contact'->>'phone')), '');
  v_name text := btrim(coalesce(cd->>'full_name', p->>'full_name', nullif(btrim(concat_ws(' ', p->>'first_name', p->>'last_name')), ''), p->'contact'->>'name', ''));
  v_status text := nullif(coalesce(cd->>'status', cal->>'appoinmentStatus', cal->>'appointmentStatus', cal->>'status', p->>'appointment_status'), '');
  v_start timestamptz := private.ghl_ts(coalesce(cd->>'start_time', cal->>'startTime', cal->>'start_time', p->>'start_time'), v_tz);
  v_cal text := coalesce(cd->>'calendar_name', cal->>'calendarName', cal->>'name', p->>'calendar_name', '');
  v_lead uuid;
  v_prev public.ghl_appointments;
  v_row public.ghl_appointments;
  v_launch text;
begin
  if not private.check_webhook_token('ghl_agenda', coalesce(p->>'token', cd->>'token')) then
    return jsonb_build_object('ok', false, 'error', 'Token inválido');
  end if;
  if v_appt is null then
    -- Sin id de cita no se puede actualizar después: se arma uno estable con contacto + calendario + hora.
    if v_start is null or coalesce(v_email, v_phone, p->>'contact_id') is null then
      return jsonb_build_object('ok', false, 'error', 'Falta el id de la cita (calendar.appointmentId) o la hora y el contacto');
    end if;
    v_appt := md5(concat_ws('|', coalesce(p->>'contact_id', v_email, v_phone), v_cal, v_start::text));
  end if;
  v_lead := private.ghl_match_lead(v_email, v_phone);
  select * into v_prev from public.ghl_appointments where appointment_id = v_appt;

  insert into public.ghl_appointments as a (appointment_id, calendar_id, calendar_name, status, start_at, end_at, timezone, contact_id, full_name, email, phone, notes, lead_id, payload)
  values (v_appt, nullif(coalesce(cd->>'calendar_id', cal->>'id', p->>'calendar_id'), ''), v_cal, v_status, v_start,
          private.ghl_ts(coalesce(cd->>'end_time', cal->>'endTime', cal->>'end_time'), v_tz), v_tz,
          nullif(coalesce(p->>'contact_id', p->'contact'->>'id'), ''), v_name, v_email, v_phone,
          nullif(btrim(coalesce(cd->>'notes', cal->>'notes', '')), ''), v_lead, p - 'token')
  on conflict (appointment_id) do update set
    calendar_id = coalesce(excluded.calendar_id, a.calendar_id),
    calendar_name = coalesce(nullif(excluded.calendar_name, ''), a.calendar_name),
    status = coalesce(excluded.status, a.status),
    start_at = coalesce(excluded.start_at, a.start_at),
    end_at = coalesce(excluded.end_at, a.end_at),
    timezone = coalesce(excluded.timezone, a.timezone),
    contact_id = coalesce(excluded.contact_id, a.contact_id),
    full_name = coalesce(nullif(excluded.full_name, ''), a.full_name),
    email = coalesce(excluded.email, a.email),
    phone = coalesce(excluded.phone, a.phone),
    notes = coalesce(excluded.notes, a.notes),
    lead_id = coalesce(excluded.lead_id, a.lead_id),
    payload = excluded.payload,
    updated_at = now()
  returning * into v_row;

  -- Historial del lead: cita nueva, o cambio de estado u horario.
  if v_row.lead_id is not null and (v_prev.id is null or v_prev.status is distinct from v_row.status or v_prev.start_at is distinct from v_row.start_at) then
    select launch_id into v_launch from public.lead_launches where lead_id = v_row.lead_id
      order by optin_at desc nulls last, created_at desc limit 1;
    insert into public.lead_events (lead_id, launch_id, kind, summary, data, created_by_name)
    values (v_row.lead_id, v_launch, 'agenda_ghl',
      case when v_prev.id is null then 'Agendó en «' || v_row.calendar_name || '»' else 'Cita de «' || v_row.calendar_name || '» actualizada' end
        || coalesce(' para el ' || to_char(v_row.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), '')
        || coalesce(' (' || v_row.status || ')', ''),
      jsonb_build_object('appointment_id', v_row.appointment_id, 'calendar', v_row.calendar_name, 'start_at', v_row.start_at, 'status', v_row.status),
      'GoHighLevel');
  end if;

  -- Citas que antes no cruzaron: puede que el lead ya exista.
  update public.ghl_appointments set lead_id = private.ghl_match_lead(email, phone), updated_at = now()
    where lead_id is null and private.ghl_match_lead(email, phone) is not null;

  return jsonb_build_object('ok', true, 'cita', v_row.appointment_id, 'lead', v_row.lead_id is not null, 'prioritario', v_row.prioritario);
end $$;

revoke all on function public.ingest_agenda(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_agenda(jsonb) to service_role;

-- El panel se actualiza solo cuando llega una cita.
alter publication supabase_realtime add table public.ghl_appointments;
