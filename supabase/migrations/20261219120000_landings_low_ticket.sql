-- Landings del low ticket (Fast Roadmap + Test Builder): qué landing convierte mejor.
--
-- lp_events: lo que pasa en cada landing (visita, llegó a la oferta, tocó comprar), por sesión.
-- lp_sales:  las ventas que avisa el webhook de Whop, con la landing y la sesión que viajan
--            en la metadata del checkout.
-- Las escribe solo la Edge Function `lp` (service role). El admin las lee.

create table public.lp_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  landing text not null check (landing in ('digital', 'producto', 'vsl')),
  event text not null check (event in ('visita', 'oferta', 'click')),
  session text not null check (length(session) between 8 and 64),
  plan text check (plan in ('base', 'pro')),
  utm jsonb not null default '{}'::jsonb
);
create index lp_events_at on public.lp_events (at desc);
create index lp_events_landing on public.lp_events (landing, event, at desc);
-- Una visita y una llegada a la oferta por sesión: recargar la página no infla los números.
create unique index lp_events_once on public.lp_events (landing, session, event) where event in ('visita', 'oferta');

create table public.lp_sales (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  whop_id text not null unique,
  landing text,
  session text,
  plan text,
  amount numeric,
  currency text,
  email text,
  utm jsonb not null default '{}'::jsonb,
  raw jsonb not null
);
create index lp_sales_at on public.lp_sales (at desc);

alter table public.lp_events enable row level security;
alter table public.lp_sales enable row level security;

create policy "lp_events: admin ve" on public.lp_events
  for select to authenticated using ((select private.is_superadmin()));
create policy "lp_sales: admin ve" on public.lp_sales
  for select to authenticated using ((select private.is_superadmin()));

-- Resumen por landing entre dos fechas: sesiones, llegadas a la oferta, clics y ventas.
create or replace function public.lp_resumen(desde timestamptz, hasta timestamptz)
returns table (landing text, visitas bigint, oferta bigint, clics bigint, ventas bigint, ingresos numeric)
language sql stable security invoker
set search_path = public
as $$
  with l(landing) as (values ('digital'), ('producto'), ('vsl')),
  e as (
    select landing,
      count(*) filter (where event = 'visita') as visitas,
      count(*) filter (where event = 'oferta') as oferta,
      count(distinct session) filter (where event = 'click') as clics
    from public.lp_events where at >= desde and at < hasta group by landing
  ),
  s as (
    select landing, count(*) as ventas, coalesce(sum(amount), 0) as ingresos
    from public.lp_sales where at >= desde and at < hasta group by landing
  )
  select l.landing, coalesce(e.visitas, 0), coalesce(e.oferta, 0), coalesce(e.clics, 0),
         coalesce(s.ventas, 0), coalesce(s.ingresos, 0)
  from l left join e using (landing) left join s using (landing)
  order by l.landing;
$$;
grant execute on function public.lp_resumen(timestamptz, timestamptz) to authenticated;

alter publication supabase_realtime add table public.lp_sales;
