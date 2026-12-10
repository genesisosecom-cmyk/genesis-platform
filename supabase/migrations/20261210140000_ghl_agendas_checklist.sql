-- =====================================================================
-- Módulo Agendas (admin): checklist de cada cita de GHL.
-- Cuatro pasos por cita: triage hecho, enviado por chat, grupo creado y horario confirmado.
-- Cada paso guarda cuándo y quién lo marcó; desmarcar lo borra. El cambio queda en el
-- historial del lead (si la cita cruzó con uno).
-- =====================================================================

alter table public.ghl_appointments
  add column triage_at timestamptz, add column triage_by text,
  add column chat_at timestamptz, add column chat_by text,
  add column grupo_at timestamptz, add column grupo_by text,
  add column confirmado_at timestamptz, add column confirmado_by text;

create or replace function public.ghl_appointment_mark(p_id uuid, p_step text, p_done boolean)
returns public.ghl_appointments language plpgsql security definer set search_path = '' as $$
declare
  me text := private.actor_name();
  r public.ghl_appointments;
  label text;
  v_launch text;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  label := case p_step when 'triage' then 'Triage hecho' when 'chat' then 'Enviado por chat'
    when 'grupo' then 'Grupo creado' when 'confirmado' then 'Confirmó el horario' end;
  if label is null then raise exception 'Paso inválido'; end if;

  update public.ghl_appointments set
    triage_at = case when p_step = 'triage' then case when p_done then coalesce(triage_at, now()) end else triage_at end,
    triage_by = case when p_step = 'triage' then case when p_done then coalesce(triage_by, me) end else triage_by end,
    chat_at = case when p_step = 'chat' then case when p_done then coalesce(chat_at, now()) end else chat_at end,
    chat_by = case when p_step = 'chat' then case when p_done then coalesce(chat_by, me) end else chat_by end,
    grupo_at = case when p_step = 'grupo' then case when p_done then coalesce(grupo_at, now()) end else grupo_at end,
    grupo_by = case when p_step = 'grupo' then case when p_done then coalesce(grupo_by, me) end else grupo_by end,
    confirmado_at = case when p_step = 'confirmado' then case when p_done then coalesce(confirmado_at, now()) end else confirmado_at end,
    confirmado_by = case when p_step = 'confirmado' then case when p_done then coalesce(confirmado_by, me) end else confirmado_by end,
    updated_at = now()
  where id = p_id
  returning * into r;
  if r.id is null then raise exception 'La cita no existe'; end if;

  if r.lead_id is not null then
    select launch_id into v_launch from public.lead_launches where lead_id = r.lead_id
      order by optin_at desc nulls last, created_at desc limit 1;
    perform private.log_event(r.lead_id, v_launch, 'agenda_ghl',
      case when p_done then 'Agenda prioritaria: ' || label else 'Agenda prioritaria: se desmarcó «' || label || '»' end
        || coalesce(' (cita del ' || to_char(r.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI') || ')', ''),
      jsonb_build_object('appointment_id', r.appointment_id, 'paso', p_step, 'hecho', p_done));
  end if;
  return r;
end $$;

revoke all on function public.ghl_appointment_mark(uuid, text, boolean) from public, anon;
grant execute on function public.ghl_appointment_mark(uuid, text, boolean) to authenticated;
