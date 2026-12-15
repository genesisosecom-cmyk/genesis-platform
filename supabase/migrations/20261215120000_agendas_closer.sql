-- =====================================================================
-- Módulo Agendas: el closer que va a tomar cada cita de GHL.
-- Se elige en el panel (solo admin). El cambio queda en el historial del lead
-- (si la cita cruzó con uno). No toca el closer de la llamada del CRM.
-- =====================================================================

alter table public.ghl_appointments
  add column closer_id uuid references public.sales_reps (id) on delete set null,
  add column closer_set_at timestamptz,
  add column closer_set_by text;

create or replace function public.ghl_appointment_set_closer(p_id uuid, p_closer uuid)
returns public.ghl_appointments language plpgsql security definer set search_path = '' as $$
declare
  me text := private.actor_name();
  r public.ghl_appointments;
  v_name text;
  v_launch text;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  if p_closer is not null then
    select name into v_name from public.sales_reps where id = p_closer and closer_status is not null;
    if v_name is null then raise exception 'Ese closer no existe'; end if;
  end if;

  update public.ghl_appointments set
    closer_id = p_closer,
    closer_set_at = case when p_closer is null then null else now() end,
    closer_set_by = case when p_closer is null then null else me end,
    updated_at = now()
  where id = p_id
  returning * into r;
  if r.id is null then raise exception 'La cita no existe'; end if;

  if r.lead_id is not null then
    select launch_id into v_launch from public.lead_launches where lead_id = r.lead_id
      order by optin_at desc nulls last, created_at desc limit 1;
    perform private.log_event(r.lead_id, v_launch, 'agenda_ghl',
      case when p_closer is null then 'Agenda prioritaria: se quitó el closer' else 'Agenda prioritaria: la toma ' || v_name end
        || coalesce(' (cita del ' || to_char(r.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI') || ')', ''),
      jsonb_build_object('appointment_id', r.appointment_id, 'closer_id', p_closer));
  end if;
  return r;
end $$;

revoke all on function public.ghl_appointment_set_closer(uuid, uuid) from public, anon;
grant execute on function public.ghl_appointment_set_closer(uuid, uuid) to authenticated;
