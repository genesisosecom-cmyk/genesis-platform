-- =====================================================================
-- Test Builder: los agentes del Fast Roadmap.
--
-- tb_tests        un test por producto del alumno
-- tb_steps        el estado y lo que entregó cada agente en ese test
-- tb_messages     el chat con cada agente (y con Genesis AI, sin test)
-- tb_costs        el costo por unidad que carga el equipo Genesis (cotización)
-- tb_approvals    los vistos buenos del equipo Genesis (por ejemplo, el GO del Validador)
-- tb_connections  qué tiene conectado cada alumno (sin secretos: los tokens
--                 viven cifrados en funciones aparte)
-- kb_docs         la base de conocimiento: clases, skills, SOPs y reglas del
--                 cerebro de Genesis, con búsqueda en español
--
-- Todo con RLS: cada alumno ve lo suyo; el superadmin, todo.
-- =====================================================================

-- ---------- Tests ----------
create table if not exists public.tb_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'Mi test',
  product text not null default '',
  niche text not null default '',
  current_step text not null default 'buscador',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tb_tests_user on public.tb_tests (user_id, created_at desc);

-- ---------- Pasos (uno por agente y test) ----------
create table if not exists public.tb_steps (
  test_id uuid not null references public.tb_tests (id) on delete cascade,
  step text not null check (step ~ '^[a-z0-9-]{2,40}$'),
  status text not null default 'sin_empezar'
    check (status in ('sin_empezar', 'trabajando', 'esperando', 'listo')),
  -- Lo que el alumno tiene que hacer o decidir ahora (se muestra en la estrella)
  waiting_for text not null default '',
  summary text not null default '',
  output jsonb not null default '{}'::jsonb,
  session_id text,
  updated_at timestamptz not null default now(),
  primary key (test_id, step)
);

-- ---------- Chat ----------
create table if not exists public.tb_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  test_id uuid references public.tb_tests (id) on delete cascade,
  agent text not null check (agent ~ '^[a-z0-9-]{2,40}$'),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(content) <= 200000),
  created_at timestamptz not null default now()
);
create index if not exists tb_messages_thread on public.tb_messages (user_id, test_id, agent, created_at);

-- ---------- Cotización: el equipo Genesis carga el costo ----------
create table if not exists public.tb_costs (
  test_id uuid primary key references public.tb_tests (id) on delete cascade,
  unit_cost numeric(14, 2) not null check (unit_cost > 0),
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  units_note text not null default '',
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now()
);

-- Las notas internas de la cotización (laboratorio, mínimos, plazos) no las ve el alumno.
create table if not exists public.tb_cost_notes (
  test_id uuid primary key references public.tb_tests (id) on delete cascade,
  notes text not null default '' check (char_length(notes) <= 4000),
  updated_at timestamptz not null default now()
);

-- ---------- Vistos buenos del equipo (el GO de la validación) ----------
create table if not exists public.tb_approvals (
  test_id uuid not null references public.tb_tests (id) on delete cascade,
  step text not null check (step ~ '^[a-z0-9-]{2,40}$'),
  note text not null default '' check (char_length(note) <= 2000),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz not null default now(),
  primary key (test_id, step)
);

-- ---------- Conexiones del alumno (estado, sin secretos) ----------
create table if not exists public.tb_connections (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('claude', 'meta', 'shopify', 'fabrica', 'marca', 'fiscal')),
  status text not null default 'pendiente' check (status in ('pendiente', 'conectado', 'error')),
  detail jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

-- ---------- Base de conocimiento ----------
create table if not exists public.kb_docs (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9/_.-]{1,160}$'),
  kind text not null check (kind in ('clase', 'skill', 'sop', 'regla', 'fabrica', 'conocimiento', 'recurso')),
  title text not null,
  -- Agentes que lo usan como base (ids de src/testbuilder/agents.ts); vacío = todos
  agents text[] not null default '{}',
  source text not null default '',
  body text not null,
  tsv tsvector generated always as (
    setweight(to_tsvector('spanish', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('spanish', coalesce(body, '')), 'B')
  ) stored,
  updated_at timestamptz not null default now()
);
create index if not exists kb_docs_tsv on public.kb_docs using gin (tsv);
create index if not exists kb_docs_agents on public.kb_docs using gin (agents);

-- Búsqueda: los documentos que mejor responden, con un fragmento.
create or replace function public.kb_search(q text, agent text default null, n int default 6)
returns table (slug text, kind text, title text, snippet text, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  with query as (select websearch_to_tsquery('spanish', coalesce(q, '')) as tq)
  select d.slug, d.kind, d.title,
         ts_headline('spanish', d.body, query.tq,
           'MaxWords=60, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "') as snippet,
         ts_rank(d.tsv, query.tq) as rank
  from public.kb_docs d, query
  where d.tsv @@ query.tq
    and (agent is null or d.agents = '{}' or agent = any (d.agents))
  order by rank desc
  limit least(greatest(coalesce(n, 6), 1), 12);
$$;

-- ---------- updated_at ----------
create or replace function public.tb_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tb_tests_touch on public.tb_tests;
create trigger tb_tests_touch before update on public.tb_tests for each row execute function public.tb_touch();
drop trigger if exists tb_steps_touch on public.tb_steps;
create trigger tb_steps_touch before update on public.tb_steps for each row execute function public.tb_touch();
drop trigger if exists tb_cost_notes_touch on public.tb_cost_notes;
create trigger tb_cost_notes_touch before update on public.tb_cost_notes for each row execute function public.tb_touch();
drop trigger if exists tb_connections_touch on public.tb_connections;
create trigger tb_connections_touch before update on public.tb_connections for each row execute function public.tb_touch();

-- ---------- RLS ----------
alter table public.tb_tests enable row level security;
alter table public.tb_steps enable row level security;
alter table public.tb_messages enable row level security;
alter table public.tb_costs enable row level security;
alter table public.tb_cost_notes enable row level security;
alter table public.tb_approvals enable row level security;
alter table public.tb_connections enable row level security;
alter table public.kb_docs enable row level security;

create policy "tb_tests: el dueño" on public.tb_tests for all to authenticated
  using (user_id = (select auth.uid()) or (select private.is_superadmin()))
  with check (user_id = (select auth.uid()) or (select private.is_superadmin()));

create policy "tb_steps: el dueño del test" on public.tb_steps for all to authenticated
  using (exists (select 1 from public.tb_tests t where t.id = test_id
                 and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))))
  with check (exists (select 1 from public.tb_tests t where t.id = test_id
                      and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))));

create policy "tb_messages: el dueño" on public.tb_messages for all to authenticated
  using (user_id = (select auth.uid()) or (select private.is_superadmin()))
  with check (user_id = (select auth.uid())
              and (test_id is null or exists (select 1 from public.tb_tests t
                                              where t.id = test_id and t.user_id = (select auth.uid()))));

-- La cotización la ve el alumno y solo la carga el equipo (superadmin).
create policy "tb_costs: ver" on public.tb_costs for select to authenticated
  using (exists (select 1 from public.tb_tests t where t.id = test_id
                 and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))));
create policy "tb_costs: cargar el equipo" on public.tb_costs for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));

create policy "tb_cost_notes: solo el equipo" on public.tb_cost_notes for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));

-- El visto bueno lo ve el alumno y solo lo da el equipo (superadmin).
create policy "tb_approvals: ver" on public.tb_approvals for select to authenticated
  using (exists (select 1 from public.tb_tests t where t.id = test_id
                 and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))));
create policy "tb_approvals: dar el equipo" on public.tb_approvals for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));

create policy "tb_connections: el dueño" on public.tb_connections for all to authenticated
  using (user_id = (select auth.uid()) or (select private.is_superadmin()))
  with check (user_id = (select auth.uid()));

-- La base de conocimiento la lee cualquier usuario del campus; se carga con la service role.
create policy "kb_docs: leer" on public.kb_docs for select to authenticated using (true);

-- El equipo Genesis (superadmin) carga y actualiza el cerebro desde el admin del campus.
create policy "kb_docs: cargar el equipo" on public.kb_docs for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));

drop trigger if exists kb_docs_touch on public.kb_docs;
create trigger kb_docs_touch before update on public.kb_docs for each row execute function public.tb_touch();
