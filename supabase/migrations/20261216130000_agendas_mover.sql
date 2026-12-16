-- =====================================================================
-- Módulo Agendas: mover una cita de día u horario desde el calendario del panel.
--
-- El cambio queda SOLO en el campus: no se avisa a GoHighLevel (el campus no tiene acceso a su
-- API), así que GHL, sus recordatorios y el lead siguen con el horario original.
-- Para que el próximo aviso de GHL no pise el horario movido, se guarda aparte el último
-- horario que mandó GHL (ghl_start_at / ghl_end_at):
--   · si GHL vuelve a mandar el mismo horario (p. ej. un cambio de estado), queda el del campus;
--   · si GHL manda un horario distinto (el lead reagendó), gana el de GHL y la cita deja de
--     figurar como movida.
-- Cada movida queda en el historial del lead.
-- =====================================================================

alter table public.ghl_appointments
  add column ghl_start_at timestamptz,
  add column ghl_end_at timestamptz,
  add column moved_at timestamptz,
  add column moved_by text;

comment on column public.ghl_appointments.ghl_start_at is 'Último horario de inicio que mandó GHL (start_at puede ser otro si la cita se movió en el campus).';
comment on column public.ghl_appointments.moved_at is 'Cuándo se movió la cita en el campus. Null si tiene el horario de GHL.';

update public.ghl_appointments set ghl_start_at = start_at, ghl_end_at = end_at;

create or replace function public.ghl_appointment_move(p_id uuid, p_start timestamptz, p_end timestamptz default null)
returns public.ghl_appointments language plpgsql security definer set search_path = '' as $$
declare
  me text := private.actor_name();
  prev public.ghl_appointments;
  r public.ghl_appointments;
  v_end timestamptz;
  v_back boolean;
  v_launch text;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  if p_start is null then raise exception 'Falta el horario nuevo'; end if;
  select * into prev from public.ghl_appointments where id = p_id for update;
  if prev.id is null then raise exception 'La cita no existe'; end if;

  -- Sin hora de fin se mantiene la duración (45 minutos si GHL no la mandó).
  v_end := coalesce(p_end, p_start + coalesce(prev.end_at - prev.start_at, interval '45 minutes'));
  if v_end <= p_start then raise exception 'La hora de fin tiene que ser después del inicio'; end if;
  -- Volver al horario de GHL deja de contar como movida.
  v_back := p_start = prev.ghl_start_at;

  update public.ghl_appointments set
    start_at = p_start,
    end_at = v_end,
    moved_at = case when v_back then null else now() end,
    moved_by = case when v_back then null else me end,
    updated_at = now()
  where id = p_id
  returning * into r;

  if r.lead_id is not null then
    select launch_id into v_launch from public.lead_launches where lead_id = r.lead_id
      order by optin_at desc nulls last, created_at desc limit 1;
    perform private.log_event(r.lead_id, v_launch, 'agenda_ghl',
      'Agenda prioritaria: se movió en el campus'
        || coalesce(' del ' || to_char(prev.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'), '')
        || ' al ' || to_char(r.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI')
        || case when v_back then ' (vuelve al horario de GHL)' else ' (GHL sigue con el horario original)' end,
      jsonb_build_object('appointment_id', r.appointment_id, 'de', prev.start_at, 'a', r.start_at, 'ghl_start_at', r.ghl_start_at));
  end if;
  return r;
end $$;

revoke all on function public.ghl_appointment_move(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.ghl_appointment_move(uuid, timestamptz, timestamptz) to authenticated;

-- El webhook de GHL ahora guarda su horario aparte y respeta las citas movidas en el campus
-- mientras GHL no cambie el horario. El resto queda igual que en 20261210130000_ghl_agendas.sql.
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
  v_end timestamptz := private.ghl_ts(coalesce(cd->>'end_time', cal->>'endTime', cal->>'end_time'), v_tz);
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
    if v_start is null or coalesce(v_email, v_phone, p->>'contact_id') is null then
      return jsonb_build_object('ok', false, 'error', 'Falta el id de la cita (calendar.appointmentId) o la hora y el contacto');
    end if;
    v_appt := md5(concat_ws('|', coalesce(p->>'contact_id', v_email, v_phone), v_cal, v_start::text));
  end if;
  v_lead := private.ghl_match_lead(v_email, v_phone);
  select * into v_prev from public.ghl_appointments where appointment_id = v_appt;

  insert into public.ghl_appointments as a (appointment_id, calendar_id, calendar_name, status, start_at, end_at, ghl_start_at, ghl_end_at, timezone, contact_id, full_name, email, phone, notes, lead_id, payload)
  values (v_appt, nullif(coalesce(cd->>'calendar_id', cal->>'id', p->>'calendar_id'), ''), v_cal, v_status, v_start,
          v_end, v_start, v_end, v_tz,
          nullif(coalesce(p->>'contact_id', p->'contact'->>'id'), ''), v_name, v_email, v_phone,
          nullif(btrim(coalesce(cd->>'notes', cal->>'notes', '')), ''), v_lead, p - 'token')
  on conflict (appointment_id) do update set
    calendar_id = coalesce(excluded.calendar_id, a.calendar_id),
    calendar_name = coalesce(nullif(excluded.calendar_name, ''), a.calendar_name),
    status = coalesce(excluded.status, a.status),
    -- Movida en el campus y GHL sin horario nuevo: se queda el del campus.
    start_at = case when a.moved_at is not null and (excluded.start_at is null or excluded.start_at = a.ghl_start_at)
      then a.start_at else coalesce(excluded.start_at, a.start_at) end,
    end_at = case when a.moved_at is not null and (excluded.start_at is null or excluded.start_at = a.ghl_start_at)
      then a.end_at else coalesce(excluded.end_at, a.end_at) end,
    moved_at = case when a.moved_at is not null and (excluded.start_at is null or excluded.start_at = a.ghl_start_at)
      then a.moved_at end,
    moved_by = case when a.moved_at is not null and (excluded.start_at is null or excluded.start_at = a.ghl_start_at)
      then a.moved_by end,
    ghl_start_at = coalesce(excluded.ghl_start_at, a.ghl_start_at),
    ghl_end_at = coalesce(excluded.ghl_end_at, a.ghl_end_at),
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

  update public.ghl_appointments set lead_id = private.ghl_match_lead(email, phone), updated_at = now()
    where lead_id is null and private.ghl_match_lead(email, phone) is not null;

  return jsonb_build_object('ok', true, 'cita', v_row.appointment_id, 'lead', v_row.lead_id is not null, 'prioritario', v_row.prioritario);
end $$;
