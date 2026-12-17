-- =====================================================================
-- Agendas: rutina del closer por cita, con hora límite para cada etapa.
--
--   Grupo creado ........ 24 h antes      VSL enviado ......... 24 h antes
--   Confirmó la llamada . 24 h antes      Confirmación del día . 4 h antes
--   Seguimiento ......... 2 h antes       Seguimiento ......... 1 h antes
--   Listo para la llamada 20 min antes
--
-- Las horas límite se calculan en el panel a partir del horario de la cita (si la cita se mueve,
-- se mueven con ella). Acá se guarda cada check: cuándo y quién lo marcó; desmarcar lo borra.
-- Grupo creado y Confirmó ya existían (grupo_at, confirmado_at) y se conservan. Triage y
-- Enviado por chat dejan de mostrarse; sus datos quedan.
--
-- Marca: el admin cualquier cita; el closer solo las que tiene asignadas. El closer también
-- puede leer sus citas (para verlas en su panel). Cada check queda en el historial del lead.
-- =====================================================================

alter table public.ghl_appointments
  add column vsl_at timestamptz, add column vsl_by text,
  add column dia_at timestamptz, add column dia_by text,
  add column seg2_at timestamptz, add column seg2_by text,
  add column seg1_at timestamptz, add column seg1_by text,
  add column listo_at timestamptz, add column listo_by text;

-- El closer ve las citas que tiene asignadas.
create policy "ghl_appointments: el closer ve las suyas" on public.ghl_appointments
  for select to authenticated
  using (closer_id is not null and closer_id = (select private.my_closer_id()));

create or replace function public.ghl_appointment_mark(p_id uuid, p_step text, p_done boolean)
returns public.ghl_appointments language plpgsql security definer set search_path = '' as $$
declare
  me text := private.actor_name();
  r public.ghl_appointments;
  label text;
  v_closer uuid;
  v_launch text;
begin
  label := case p_step
    when 'triage' then 'Triage hecho' when 'chat' then 'Enviado por chat'
    when 'grupo' then 'Grupo creado' when 'vsl' then 'VSL enviado'
    when 'confirmado' then 'Confirmó la llamada' when 'dia' then 'Confirmación del día'
    when 'seg2' then 'Seguimiento 2 h antes' when 'seg1' then 'Seguimiento 1 h antes'
    when 'listo' then 'Listo para la llamada' end;
  if label is null then raise exception 'Paso inválido'; end if;

  select closer_id into v_closer from public.ghl_appointments where id = p_id;
  if not found then raise exception 'La cita no existe'; end if;
  if not private.is_superadmin()
     and (v_closer is null or v_closer is distinct from private.my_closer_id()) then
    raise exception 'Sin permisos: solo el closer asignado o un admin';
  end if;

  -- p_step está validado arriba: solo puede ser uno de los nombres de columna fijos.
  execute format(
    'update public.ghl_appointments set %1$I = case when $1 then coalesce(%1$I, now()) end, '
    '%2$I = case when $1 then coalesce(%2$I, $2) end, updated_at = now() where id = $3 returning *',
    p_step || '_at', p_step || '_by')
  into r using p_done, me, p_id;

  if r.lead_id is not null then
    select launch_id into v_launch from public.lead_launches where lead_id = r.lead_id
      order by optin_at desc nulls last, created_at desc limit 1;
    perform private.log_event(r.lead_id, v_launch, 'agenda_ghl',
      case when p_done then 'Agenda: ' || label else 'Agenda: se desmarcó «' || label || '»' end
        || coalesce(' (cita del ' || to_char(r.start_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI') || ')', ''),
      jsonb_build_object('appointment_id', r.appointment_id, 'paso', p_step, 'hecho', p_done));
  end if;
  return r;
end $$;

revoke all on function public.ghl_appointment_mark(uuid, text, boolean) from public, anon;
grant execute on function public.ghl_appointment_mark(uuid, text, boolean) to authenticated;
