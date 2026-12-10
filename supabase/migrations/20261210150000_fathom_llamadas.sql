-- =====================================================================
-- Banco de llamadas: grabaciones de Fathom en el admin.
--
-- Un admin vincula una API key de Fathom (Admin → Ventas → Llamadas). La función fathom:
--   · valida la key, crea un webhook en Fathom apuntando a /functions/v1/fathom/webhook?c=<id>
--     y trae las llamadas del último mes (backfill);
--   · recibe el webhook «New meeting content ready» (firma verificada con el secreto del webhook)
--     cada vez que termina una llamada y Fathom la procesa;
--   · «Sincronizar» vuelve a pedir las llamadas desde la última sincronización (por si se perdió
--     un webhook).
-- La API key y el secreto del webhook viven en private.fathom_connections: no se exponen por la
-- API. El panel ve el estado de la conexión con fathom_connection_status() (sin la key).
-- Cada llamada se cruza con el lead por el email de algún invitado externo.
-- =====================================================================

create table private.fathom_connections (
  id uuid primary key default gen_random_uuid(),
  api_key text not null,
  webhook_id text,
  webhook_secret text,
  account_email text,
  account_name text,
  connected_by uuid references public.profiles(id) on delete set null,
  connected_by_name text,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  sync_status text not null default 'pendiente' check (sync_status in ('pendiente', 'sincronizando', 'ok', 'error')),
  sync_error text,
  backfill_count int not null default 0
);

create table public.fathom_calls (
  id uuid primary key default gen_random_uuid(),
  recording_id bigint not null unique,
  connection_id uuid,
  title text not null default '',
  meeting_title text,
  meeting_type text,
  url text,
  share_url text,
  meeting_url text,
  fathom_created_at timestamptz,
  scheduled_start_time timestamptz,
  scheduled_end_time timestamptz,
  recording_start_time timestamptz,
  recording_end_time timestamptz,
  duration_sec int generated always as (greatest(0, extract(epoch from recording_end_time - recording_start_time))::int) stored,
  transcript_language text,
  invitees_type text,
  invitees jsonb not null default '[]'::jsonb,
  recorded_by_name text,
  recorded_by_email text,
  recorded_by_team text,
  summary_md text,
  summary_template text,
  action_items jsonb not null default '[]'::jsonb,
  highlights jsonb not null default '[]'::jsonb,
  transcript jsonb not null default '[]'::jsonb,
  crm_matches jsonb,
  lead_id uuid references public.leads(id) on delete set null,
  source text not null default 'webhook' check (source in ('webhook', 'sync')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.fathom_calls is 'Banco de llamadas: grabaciones de Fathom (webhook y sincronización), cruzadas con el lead por el email de un invitado externo.';
create index fathom_calls_start_idx on public.fathom_calls (coalesce(recording_start_time, fathom_created_at) desc);
create index fathom_calls_lead_idx on public.fathom_calls (lead_id);

alter table public.fathom_calls enable row level security;
create policy "fathom_calls: solo admin" on public.fathom_calls
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.fathom_calls from anon;
revoke insert, update, delete on public.fathom_calls from authenticated;

-- Fecha de Fathom → timestamptz (null si viene vacía o rota).
create or replace function private.fathom_ts(t text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
begin
  return nullif(btrim(t), '')::timestamptz;
exception when others then
  return null;
end $$;

-- Guarda (o actualiza) una llamada con el objeto Meeting de Fathom. Solo la función fathom.
create or replace function public.fathom_upsert_call(p jsonb, p_connection uuid, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rec bigint := nullif(p->>'recording_id', '')::bigint;
  v_lead uuid;
  v_new boolean;
begin
  if v_rec is null then return jsonb_build_object('ok', false, 'error', 'Falta recording_id'); end if;
  -- Lead: el primer invitado externo cuyo email coincide con un lead.
  select l.id into v_lead
  from jsonb_array_elements(coalesce(p->'calendar_invitees', '[]'::jsonb)) i
  join public.leads l on lower(l.email) = lower(i->>'email')
  where coalesce((i->>'is_external')::boolean, true)
  order by l.created_at limit 1;

  insert into public.fathom_calls as c (
    recording_id, connection_id, title, meeting_title, meeting_type, url, share_url, meeting_url,
    fathom_created_at, scheduled_start_time, scheduled_end_time, recording_start_time, recording_end_time,
    transcript_language, invitees_type, invitees, recorded_by_name, recorded_by_email, recorded_by_team,
    summary_md, summary_template, action_items, highlights, transcript, crm_matches, lead_id, source)
  values (
    v_rec, p_connection, coalesce(p->>'title', p->>'meeting_title', ''), p->>'meeting_title', p->>'meeting_type',
    p->>'url', p->>'share_url', p->>'meeting_url',
    private.fathom_ts(p->>'created_at'), private.fathom_ts(p->>'scheduled_start_time'), private.fathom_ts(p->>'scheduled_end_time'),
    private.fathom_ts(p->>'recording_start_time'), private.fathom_ts(p->>'recording_end_time'),
    p->>'transcript_language', p->>'calendar_invitees_domains_type', coalesce(p->'calendar_invitees', '[]'::jsonb),
    p->'recorded_by'->>'name', lower(p->'recorded_by'->>'email'), p->'recorded_by'->>'team',
    p->'default_summary'->>'markdown_formatted', p->'default_summary'->>'template_name',
    coalesce(nullif(p->'action_items', 'null'::jsonb), '[]'::jsonb), coalesce(nullif(p->'highlights', 'null'::jsonb), '[]'::jsonb),
    coalesce(nullif(p->'transcript', 'null'::jsonb), '[]'::jsonb), nullif(p->'crm_matches', 'null'::jsonb), v_lead,
    case when p_source = 'sync' then 'sync' else 'webhook' end)
  on conflict (recording_id) do update set
    connection_id = coalesce(excluded.connection_id, c.connection_id),
    title = coalesce(nullif(excluded.title, ''), c.title),
    meeting_title = coalesce(excluded.meeting_title, c.meeting_title),
    meeting_type = coalesce(excluded.meeting_type, c.meeting_type),
    url = coalesce(excluded.url, c.url),
    share_url = coalesce(excluded.share_url, c.share_url),
    meeting_url = coalesce(excluded.meeting_url, c.meeting_url),
    fathom_created_at = coalesce(excluded.fathom_created_at, c.fathom_created_at),
    scheduled_start_time = coalesce(excluded.scheduled_start_time, c.scheduled_start_time),
    scheduled_end_time = coalesce(excluded.scheduled_end_time, c.scheduled_end_time),
    recording_start_time = coalesce(excluded.recording_start_time, c.recording_start_time),
    recording_end_time = coalesce(excluded.recording_end_time, c.recording_end_time),
    transcript_language = coalesce(excluded.transcript_language, c.transcript_language),
    invitees_type = coalesce(excluded.invitees_type, c.invitees_type),
    invitees = case when jsonb_array_length(excluded.invitees) > 0 then excluded.invitees else c.invitees end,
    recorded_by_name = coalesce(excluded.recorded_by_name, c.recorded_by_name),
    recorded_by_email = coalesce(excluded.recorded_by_email, c.recorded_by_email),
    recorded_by_team = coalesce(excluded.recorded_by_team, c.recorded_by_team),
    summary_md = coalesce(excluded.summary_md, c.summary_md),
    summary_template = coalesce(excluded.summary_template, c.summary_template),
    action_items = case when jsonb_array_length(excluded.action_items) > 0 then excluded.action_items else c.action_items end,
    highlights = case when jsonb_array_length(excluded.highlights) > 0 then excluded.highlights else c.highlights end,
    transcript = case when jsonb_array_length(excluded.transcript) > 0 then excluded.transcript else c.transcript end,
    crm_matches = coalesce(excluded.crm_matches, c.crm_matches),
    lead_id = coalesce(excluded.lead_id, c.lead_id),
    updated_at = now()
  returning (xmax = 0) into v_new;

  return jsonb_build_object('ok', true, 'recording_id', v_rec, 'nueva', v_new, 'lead', v_lead is not null);
end $$;
revoke all on function public.fathom_upsert_call(jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.fathom_upsert_call(jsonb, uuid, text) to service_role;

-- Estado de la conexión para el panel (sin la API key ni el secreto).
create or replace function public.fathom_connection_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r private.fathom_connections;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  select * into r from private.fathom_connections order by connected_at desc limit 1;
  if r.id is null then return jsonb_build_object('conectado', false); end if;
  return jsonb_build_object(
    'conectado', true, 'id', r.id, 'cuenta', r.account_email, 'nombre', r.account_name,
    'key_final', right(r.api_key, 4), 'webhook', r.webhook_id is not null,
    'vinculado_por', r.connected_by_name, 'vinculado_el', r.connected_at,
    'ultima_sync', r.last_sync_at, 'estado', r.sync_status, 'error', r.sync_error, 'traidas', r.backfill_count);
end $$;
revoke all on function public.fathom_connection_status() from public, anon;
grant execute on function public.fathom_connection_status() to authenticated;

alter publication supabase_realtime add table public.fathom_calls;

-- Acceso de la función fathom (service_role) a la conexión, que está en el esquema privado.
create or replace function public.fathom_conn(p_action text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.fathom_connections; v_id uuid;
begin
  if p_action = 'get' then
    select * into r from private.fathom_connections
      where (p->>'id') is null or id = (p->>'id')::uuid order by connected_at desc limit 1;
    return case when r.id is null then null else to_jsonb(r) end;
  elsif p_action = 'create' then
    delete from private.fathom_connections where true;
    insert into private.fathom_connections (api_key, account_email, account_name, connected_by, connected_by_name, sync_status)
    values (p->>'api_key', p->>'account_email', p->>'account_name', nullif(p->>'connected_by', '')::uuid, p->>'connected_by_name', 'sincronizando')
    returning id into v_id;
    return jsonb_build_object('id', v_id);
  elsif p_action = 'update' then
    update private.fathom_connections set
      webhook_id = case when p ? 'webhook_id' then p->>'webhook_id' else webhook_id end,
      webhook_secret = case when p ? 'webhook_secret' then p->>'webhook_secret' else webhook_secret end,
      account_email = coalesce(account_email, p->>'account_email'),
      account_name = coalesce(account_name, p->>'account_name'),
      last_sync_at = case when p ? 'last_sync_at' then (p->>'last_sync_at')::timestamptz else last_sync_at end,
      sync_status = coalesce(p->>'sync_status', sync_status),
      sync_error = case when p ? 'sync_error' then p->>'sync_error' else sync_error end,
      backfill_count = case when p ? 'backfill_count' then (p->>'backfill_count')::int else backfill_count end
    where id = (p->>'id')::uuid;
    return jsonb_build_object('ok', found);
  elsif p_action = 'delete' then
    delete from private.fathom_connections where id = (p->>'id')::uuid;
    return jsonb_build_object('ok', found);
  end if;
  raise exception 'Acción inválida';
end $$;
revoke all on function public.fathom_conn(text, jsonb) from public, anon, authenticated;
grant execute on function public.fathom_conn(text, jsonb) to service_role;
