-- Titulares de las landings del low ticket: 3 titulares que se reparten en las 3 landings (9 variantes).
-- Cada visitante recibe un titular al azar (o el que fija ?t=1..3 en el link) y lo mantiene en las tres
-- landings. El titular viaja en cada evento y en la metadata del checkout, y el webhook lo guarda en la venta.

alter table public.lp_events add column titular text check (titular in ('t1', 't2', 't3'));
alter table public.lp_sales add column titular text check (titular in ('t1', 't2', 't3'));
create index lp_events_titular on public.lp_events (titular, landing, event, at desc);

-- Resumen por landing y titular entre dos fechas. Los eventos de antes de los titulares quedan con titular nulo.
create or replace function public.lp_matriz(desde timestamptz, hasta timestamptz)
returns table (landing text, titular text, visitas bigint, oferta bigint, clics bigint, ventas bigint, ingresos numeric)
language sql stable security invoker
set search_path = public
as $$
  with e as (
    select landing, titular,
      count(*) filter (where event = 'visita') as visitas,
      count(*) filter (where event = 'oferta') as oferta,
      count(distinct session) filter (where event = 'click') as clics
    from public.lp_events where at >= desde and at < hasta group by landing, titular
  ),
  s as (
    select landing, titular, count(*) as ventas, coalesce(sum(amount), 0) as ingresos
    from public.lp_sales where at >= desde and at < hasta and landing is not null group by landing, titular
  )
  select coalesce(e.landing, s.landing), coalesce(e.titular, s.titular),
         coalesce(e.visitas, 0), coalesce(e.oferta, 0), coalesce(e.clics, 0),
         coalesce(s.ventas, 0), coalesce(s.ingresos, 0)
  from e full join s on e.landing = s.landing and e.titular is not distinct from s.titular
  order by 1, 2;
$$;
grant execute on function public.lp_matriz(timestamptz, timestamptz) to authenticated;
