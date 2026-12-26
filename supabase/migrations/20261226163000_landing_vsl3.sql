-- La landing /lp/vsl3 (3 versiones de titular: ?t=1, ?t=2, ?t=3) entra a la medición del low ticket.
-- Solo suma 'vsl3' a las landings aceptadas: no toca ni borra datos. Sus titulares se guardan como t1..t3
-- en la columna titular, igual que las otras; se separan de /lp/vsl y /lp/vsl2 por la columna landing.
alter table public.lp_events drop constraint if exists lp_events_landing_check;
alter table public.lp_events add constraint lp_events_landing_check
  check (landing in ('digital', 'producto', 'vsl', 'vsl2', 'vsl3'));

-- El resumen muestra siempre las publicadas (vsl, vsl2, vsl3) y, además, cualquier landing anterior
-- que tenga visitas o ventas en el rango.
create or replace function public.lp_resumen(desde timestamptz, hasta timestamptz)
returns table (landing text, visitas bigint, oferta bigint, clics bigint, ventas bigint, ingresos numeric)
language sql stable security invoker
set search_path = public
as $$
  with e as (
    select landing,
      count(*) filter (where event = 'visita') as visitas,
      count(*) filter (where event = 'oferta') as oferta,
      count(distinct session) filter (where event = 'click') as clics
    from public.lp_events where at >= desde and at < hasta group by landing
  ),
  s as (
    select landing, count(*) as ventas, coalesce(sum(amount), 0) as ingresos
    from public.lp_sales where at >= desde and at < hasta and landing is not null group by landing
  ),
  l(landing) as (
    values ('vsl'), ('vsl2'), ('vsl3')
    union select landing from e
    union select landing from s
  )
  select l.landing, coalesce(e.visitas, 0), coalesce(e.oferta, 0), coalesce(e.clics, 0),
         coalesce(s.ventas, 0), coalesce(s.ingresos, 0)
  from l left join e using (landing) left join s using (landing)
  order by l.landing;
$$;
