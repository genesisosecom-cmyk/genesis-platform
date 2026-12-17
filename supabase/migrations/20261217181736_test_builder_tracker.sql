-- Tracker del Test Builder: los conjuntos de cada test y sus números por día.
-- Las reglas de decisión viven en el front (src/testbuilder/tracker.ts) para poder
-- recalcular sin volver a pedir los números. Mientras no esté la conexión con Meta,
-- los números los carga el Analista con lo que pega el alumno.
--
-- tb_tracker_sets  un conjunto por fila (CJ01 | P1A1O1 | fecha), con el veredicto que confirma el alumno
-- tb_tracker_days  gasto y embudo por día, del conjunto (ad_code = '') o de cada anuncio

create table if not exists public.tb_tracker_sets (
  test_id uuid not null references public.tb_tests (id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9-]{2,20}$'),
  concept text not null default '' check (char_length(concept) <= 40),
  name text not null default '' check (char_length(name) <= 200),
  launched_on date,
  active boolean not null default true,
  daily_budget_usd numeric(12, 2),
  confirmed text check (confirmed in ('ganador', 'no_ganador')),
  confirmed_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (test_id, code)
);

create table if not exists public.tb_tracker_days (
  test_id uuid not null,
  set_code text not null,
  ad_code text not null default '' check (char_length(ad_code) <= 20),
  ad_name text not null default '' check (char_length(ad_name) <= 200),
  day date not null,
  spend_usd numeric(12, 2) not null default 0 check (spend_usd >= 0),
  sales integer not null default 0 check (sales >= 0),
  revenue numeric(14, 2) not null default 0 check (revenue >= 0),
  impressions integer not null default 0 check (impressions >= 0),
  reach integer not null default 0 check (reach >= 0),
  link_clicks integer not null default 0 check (link_clicks >= 0),
  views_3s integer not null default 0 check (views_3s >= 0),
  thruplays integer not null default 0 check (thruplays >= 0),
  visits integer not null default 0 check (visits >= 0),
  carts integer not null default 0 check (carts >= 0),
  checkouts integer not null default 0 check (checkouts >= 0),
  ad_active boolean,
  updated_at timestamptz not null default now(),
  primary key (test_id, set_code, ad_code, day),
  foreign key (test_id, set_code) references public.tb_tracker_sets (test_id, code) on delete cascade on update cascade
);

create index if not exists tb_tracker_days_test on public.tb_tracker_days (test_id, day);

create trigger tb_tracker_sets_touch before update on public.tb_tracker_sets for each row execute function public.tb_touch();
create trigger tb_tracker_days_touch before update on public.tb_tracker_days for each row execute function public.tb_touch();

alter table public.tb_tracker_sets enable row level security;
alter table public.tb_tracker_days enable row level security;

create policy "tb_tracker_sets: el dueño del test" on public.tb_tracker_sets for all to authenticated
  using (exists (select 1 from public.tb_tests t where t.id = test_id
                 and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))))
  with check (exists (select 1 from public.tb_tests t where t.id = test_id and t.user_id = (select auth.uid())));

create policy "tb_tracker_days: el dueño del test" on public.tb_tracker_days for all to authenticated
  using (exists (select 1 from public.tb_tests t where t.id = test_id
                 and (t.user_id = (select auth.uid()) or (select private.is_superadmin()))))
  with check (exists (select 1 from public.tb_tests t where t.id = test_id and t.user_id = (select auth.uid())));
