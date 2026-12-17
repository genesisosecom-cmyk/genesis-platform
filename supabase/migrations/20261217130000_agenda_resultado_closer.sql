-- =====================================================================
-- Resultado de las citas de GHL desde el panel del closer.
--
-- Cada cita de GHL con closer asignado tiene su llamada en el CRM (public.sales_calls), así el
-- closer la ve en su panel y carga asistencia, resultado (cerró, seguimiento, no cerró), venta,
-- pagos y el reporte para marketing con el flujo que ya existe (crm_record_call_result), que
-- crea el cliente y los pagos solo. Es el único lugar donde se carga el resultado.
--
-- La llamada se mantiene sola desde la cita:
--  · al asignar o cambiar el closer, se crea o se le cambia el closer (si todavía no tiene resultado);
--  · al mover la cita (en el panel o desde GHL), cambia el horario;
--  · si la cita se cancela en GHL o se le saca el closer, la llamada queda cancelada (si no tiene resultado).
-- Si la cita no cruzó con ningún lead (agendó sin registrarse), se crea el lead con los datos de la
-- cita en el lanzamiento más reciente.
-- =====================================================================

alter table public.ghl_appointments
  add column sales_call_id uuid unique references public.sales_calls (id) on delete set null;

create or replace function private.ghl_sync_call(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.ghl_appointments;
  c public.sales_calls;
  v_ll uuid;
  v_launch text;
  v_lead uuid;
  v_sdr uuid;
  v_cancel boolean;
begin
  select * into r from public.ghl_appointments where id = p_id for update;
  if r.id is null then return null; end if;
  v_cancel := lower(coalesce(r.status, '')) in ('cancelled', 'canceled', 'invalid');
  if r.sales_call_id is not null then
    select * into c from public.sales_calls where id = r.sales_call_id for update;
  end if;

  -- Sin closer o cancelada: la llamada (si existe y no tiene resultado) queda cancelada.
  if r.closer_id is null or v_cancel then
    if c.id is not null and c.result is null and c.status = 'agendada' then
      update public.sales_calls set status = 'cancelada', updated_at = now() where id = c.id;
    end if;
    return c.id;
  end if;

  -- Ya tiene llamada: se actualizan closer y horario mientras no tenga resultado.
  if c.id is not null then
    if c.result is null and c.status <> 'realizada' then
      update public.sales_calls set
        closer_id = r.closer_id,
        scheduled_at = coalesce(r.start_at, scheduled_at),
        status = case when status = 'cancelada' then 'agendada' else status end,
        updated_at = now()
      where id = c.id;
    end if;
    return c.id;
  end if;

  -- Lead: el que cruzó por email o teléfono, o uno nuevo con los datos de la cita.
  v_lead := r.lead_id;
  if v_lead is null then
    if r.email is null and r.phone is null then return null; end if;
    select id into v_launch from public.launches order by created_at desc limit 1;
    if v_launch is null then return null; end if;
    insert into public.leads (email, phone, full_name)
    values (nullif(lower(btrim(r.email)), ''), nullif(regexp_replace(coalesce(r.phone, ''), '\D', '', 'g'), ''),
            coalesce(nullif(btrim(r.full_name), ''), r.email, r.phone))
    returning id into v_lead;
    insert into public.lead_launches (lead_id, launch_id) values (v_lead, v_launch);
    perform private.log_event(v_lead, v_launch, 'agenda_ghl',
      'Lead creado desde la agenda de GHL (agendó sin estar registrado)',
      jsonb_build_object('appointment_id', r.appointment_id));
    -- Al vincular el lead, el trigger vuelve a llamar a esta función y crea la llamada.
    update public.ghl_appointments set lead_id = v_lead where id = r.id;
    return (select sales_call_id from public.ghl_appointments where id = r.id);
  end if;

  select id, launch_id into v_ll, v_launch from public.lead_launches where lead_id = v_lead
    order by optin_at desc nulls last, created_at desc limit 1;
  if v_ll is null then return null; end if;
  select sdr_id into v_sdr from public.leads where id = v_lead;

  insert into public.sales_calls (lead_launch_id, closer_id, sdr_id, scheduled_at, scheduled_by_name, sdr_note)
  values (v_ll, r.closer_id, v_sdr, coalesce(r.start_at, now()), 'Agenda GHL', nullif(btrim(coalesce(r.notes, '')), ''))
  returning id into c.id;
  update public.ghl_appointments set sales_call_id = c.id where id = r.id;
  return c.id;
end $$;

create or replace function private.ghl_appointments_sync_trg()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.ghl_sync_call(new.id);
  return null;
end $$;

-- Solo cuando cambia algo que afecta la llamada (no al guardar sales_call_id ni los checks del equipo).
create trigger ghl_appointments_sync_call
  after insert or update of closer_id, start_at, status, lead_id on public.ghl_appointments
  for each row execute function private.ghl_appointments_sync_trg();

-- Las citas que ya tienen closer: se les crea su llamada ahora.
do $$
declare a record;
begin
  for a in select id from public.ghl_appointments where closer_id is not null and sales_call_id is null loop
    perform private.ghl_sync_call(a.id);
  end loop;
end $$;
