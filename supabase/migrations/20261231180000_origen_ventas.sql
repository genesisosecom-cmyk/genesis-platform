-- De qué anuncio vino cada venta del low ticket, con una sola regla para todo el admin (Inicio, Landings, Compradores y Anuncios):
--   1. El anuncio es el id que trae el link (utm_term), buscado en lt_anuncios: nombre, campaña y cuenta salen de Meta, no del link.
--   2. Si la persona volvió sin los datos del anuncio, vale el último anuncio que abrió ese mismo navegador ANTES de la compra.
--      Un link con otra fuente propia (utm_source=mail, por ejemplo) manda sobre el anuncio anterior.
--   3. Si no hay ninguno, la venta queda sin identificar. Nunca se le asigna un anuncio por suposición.
-- No cambia ninguna venta guardada: solo cómo se leen.

-- Un dato del link que Meta no completó: "{{ad.name}}" se guarda como "ad.name".
create or replace function private.lt_dato(v text) returns text
language sql immutable set search_path to '' as $$
  select case when v !~* '(campaign|adset|ad)\.(name|id)|site_source_name|placement' then nullif(trim(v), '') end;
$$;

-- El último anuncio que abrió ese navegador hasta ese momento.
create or replace function private.lt_ultimo_anuncio(p_sesion text, p_hasta timestamptz) returns text
language sql stable security definer set search_path to '' as $$
  select private.lt_ad(e.utm) from public.lp_events e
  where e.session = p_sesion and e.at <= p_hasta and private.lt_ad(e.utm) is not null order by e.at desc, e.id desc limit 1;
$$;

-- Todos los pagos del low ticket con su origen. nro = 1: la primera compra de esa persona.
--   de: anuncio (identificado) · meta (link de un anuncio que no dice cuál, o de una cuenta que no se lee) · redes (Facebook o
--   Instagram sin datos del anuncio) · otro (otro link con utm) · directo (sin ningún dato)
create or replace function private.low_origen() returns table (id text, clave text, at timestamptz, nro bigint, equipo boolean, plan text, landing text, titular text,
  moneda text, bruto numeric, devuelto numeric, comision numeric, monto numeric, de text, ad_link text, ad_id text, anuncio text, campana text, cuenta text, fuente text)
language sql stable security definer set search_path to '' as $$
  with p as (
    select x.*, coalesce(pr.role = 'superadmin', false) as equipo, row_number() over (partition by x.clave order by x.at) as nro,
      coalesce(private.lt_ad(x.utm), case when private.lt_origen(coalesce(x.utm, '{}')) <> 'otro' then private.lt_ultimo_anuncio(x.sesion, x.at) end) as link
    from private.negocio_pagos() x left join public.profiles pr on x.clave = 'u_' || pr.id
    where x.origen = 'low_ticket' and not x.duplicado
  )
  select p.id, p.clave, p.at, p.nro, p.equipo, p.plan, p.landing, p.titular, p.currency, p.amount, p.devuelto, p.comision, p.amount - p.devuelto,
    case when a.ad_id is not null then 'anuncio' when p.link is not null then 'meta' else private.lt_origen(coalesce(p.utm, '{}')) end,
    p.link, a.ad_id,
    coalesce(a.nombre, private.lt_dato(p.utm ->> 'utm_content')), coalesce(a.campana, private.lt_dato(p.utm ->> 'utm_campaign')), c.nombre,
    case when a.ad_id is not null then 'meta' else nullif(p.utm ->> 'utm_source', '') end
  from p left join public.lt_anuncios a on a.ad_id = p.link left join public.lt_cuentas c on c.account_id = a.account_id;
$$;

-- La pantalla Anuncios usa la misma regla. Antes tomaba el último anuncio del navegador aunque lo hubiera abierto después de comprar.
create or replace function private.lt_ventas() returns table (id text, at timestamptz, bruto numeric, devuelto numeric, comision numeric, monto numeric, neto numeric, sin_comision boolean, plan text, ad_id text, origen text, fuente text)
language sql stable security definer set search_path to '' as $$
  select o.id, o.at, o.bruto, o.devuelto, coalesce(o.comision, 0), o.monto, o.monto - coalesce(o.comision, 0), o.comision is null, o.plan, o.ad_link, o.de, o.fuente
  from private.low_origen() o where o.nro = 1 and not o.equipo and o.moneda = 'USD';
$$;

-- Los eventos de la landing, ya clasificados. Quedan afuera de las métricas (y se cuentan aparte):
--   prueba    utm_source=prueba-interna
--   revision  los robots con los que Meta revisa un anuncio: abren el link con los parámetros codificados dos veces, y
--             "Low Ticket | ABO" queda como "LowTicket7CABO"
--   equipo    el navegador con el que compró alguien del equipo
create or replace function private.lt_eventos() returns table (at timestamptz, event text, session text, clase text, ad_id text, origen text, fuente text)
language sql stable security definer set search_path to '' as $$
  with equipo as (
    select distinct s.session from public.lp_sales s join public.profiles p on lower(p.email) = lower(trim(s.email))
    where p.role = 'superadmin' and s.session is not null
  ), e as (
    -- Cada visita lleva cuántos anuncios había abierto ese navegador hasta ahí: así se sabe cuál era el último en ese momento.
    select x.*, private.lt_ad(x.utm) as ad, count(private.lt_ad(x.utm)) over (partition by x.session order by x.at, x.id) as tramo
    from public.lp_events x where x.event in ('visita', 'oferta', 'click')
  )
  select e.at, e.event, e.session,
    case when e.utm ->> 'utm_source' = 'prueba-interna' then 'prueba'
         when e.utm ->> 'utm_campaign' ~ '7C' and e.utm ->> 'utm_campaign' !~ ' ' then 'revision'
         when q.session is not null then 'equipo'
         else 'real' end,
    case when e.ad is not null or private.lt_origen(coalesce(e.utm, '{}')) <> 'otro' then max(e.ad) over (partition by e.session, e.tramo) end, private.lt_origen(coalesce(e.utm, '{}')), nullif(e.utm ->> 'utm_source', '')
  from e left join equipo q on q.session = e.session;
$$;

/** Plata, visitas y origen de las ventas entre dos fechas, y lo mismo del período anterior de igual largo. */
create or replace function public.negocio_resumen(desde timestamptz, hasta timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  previo timestamptz := desde - (hasta - desde);
  r jsonb;
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'Solo el equipo puede ver estos datos' using errcode = '42501'; end if;
  if hasta <= desde or hasta - desde > interval '800 days' then raise exception 'Período inválido'; end if;
  with pg as materialized (
    select p.*, coalesce(pr.role = 'superadmin', false) as equipo,
      row_number() over (partition by p.clave, p.origen order by p.at) as nro
    from private.negocio_pagos() p left join public.profiles pr on p.clave = 'u_' || pr.id
    where not p.duplicado
  ), v as (select * from pg where not equipo),
  dias as (
    select d::date as dia from generate_series((desde at time zone 'America/Argentina/Buenos_Aires')::date, ((hasta - interval '1 second') at time zone 'America/Argentina/Buenos_Aires')::date, interval '1 day') d
  )
  select jsonb_build_object(
    'ingresos', coalesce((select jsonb_agg(x) from (
        select currency as moneda, origen,
          coalesce(sum(amount) filter (where at >= desde and at < hasta), 0) as cobrado,
          coalesce(sum(devuelto) filter (where devuelto_at >= desde and devuelto_at < hasta), 0) as devuelto,
          count(*) filter (where at >= desde and at < hasta) as pagos,
          count(*) filter (where at >= desde and at < hasta and nro = 1) as primeros,
          count(*) filter (where devuelto > 0 and devuelto_at >= desde and devuelto_at < hasta) as devoluciones,
          count(*) filter (where disputa is not null and coalesce(disputa_at, at) >= desde and coalesce(disputa_at, at) < hasta) as contracargos,
          sum(comision) filter (where at >= desde and at < hasta) as comision,
          coalesce(sum(amount) filter (where at >= previo and at < desde), 0) - coalesce(sum(devuelto) filter (where devuelto_at >= previo and devuelto_at < desde), 0) as neto_previo,
          count(*) filter (where at >= previo and at < desde) as pagos_previo
        from v group by currency, origen order by origen, currency) x), '[]'::jsonb),
    'equipo', (select jsonb_build_object('pagos', count(*), 'usd', coalesce(sum(amount) filter (where currency = 'USD'), 0)) from pg where equipo and at >= desde and at < hasta),
    'duplicados', (select count(*) from private.negocio_pagos() d where d.duplicado and d.at >= desde and d.at < hasta),
    'visitas', (select jsonb_build_object(
        'visitas', count(distinct session) filter (where event = 'visita' and at >= desde),
        'oferta', count(distinct session) filter (where event = 'oferta' and at >= desde),
        'clics', count(distinct session) filter (where event = 'click' and at >= desde),
        'visitas_previo', count(distinct session) filter (where event = 'visita' and at < desde))
      from public.lp_events where at >= previo and at < hasta),
    'rechazos', (select count(*) from private.negocio_rechazos() f where f.at >= desde and f.at < hasta),
    'dias', (select jsonb_agg(jsonb_build_object('dia', d.dia,
        'visitas', (select count(distinct e.session) from public.lp_events e where e.event = 'visita' and e.at >= desde and e.at < hasta and (e.at at time zone 'America/Argentina/Buenos_Aires')::date = d.dia),
        'ventas', (select count(*) from v where origen = 'low_ticket' and at >= desde and at < hasta and (at at time zone 'America/Argentina/Buenos_Aires')::date = d.dia),
        'low', (select coalesce(sum(amount), 0) from v where origen = 'low_ticket' and currency = 'USD' and at >= desde and at < hasta and (at at time zone 'America/Argentina/Buenos_Aires')::date = d.dia),
        'mentoria', (select coalesce(sum(amount), 0) from v where origen <> 'low_ticket' and currency = 'USD' and at >= desde and at < hasta and (at at time zone 'America/Argentina/Buenos_Aires')::date = d.dia)
      ) order by d.dia) from dias d),
    -- De qué anuncio vino cada venta, y al lado lo que Meta se atribuye en los mismos días.
    'origenes', coalesce((select jsonb_agg(x order by x.ventas desc, x.anuncio, x.titular) from (
        select o.landing, o.titular, o.fuente, o.campana, o.anuncio, o.cuenta, o.ad_id, o.de, count(*) as ventas, sum(o.monto) as neto, o.moneda
        from private.low_origen() o where o.nro = 1 and not o.equipo and o.at >= desde and o.at < hasta
        group by o.landing, o.titular, o.fuente, o.campana, o.anuncio, o.cuenta, o.ad_id, o.de, o.moneda order by count(*) desc limit 200) x), '[]'::jsonb),
    'origenes_meta', coalesce((select jsonb_agg(x order by x.compras desc) from (
        select d.ad_id, a.nombre as anuncio, a.campana, c.nombre as cuenta, sum(d.compras) as compras, sum(d.valor) as valor
        from public.lt_diario d join public.lt_anuncios a on a.ad_id = d.ad_id join public.lt_cuentas c on c.account_id = a.account_id
        where d.dia >= (desde at time zone 'America/Argentina/Buenos_Aires')::date and d.dia <= ((hasta - interval '1 second') at time zone 'America/Argentina/Buenos_Aires')::date
        group by 1, 2, 3, 4 having sum(d.compras) > 0) x), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;

-- El origen de cada pago, para la lista de ventas de Landings y las fichas de Compradores.
create or replace function public.low_origenes() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'Solo el equipo puede ver estos datos' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'clave', o.clave, 'nro', o.nro, 'de', o.de, 'anuncio', o.anuncio, 'campana', o.campana, 'cuenta', o.cuenta, 'fuente', o.fuente) order by o.at desc)
    from private.low_origen() o), '[]'::jsonb);
end;
$$;

revoke all on function private.lt_dato(text), private.lt_ultimo_anuncio(text, timestamptz), private.low_origen() from public, anon, authenticated;
revoke all on function public.low_origenes() from public, anon;
grant execute on function public.low_origenes() to authenticated;
