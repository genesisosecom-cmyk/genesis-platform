-- =====================================================================
-- Pre-venta por WhatsApp API
-- Cada noche de la nutrición (miércoles a lunes, 21:00) el flujo de GHL le ofrece al lead
-- un sistema de IA. Si toca «Quiero un sistema», GHL manda un webhook a
--   POST /functions/v1/ingest/preventa
-- y el lead aparece en Ventas → Pre-venta WhatsApp API para que el equipo lo contacte.
-- Un registro por contacto y lanzamiento: si vuelve a tocar, se suma al contador.
-- =====================================================================

create table public.wa_preventa (
  id uuid primary key default gen_random_uuid(),
  launch_id text references public.launches (id) on update cascade on delete set null,
  contact_key text not null,                       -- id de GHL, o teléfono/email si no vino
  ghl_contact_id text,
  lead_id uuid references public.leads (id) on delete set null,
  lead_launch_id uuid references public.lead_launches (id) on delete set null,
  nombre text not null default '',
  telefono text check (telefono ~ '^[0-9]+$'),
  email text check (email = lower(email)),
  dia text not null default '',                    -- en qué noche tocó el botón (ej. "Mié 9")
  respuestas text not null default '',             -- tags del contacto en GHL (sus respuestas de la nutrición)
  veces int not null default 1 check (veces >= 1),
  estado text not null default 'nuevo' check (estado in ('nuevo', 'contactado', 'agendado', 'descartado')),
  notas text not null default '',
  atendido_por text,
  payload jsonb not null default '{}'::jsonb,      -- último webhook crudo
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (launch_id, contact_key)
);
create index wa_preventa_launch_idx on public.wa_preventa (launch_id, created_at desc);

alter table public.wa_preventa enable row level security;

-- Lo ven y lo trabajan el admin y el equipo comercial (SDR y closers).
create policy "wa_preventa: admin y equipo leen" on public.wa_preventa
  for select to authenticated
  using ((select private.is_superadmin()) or (select private.my_sdr_id()) is not null or (select private.my_closer_id()) is not null);
create policy "wa_preventa: admin y equipo actualizan" on public.wa_preventa
  for update to authenticated
  using ((select private.is_superadmin()) or (select private.my_sdr_id()) is not null or (select private.my_closer_id()) is not null)
  with check ((select private.is_superadmin()) or (select private.my_sdr_id()) is not null or (select private.my_closer_id()) is not null);
create policy "wa_preventa: admin borra" on public.wa_preventa
  for delete to authenticated using ((select private.is_superadmin()));

-- Webhook de GHL. Campos: nombre, apellido, telefono, email, contact_id, dia, tags, launch_id (opcional).
create function public.ingest_preventa(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e text := private.norm_email(p ->> 'email');
  ph text := private.norm_phone(coalesce(p ->> 'telefono', p ->> 'phone'));
  cid text := nullif(trim(coalesce(p ->> 'contact_id', '')), '');
  v_nombre text := trim(concat_ws(' ', nullif(trim(coalesce(p ->> 'nombre', p ->> 'first_name', '')), ''), nullif(trim(coalesce(p ->> 'apellido', p ->> 'last_name', '')), '')));
  launch text := coalesce(nullif(trim(coalesce(p ->> 'launch_id', '')), ''), private.current_launch('webinar'));
  k text := coalesce(cid, ph, e);
  lid uuid;
  ll uuid;
  rid uuid;
  repetido boolean;
begin
  if k is null then
    return jsonb_build_object('ok', false, 'error', 'Falta contact_id, telefono o email');
  end if;
  if launch is not null and not exists (select 1 from public.launches where id = launch) then
    launch := private.current_launch('webinar');
  end if;

  lid := private.find_lead(e, ph, null);
  if lid is not null and launch is not null then
    select id into ll from public.lead_launches where lead_id = lid and launch_id = launch;
  end if;

  select id into rid from public.wa_preventa where launch_id is not distinct from launch and contact_key = k;
  repetido := rid is not null;

  if repetido then
    update public.wa_preventa set
      veces = veces + 1,
      last_at = now(),
      updated_at = now(),
      dia = coalesce(nullif(trim(coalesce(p ->> 'dia', '')), ''), dia),
      respuestas = coalesce(nullif(trim(coalesce(p ->> 'tags', '')), ''), respuestas),
      nombre = case when nombre = '' then v_nombre else nombre end,
      telefono = coalesce(telefono, ph),
      email = coalesce(email, e),
      lead_id = coalesce(lead_id, lid),
      lead_launch_id = coalesce(lead_launch_id, ll),
      payload = p
    where id = rid;
  else
    insert into public.wa_preventa (launch_id, contact_key, ghl_contact_id, lead_id, lead_launch_id, nombre, telefono, email, dia, respuestas, payload)
    values (launch, k, cid, lid, ll, v_nombre, ph, e, trim(coalesce(p ->> 'dia', '')), trim(coalesce(p ->> 'tags', '')), p)
    returning id into rid;
  end if;

  if lid is not null then
    perform private.log_event(lid, launch, 'preventa_wa',
      'Pidió un sistema por WhatsApp API' || coalesce(' (' || nullif(trim(coalesce(p ->> 'dia', '')), '') || ')', ''),
      jsonb_build_object('wa_preventa_id', rid));
  end if;

  return jsonb_build_object('ok', true, 'id', rid, 'repetido', repetido);
end;
$$;
revoke execute on function public.ingest_preventa(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_preventa(jsonb) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_preventa') then
    alter publication supabase_realtime add table public.wa_preventa;
  end if;
end;
$$;
