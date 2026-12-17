-- =====================================================================
-- Banco de objeciones y desempeño de closers (análisis con IA de las llamadas de Fathom).
--
-- 1. Fathom con una cuenta por closer: cada conexión tiene dueño (el closer cuya cuenta es).
--    Vincular la cuenta de un closer ya no borra las de los demás.
-- 2. Cada grabación se cruza con su cita: la cita de GHL (o la llamada del CRM) del mismo lead
--    o del mismo closer, a la misma hora (±75 min). De ahí salen el closer, el resultado y el
--    programa que cargó el closer.
-- 3. call_analyses: un análisis por grabación (objeciones, frases textuales, desempeño contra el
--    script B2B o B2C). call_insights: cada objeción, dolor o deseo con la frase del lead, para
--    las estadísticas. call_weekly_reports: el resumen de la semana (sábado a viernes).
-- 4. Todos los viernes a las 23:00 (hora Argentina) pg_cron llama a la función call-analysis:
--    analiza las llamadas de la semana que falten y arma el resumen.
-- Solo admin. Lo escribe la función call-analysis (service role).
-- =====================================================================

-- ---------- 1. Una conexión de Fathom por closer ----------
alter table private.fathom_connections
  add column owner_id uuid references public.sales_reps(id) on delete set null,   -- closer dueño de la cuenta
  add column owner_name text;

create or replace function public.fathom_conn(p_action text, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.fathom_connections; v_id uuid;
begin
  if p_action = 'get' then
    -- Por id, por dueño (p.owner, '' = sin dueño) o la última.
    select * into r from private.fathom_connections
      where case
        when p ? 'id' then id = (p->>'id')::uuid
        when p ? 'owner' then owner_id is not distinct from nullif(p->>'owner', '')::uuid
        else true end
      order by connected_at desc limit 1;
    return case when r.id is null then null else to_jsonb(r) end;
  elsif p_action = 'create' then
    -- Reemplaza solo la conexión del mismo dueño.
    delete from private.fathom_connections where owner_id is not distinct from nullif(p->>'owner_id', '')::uuid;
    insert into private.fathom_connections (api_key, account_email, account_name, connected_by, connected_by_name, owner_id, owner_name, sync_status)
    values (p->>'api_key', p->>'account_email', p->>'account_name', nullif(p->>'connected_by', '')::uuid, p->>'connected_by_name',
            nullif(p->>'owner_id', '')::uuid, p->>'owner_name', 'sincronizando')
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

-- Estado de todas las conexiones (sin la API key ni el secreto). Mantiene los campos de la
-- última arriba de todo para no romper versiones anteriores del panel.
create or replace function public.fathom_connection_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r private.fathom_connections; v_all jsonb;
begin
  if not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'dueno_id', c.owner_id, 'dueno', c.owner_name, 'cuenta', c.account_email, 'nombre', c.account_name,
      'key_final', right(c.api_key, 4), 'webhook', c.webhook_id is not null,
      'vinculado_por', c.connected_by_name, 'vinculado_el', c.connected_at,
      'ultima_sync', c.last_sync_at, 'estado', c.sync_status, 'error', c.sync_error, 'traidas', c.backfill_count,
      'llamadas', (select count(*) from public.fathom_calls f where f.connection_id = c.id))
    order by c.connected_at), '[]'::jsonb)
  into v_all from private.fathom_connections c;
  select * into r from private.fathom_connections order by connected_at desc limit 1;
  if r.id is null then return jsonb_build_object('conectado', false, 'conexiones', v_all); end if;
  return jsonb_build_object(
    'conectado', true, 'id', r.id, 'cuenta', r.account_email, 'nombre', r.account_name,
    'key_final', right(r.api_key, 4), 'webhook', r.webhook_id is not null,
    'vinculado_por', r.connected_by_name, 'vinculado_el', r.connected_at,
    'ultima_sync', r.last_sync_at, 'estado', r.sync_status, 'error', r.sync_error, 'traidas', r.backfill_count,
    'conexiones', v_all);
end $$;
revoke all on function public.fathom_connection_status() from public, anon;
grant execute on function public.fathom_connection_status() to authenticated;

-- ---------- 2. Grabación ↔ cita ----------
alter table public.fathom_calls
  add column sales_call_id uuid references public.sales_calls(id) on delete set null,
  add column closer_id uuid references public.sales_reps(id) on delete set null;
create index fathom_calls_sales_call_idx on public.fathom_calls (sales_call_id);

-- Antes de guardar: si no tiene cita, busca la de la misma hora (±75 min) del mismo lead (email
-- de un invitado externo) o del mismo closer (el que grabó). Completa lead y closer.
create or replace function private.fathom_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz := coalesce(new.recording_start_time, new.scheduled_start_time, new.fathom_created_at);
  v_emails text[];
  v_recorder uuid;
  v_call uuid;
begin
  select coalesce(array_agg(lower(i->>'email')), '{}') into v_emails
  from jsonb_array_elements(coalesce(new.invitees, '[]'::jsonb)) i
  where coalesce((i->>'is_external')::boolean, true) and coalesce(i->>'email', '') <> '';
  -- Closer que grabó: el dueño de la conexión de Fathom o el que tiene usuario con ese email.
  select owner_id into v_recorder from private.fathom_connections where id = new.connection_id;
  if v_recorder is null then
    select r.id into v_recorder from public.sales_reps r join public.profiles pr on pr.id = r.profile_id
    where new.recorded_by_email is not null and lower(pr.email) = lower(new.recorded_by_email) limit 1;
  end if;

  if new.sales_call_id is null and v_at is not null then
    -- Cita de GHL (ya tiene su llamada del CRM).
    select a.sales_call_id into v_call
    from public.ghl_appointments a
    left join public.leads l on l.id = a.lead_id
    where a.sales_call_id is not null
      and a.start_at between v_at - interval '75 minutes' and v_at + interval '75 minutes'
      and (lower(a.email) = any (v_emails) or lower(l.email) = any (v_emails)
           or (new.lead_id is not null and a.lead_id = new.lead_id)
           or (v_recorder is not null and a.closer_id = v_recorder))
    order by coalesce(lower(a.email) = any (v_emails) or lower(l.email) = any (v_emails) or a.lead_id = new.lead_id, false) desc,
             abs(extract(epoch from a.start_at - v_at))
    limit 1;
    -- Llamada agendada en el CRM.
    if v_call is null then
      select s.id into v_call
      from public.sales_calls s
      join public.lead_launches ll on ll.id = s.lead_launch_id
      join public.leads l on l.id = ll.lead_id
      where s.scheduled_at between v_at - interval '75 minutes' and v_at + interval '75 minutes'
        and (lower(l.email) = any (v_emails) or (new.lead_id is not null and l.id = new.lead_id)
             or (v_recorder is not null and s.closer_id = v_recorder))
      order by coalesce(lower(l.email) = any (v_emails) or l.id = new.lead_id, false) desc, abs(extract(epoch from s.scheduled_at - v_at))
      limit 1;
    end if;
    new.sales_call_id := v_call;
  end if;

  if new.sales_call_id is not null then
    select coalesce(new.closer_id, s.closer_id), coalesce(new.lead_id, ll.lead_id)
      into new.closer_id, new.lead_id
    from public.sales_calls s join public.lead_launches ll on ll.id = s.lead_launch_id
    where s.id = new.sales_call_id;
  end if;
  new.closer_id := coalesce(new.closer_id, v_recorder);
  return new;
end $$;

create trigger fathom_calls_link before insert or update on public.fathom_calls
  for each row execute function private.fathom_link();

-- Vuelve a cruzar las grabaciones sin cita (por si la cita o el closer llegaron después).
create or replace function public.fathom_relink(p_from timestamptz default now() - interval '60 days')
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.role() <> 'service_role' and not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  update public.fathom_calls set updated_at = updated_at
  where sales_call_id is null and coalesce(recording_start_time, created_at) >= p_from;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fathom_relink(timestamptz) from public, anon;
grant execute on function public.fathom_relink(timestamptz) to authenticated, service_role;

-- Las grabaciones que ya están.
update public.fathom_calls set updated_at = updated_at;

-- ---------- 3. Análisis ----------
create table public.call_analyses (
  fathom_call_id uuid primary key references public.fathom_calls(id) on delete cascade,
  status text not null default 'pendiente' check (status in ('pendiente', 'procesando', 'listo', 'error', 'omitida')),
  call_type text check (call_type in ('b2b', 'b2c', 'otra')),
  closer_name text,
  score int check (score between 0 and 100),
  closer_talk_pct numeric(5, 1),           -- % de lo que habló el closer en los primeros 30 min
  analysis jsonb,
  model text,
  usage jsonb,
  error text,
  attempts int not null default 0,
  analyzed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.call_analyses is 'Análisis con IA de cada grabación de Fathom: objeciones, frases del lead y desempeño del closer contra el script B2B o B2C. Lo escribe la función call-analysis.';
create index call_analyses_status_idx on public.call_analyses (status);

create table public.call_insights (
  id uuid primary key default gen_random_uuid(),
  fathom_call_id uuid not null references public.fathom_calls(id) on delete cascade,
  kind text not null check (kind in ('objecion', 'dolor', 'deseo')),
  code text,                                -- B2B-07, B2C-06, NUEVA
  label text,
  matrix text check (matrix in ('logistica', 'miedo', 'humo')),
  theme text,
  quote text not null,
  handled text check (handled in ('bien', 'mal', 'no_se_trato')),
  note text,
  at text,                                  -- minuto de la llamada (mm:ss)
  created_at timestamptz not null default now()
);
create index call_insights_call_idx on public.call_insights (fathom_call_id);
create index call_insights_code_idx on public.call_insights (kind, code);

create table public.call_weekly_reports (
  week_start date primary key,              -- sábado
  week_end date not null,                   -- viernes
  status text not null default 'pendiente' check (status in ('pendiente', 'procesando', 'listo', 'error')),
  calls_count int not null default 0,
  report jsonb,
  stats jsonb,
  model text,
  usage jsonb,
  error text,
  requested_by_name text,
  generated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.call_weekly_reports is 'Resumen semanal (sábado a viernes) de las llamadas de venta: objeciones, desempeño por closer e ideas para marketing.';

alter table public.call_analyses enable row level security;
alter table public.call_insights enable row level security;
alter table public.call_weekly_reports enable row level security;
create policy "call_analyses: solo admin" on public.call_analyses for select to authenticated using ((select private.is_superadmin()));
create policy "call_insights: solo admin" on public.call_insights for select to authenticated using ((select private.is_superadmin()));
create policy "call_weekly_reports: solo admin" on public.call_weekly_reports for select to authenticated using ((select private.is_superadmin()));
revoke all on public.call_analyses, public.call_insights, public.call_weekly_reports from anon;
revoke insert, update, delete on public.call_analyses, public.call_insights, public.call_weekly_reports from authenticated;

alter publication supabase_realtime add table public.call_analyses, public.call_weekly_reports;

-- Pone en cola las grabaciones de un rango (o una sola). Las muy cortas quedan omitidas.
-- p_force vuelve a analizar las que ya estaban.
create or replace function public.call_analysis_enqueue(p_from timestamptz, p_to timestamptz, p_call uuid default null, p_force boolean default false)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.role() <> 'service_role' and not private.is_superadmin() then raise exception 'Sin permisos'; end if;
  insert into public.call_analyses as a (fathom_call_id, status)
  select f.id,
         case when coalesce(f.duration_sec, 0) < 300 or jsonb_array_length(f.transcript) < 20 then 'omitida' else 'pendiente' end
  from public.fathom_calls f
  where (p_call is not null and f.id = p_call)
     or (p_call is null and coalesce(f.recording_start_time, f.scheduled_start_time, f.created_at) >= p_from
         and coalesce(f.recording_start_time, f.scheduled_start_time, f.created_at) < p_to)
  on conflict (fathom_call_id) do update set
    status = case when p_force and a.status <> 'procesando' then excluded.status
                  when a.status = 'error' and a.attempts < 3 then 'pendiente'
                  else a.status end,
    attempts = case when p_force then 0 else a.attempts end,
    error = case when p_force then null else a.error end,
    updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.call_analysis_enqueue(timestamptz, timestamptz, uuid, boolean) from public, anon;
grant execute on function public.call_analysis_enqueue(timestamptz, timestamptz, uuid, boolean) to authenticated, service_role;

-- Toma la próxima grabación pendiente (o una trabada hace más de 15 min). Solo la función.
create or replace function public.call_analysis_claim()
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  update public.call_analyses set status = 'procesando', attempts = attempts + 1, updated_at = now()
  where fathom_call_id = (
    select fathom_call_id from public.call_analyses
    where (status = 'pendiente' or (status = 'procesando' and updated_at < now() - interval '15 minutes')) and attempts < 3
    order by created_at for update skip locked limit 1)
  returning fathom_call_id into v;
  return v;
end $$;
revoke all on function public.call_analysis_claim() from public, anon, authenticated;
grant execute on function public.call_analysis_claim() to service_role;

-- Clave de las corridas programadas (la misma tabla que usa vturb-sync).
create or replace function public.cron_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_key, '') <> '' and p_key = (select key from private.vsl_cron_key);
$$;
revoke all on function public.cron_key_ok(text) from public, anon, authenticated;
grant execute on function public.cron_key_ok(text) to service_role;

-- ---------- 4. Viernes 23:00 (Argentina) = sábado 02:00 UTC ----------
select cron.schedule('call-analysis-weekly', '0 2 * * 6', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/call-analysis',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"weekly"}'::jsonb,
    timeout_milliseconds := 30000
  );
$cron$);
