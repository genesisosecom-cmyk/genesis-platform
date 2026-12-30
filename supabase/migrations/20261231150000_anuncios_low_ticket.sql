-- Métricas de los anuncios y del funnel del low ticket (admin → Low ticket → Anuncios).
-- La función `anuncios-low-ticket` lee Meta (solo lectura) y vTurb cada 20 minutos y deja acá una fila por anuncio y día.
-- Las visitas y los pagos iniciados salen de lp_events y las ventas de Whop: se cruzan por el id del anuncio (utm_term).
-- Solo suma tablas y funciones: no cambia nada de lo que ya existe.

-- ---------- Tablas ----------
create table public.lt_cuentas (
  account_id text primary key,
  nombre text not null,
  moneda text not null default 'USD' check (moneda in ('USD', 'ARS')),
  -- Pesos por dólar con el que se pasó la última lectura. En dólares, 1.
  cotizacion numeric not null default 1,
  activa boolean not null default true,
  sort int not null default 0,
  ok_at timestamptz,
  error text
);
insert into public.lt_cuentas (account_id, nombre, moneda, sort) values
  ('743212988264436', 'CP - 18', 'USD', 0),
  ('2459744311463946', 'CP - Genesis', 'USD', 1),
  ('1497308141619369', 'Arquitect', 'ARS', 2);

create table public.lt_anuncios (
  ad_id text primary key,
  account_id text not null references public.lt_cuentas (account_id),
  nombre text not null,
  estado text not null,
  adset_id text not null,
  adset text not null,
  adset_estado text not null,
  adset_presupuesto numeric,
  adset_inicio timestamptz,
  campaign_id text not null,
  campana text not null,
  campana_estado text not null,
  miniatura text,
  creado timestamptz,
  visto_at timestamptz not null default now()
);

-- Todo en dólares: lo de una cuenta en pesos llega ya convertido.
create table public.lt_diario (
  ad_id text not null references public.lt_anuncios (ad_id) on delete cascade,
  dia date not null,
  gasto numeric not null default 0,
  impresiones int not null default 0,
  clicks int not null default 0,
  visitas int not null default 0,
  pagos_iniciados int not null default 0,
  compras int not null default 0,
  valor numeric not null default 0,
  v3s int,
  thruplays int,
  p25 int, p50 int, p75 int, p100 int,
  primary key (ad_id, dia)
);
create index lt_diario_dia on public.lt_diario (dia);

-- Alcance y frecuencia no se suman entre días ni entre anuncios: Meta los da por ventana.
create table public.lt_alcance (
  nivel text not null check (nivel in ('campana', 'conjunto', 'anuncio')),
  ref text not null,
  ventana text not null check (ventana in ('hoy', 'ayer', '7', '30')),
  alcance int not null,
  frecuencia numeric not null,
  hasta date not null,
  primary key (nivel, ref, ventana)
);

-- El video de la landing, en vTurb.
create table public.lt_video (
  player_id text not null,
  dia date not null,
  duracion_seg int,
  vistas int not null default 0,
  plays int not null default 0,
  terminaron int not null default 0,
  clicks int not null default 0,
  promedio_seg numeric,
  curva jsonb,
  primary key (player_id, dia)
);

create table public.lt_corridas (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  fuente text not null check (fuente in ('meta', 'video')),
  ok boolean not null,
  detalle text
);
create index lt_corridas_at on public.lt_corridas (fuente, at desc);

do $$
declare t text;
begin
  foreach t in array array['lt_cuentas', 'lt_anuncios', 'lt_diario', 'lt_alcance', 'lt_video', 'lt_corridas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select private.is_superadmin()))', t || ': solo admin lee', t);
  end loop;
end $$;

-- ---------- Clave del cron ----------
create table private.lt_cron_key (
  id boolean primary key default true check (id),
  key text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into private.lt_cron_key (id) values (true);
revoke all on private.lt_cron_key from public, anon, authenticated;

create or replace function public.lt_sync_auth(p_key text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(p_key, '') <> '' and p_key = (select key from private.lt_cron_key);
$$;

-- ---------- Guardar lo que trajo la función ----------
-- Una cuenta por vez y en una sola transacción: si algo falla, quedan los números anteriores.
-- p: { cuenta, desde, anuncios: [...], dias: [...], alcance: [...] }
create or replace function public.lt_guardar(p jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_cuenta text := p ->> 'cuenta';
begin
  insert into public.lt_anuncios as a (ad_id, account_id, nombre, estado, adset_id, adset, adset_estado, adset_presupuesto, adset_inicio,
      campaign_id, campana, campana_estado, miniatura, creado)
  select x.ad_id, v_cuenta, x.nombre, x.estado, x.adset_id, x.adset, x.adset_estado, x.adset_presupuesto, x.adset_inicio,
      x.campaign_id, x.campana, x.campana_estado, x.miniatura, x.creado
  from jsonb_to_recordset(p -> 'anuncios') as x (ad_id text, nombre text, estado text, adset_id text, adset text, adset_estado text,
      adset_presupuesto numeric, adset_inicio timestamptz, campaign_id text, campana text, campana_estado text, miniatura text, creado timestamptz)
  on conflict (ad_id) do update set
    account_id = excluded.account_id, nombre = excluded.nombre, estado = excluded.estado, adset_id = excluded.adset_id, adset = excluded.adset,
    adset_estado = excluded.adset_estado, adset_presupuesto = excluded.adset_presupuesto, adset_inicio = excluded.adset_inicio,
    campaign_id = excluded.campaign_id, campana = excluded.campana, campana_estado = excluded.campana_estado,
    miniatura = coalesce(excluded.miniatura, a.miniatura), creado = coalesce(excluded.creado, a.creado), visto_at = now();

  -- Meta corrige los últimos días (compras que llegan tarde, clicks descartados): se reemplazan enteros.
  delete from public.lt_diario d using public.lt_anuncios a
  where a.ad_id = d.ad_id and a.account_id = v_cuenta and d.dia >= (p ->> 'desde')::date;
  insert into public.lt_diario (ad_id, dia, gasto, impresiones, clicks, visitas, pagos_iniciados, compras, valor, v3s, thruplays, p25, p50, p75, p100)
  select x.ad_id, x.dia, x.gasto, x.impresiones, x.clicks, x.visitas, x.pagos_iniciados, x.compras, x.valor, x.v3s, x.thruplays, x.p25, x.p50, x.p75, x.p100
  from jsonb_to_recordset(p -> 'dias') as x (ad_id text, dia date, gasto numeric, impresiones int, clicks int, visitas int, pagos_iniciados int,
      compras int, valor numeric, v3s int, thruplays int, p25 int, p50 int, p75 int, p100 int);

  delete from public.lt_alcance r
  where exists (select 1 from public.lt_anuncios a where a.account_id = v_cuenta
    and r.ref = case r.nivel when 'anuncio' then a.ad_id when 'conjunto' then a.adset_id else a.campaign_id end);
  insert into public.lt_alcance (nivel, ref, ventana, alcance, frecuencia, hasta)
  select x.nivel, x.ref, x.ventana, x.alcance, x.frecuencia, x.hasta
  from jsonb_to_recordset(p -> 'alcance') as x (nivel text, ref text, ventana text, alcance int, frecuencia numeric, hasta date);

  update public.lt_cuentas set ok_at = now(), error = null, cotizacion = coalesce((p ->> 'cotizacion')::numeric, cotizacion) where account_id = v_cuenta;
end;
$$;

create or replace function public.lt_guardar_video(p jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into public.lt_video as v (player_id, dia, duracion_seg, vistas, plays, terminaron, clicks, promedio_seg, curva)
  select x.player_id, x.dia, x.duracion_seg, x.vistas, x.plays, x.terminaron, x.clicks, x.promedio_seg, x.curva
  from jsonb_to_recordset(p) as x (player_id text, dia date, duracion_seg int, vistas int, plays int, terminaron int, clicks int, promedio_seg numeric, curva jsonb)
  on conflict (player_id, dia) do update set
    duracion_seg = excluded.duracion_seg, vistas = excluded.vistas, plays = excluded.plays, terminaron = excluded.terminaron,
    clicks = excluded.clicks, promedio_seg = excluded.promedio_seg, curva = excluded.curva;
$$;

-- Cómo salió cada corrida. Se guardan dos semanas.
create or replace function public.lt_anotar(p_fuente text, p_ok boolean, p_detalle text, p_cuenta text default null) returns void
language plpgsql security definer set search_path to '' as $$
begin
  insert into public.lt_corridas (fuente, ok, detalle) values (p_fuente, p_ok, left(p_detalle, 1000));
  if p_cuenta is not null and not p_ok then update public.lt_cuentas set error = left(p_detalle, 500) where account_id = p_cuenta; end if;
  delete from public.lt_corridas where at < now() - interval '14 days';
end;
$$;

-- ---------- De qué anuncio vino cada visita y cada venta ----------
-- Un id de anuncio de Meta, o null. Los parámetros sin reemplazar ("ad.id") no son un anuncio.
create or replace function private.lt_ad(utm jsonb) returns text
language sql immutable set search_path to '' as $$
  select case when utm ->> 'utm_term' ~ '^\d{10,}$' then utm ->> 'utm_term' end;
$$;

-- De dónde viene, cuando no se sabe el anuncio.
create or replace function private.lt_origen(utm jsonb) returns text
language sql immutable set search_path to '' as $$
  select case
    when lower(coalesce(utm ->> 'utm_source', '')) in ('meta', 'facebook', 'fb', 'ig') then 'meta'
    when coalesce(utm ->> 'utm_source', '') <> '' then 'otro'
    when utm ? 'fbclid' then 'redes'
    else 'directo' end;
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
  ), ultimo as (
    -- El último anuncio que abrió ese navegador: vale para lo que hizo después sin los parámetros en la dirección.
    select distinct on (e.session) e.session, private.lt_ad(e.utm) as ad_id
    from public.lp_events e where private.lt_ad(e.utm) is not null order by e.session, e.at desc
  )
  select e.at, e.event, e.session,
    case when e.utm ->> 'utm_source' = 'prueba-interna' then 'prueba'
         when e.utm ->> 'utm_campaign' ~ '7C' and e.utm ->> 'utm_campaign' !~ ' ' then 'revision'
         when q.session is not null then 'equipo'
         else 'real' end,
    coalesce(private.lt_ad(e.utm), u.ad_id), private.lt_origen(coalesce(e.utm, '{}')), nullif(e.utm ->> 'utm_source', '')
  from public.lp_events e
  left join ultimo u on u.session = e.session
  left join equipo q on q.session = e.session
  where e.event in ('visita', 'oferta', 'click');
$$;

-- Primera compra de cada persona, sin el equipo. Mismo criterio que negocio_resumen.
create or replace function private.lt_ventas() returns table (id text, at timestamptz, bruto numeric, devuelto numeric, comision numeric, monto numeric, neto numeric, sin_comision boolean, plan text, ad_id text, origen text, fuente text)
language sql stable security definer set search_path to '' as $$
  with p as (
    select x.*, coalesce(pr.role = 'superadmin', false) as equipo, row_number() over (partition by x.clave order by x.at) as nro
    from private.negocio_pagos() x left join public.profiles pr on x.clave = 'u_' || pr.id
    where x.origen = 'low_ticket' and not x.duplicado and x.currency = 'USD'
  ), ultimo as (
    select distinct on (e.session) e.session, private.lt_ad(e.utm) as ad_id
    from public.lp_events e where private.lt_ad(e.utm) is not null order by e.session, e.at desc
  )
  select p.id, p.at, p.amount, p.devuelto, coalesce(p.comision, 0), p.amount - p.devuelto, p.amount - p.devuelto - coalesce(p.comision, 0), p.comision is null, p.plan,
    coalesce(private.lt_ad(p.utm), u.ad_id), private.lt_origen(coalesce(p.utm, '{}')), nullif(p.utm ->> 'utm_source', '')
  from p left join ultimo u on u.session = p.sesion
  where not p.equipo and p.nro = 1;
$$;

-- Lo que dejó cada persona hasta hoy, con renovaciones. Sin nombres ni mails: solo la suma.
create or replace function private.lt_clientes() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('personas', count(distinct x.clave), 'pagos', count(*), 'neto', coalesce(sum(x.amount - x.devuelto - coalesce(x.comision, 0)), 0))
  from private.negocio_pagos() x left join public.profiles pr on x.clave = 'u_' || pr.id
  where x.origen = 'low_ticket' and not x.duplicado and x.currency = 'USD' and coalesce(pr.role, '') <> 'superadmin';
$$;

-- ---------- Lo que lee la pantalla ----------
-- desde y hasta: días de Argentina, los dos incluidos. ventana: la de lt_alcance que corresponde a ese período.
create or replace function public.lt_metricas(desde date, hasta date, ventana text default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  tz constant text := 'America/Argentina/Buenos_Aires';
  t0 timestamptz := desde::timestamp at time zone tz;
  t1 timestamptz := (hasta + 1)::timestamp at time zone tz;
  primero date := (select min(d.dia) from public.lt_diario d);
  r jsonb;
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'Solo el equipo puede ver estos datos' using errcode = '42501'; end if;
  if hasta < desde or hasta - desde > 800 then raise exception 'Período inválido'; end if;

  with ev as materialized (select e.*, (e.at at time zone tz)::date as dia from private.lt_eventos() e),
  ve as materialized (select v.*, (v.at at time zone tz)::date as dia from private.lt_ventas() v),
  -- Un anuncio que no está en las cuentas que se leen cuenta como "de Meta, sin saber cuál".
  e1 as materialized (select e.dia, e.event, e.session, e.clase, a.ad_id, case when a.ad_id is not null then 'anuncio' when e.ad_id is not null then 'meta' else e.origen end as origen, e.fuente
    from ev e left join public.lt_anuncios a on a.ad_id = e.ad_id),
  v1 as materialized (select v.*, a.ad_id as ad, case when a.ad_id is not null then 'anuncio' when v.ad_id is not null then 'meta' else v.origen end as de
    from ve v left join public.lt_anuncios a on a.ad_id = v.ad_id),
  en as (select * from e1 where clase = 'real' and e1.dia between desde and hasta),
  -- El período, el anterior del mismo largo y cada día (como mínimo los últimos 7, para la línea de tendencia), con la misma cuenta.
  rangos as (
    select 'actual' as k, desde as d0, hasta as d1
    union all select 'previo', desde - (hasta - desde + 1), desde - 1
    union all select 'dia', s::date, s::date from generate_series(greatest(least(desde, hasta - 6), primero)::timestamp, hasta::timestamp, interval '1 day') s
  ), totales as materialized (
    select g.k, g.d0, to_jsonb(m) || to_jsonb(w) || to_jsonb(x) as t
    from rangos g
    cross join lateral (select coalesce(sum(d.gasto), 0) as gasto, coalesce(sum(d.impresiones), 0) as impresiones, coalesce(sum(d.clicks), 0) as clicks, coalesce(sum(d.visitas), 0) as visitas,
        coalesce(sum(d.pagos_iniciados), 0) as pagos_iniciados, coalesce(sum(d.compras), 0) as compras, coalesce(sum(d.valor), 0) as valor,
        sum(d.v3s) as v3s, sum(d.thruplays) as thruplays, sum(d.p25) as p25, sum(d.p50) as p50, sum(d.p75) as p75, sum(d.p100) as p100
      from public.lt_diario d where d.dia between g.d0 and g.d1) m
    -- web_*: la gente que vino de un anuncio. todas_*: cualquier origen.
    cross join lateral (select count(distinct (e.ad_id, e.session)) filter (where e.event = 'visita' and e.ad_id is not null) as web_visitas,
        count(distinct (e.ad_id, e.session)) filter (where e.event = 'oferta' and e.ad_id is not null) as web_planes,
        count(distinct (e.ad_id, e.session)) filter (where e.event = 'click' and e.ad_id is not null) as web_pagos,
        count(distinct e.session) filter (where e.event = 'visita') as todas_visitas, count(distinct e.session) filter (where e.event = 'click') as todas_pagos
      from e1 e where e.clase = 'real' and e.dia between g.d0 and g.d1) w
    -- ads_*: ventas que vinieron de Meta. todas_*: todas las del low ticket.
    cross join lateral (select count(*) filter (where v.de in ('anuncio', 'meta')) as ads_ventas, coalesce(sum(v.monto) filter (where v.de in ('anuncio', 'meta')), 0) as ads_cobrado,
        coalesce(sum(v.neto) filter (where v.de in ('anuncio', 'meta')), 0) as ads_neto, count(*) as todas_ventas, coalesce(sum(v.bruto), 0) as todas_bruto,
        coalesce(sum(v.monto), 0) as todas_cobrado, coalesce(sum(v.neto), 0) as todas_neto, coalesce(sum(v.comision), 0) as todas_comision, coalesce(sum(v.devuelto), 0) as todas_devuelto
      from v1 v where v.dia between g.d0 and g.d1) x
  )
  select jsonb_build_object(
    'desde', desde, 'hasta', hasta, 'primer_dia', primero,
    'actual', (select t from totales where k = 'actual'),
    'previo', (select t from totales where k = 'previo'),
    'dias', (select coalesce(jsonb_agg(t || jsonb_build_object('dia', d0) order by d0), '[]') from totales where k = 'dia'),
    -- Las ventas del período, sin ningún dato de quién compró.
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select v.at, v.plan, v.bruto, v.devuelto, v.comision, v.neto, v.sin_comision, v.de as origen, case when v.de = 'otro' then v.fuente end as fuente, v.ad as ad_id
        from v1 v where v.dia between desde and hasta order by v.at desc limit 500) x),
    'clientes', private.lt_clientes(),
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.account_id, 'nombre', c.nombre, 'moneda', c.moneda, 'cotizacion', c.cotizacion, 'ok_at', c.ok_at, 'error', c.error) order by c.sort), '[]') from public.lt_cuentas c where c.activa),
    'anuncios', (select coalesce(jsonb_agg(to_jsonb(a) - 'visto_at' || jsonb_build_object(
        'meta', (select jsonb_build_object('gasto', coalesce(sum(d.gasto), 0), 'impresiones', coalesce(sum(d.impresiones), 0), 'clicks', coalesce(sum(d.clicks), 0),
            'visitas', coalesce(sum(d.visitas), 0), 'pagos_iniciados', coalesce(sum(d.pagos_iniciados), 0), 'compras', coalesce(sum(d.compras), 0), 'valor', coalesce(sum(d.valor), 0),
            'v3s', sum(d.v3s), 'thruplays', sum(d.thruplays), 'p25', sum(d.p25), 'p50', sum(d.p50), 'p75', sum(d.p75), 'p100', sum(d.p100))
          from public.lt_diario d where d.ad_id = a.ad_id and d.dia between desde and hasta),
        'web', (select jsonb_build_object('visitas', count(distinct e.session) filter (where e.event = 'visita'), 'planes', count(distinct e.session) filter (where e.event = 'oferta'),
            'pagos_iniciados', count(distinct e.session) filter (where e.event = 'click')) from en e where e.ad_id = a.ad_id),
        'ventas', (select jsonb_build_object('n', count(*), 'cobrado', coalesce(sum(v.monto), 0), 'neto', coalesce(sum(v.neto), 0)) from v1 v where v.ad = a.ad_id and v.dia between desde and hasta),
        -- Desde que arrancó: la lectura (aprendiendo, apagar, subir) no cambia con el período que se elija.
        'vida', (select jsonb_build_object('gasto', coalesce(sum(d.gasto), 0), 'primer_dia', min(d.dia) filter (where d.gasto > 0), 'compras_meta', coalesce(sum(d.compras), 0),
            'ventas', (select count(*) from v1 v where v.ad = a.ad_id)) from public.lt_diario d where d.ad_id = a.ad_id)
      ) order by a.ad_id), '[]') from public.lt_anuncios a),
    'alcance', (select coalesce(jsonb_object_agg(x.ref, jsonb_build_object('alcance', x.alcance, 'frecuencia', x.frecuencia)), '{}') from public.lt_alcance x where x.ventana = lt_metricas.ventana),
    -- Todo el tráfico y todas las ventas del período, por origen. Acá se ve cuánto queda sin anuncio.
    'origenes', (select coalesce(jsonb_agg(to_jsonb(o) order by o.visitas desc), '[]') from (
        select coalesce(e.origen, v.de) as origen, coalesce(e.fuente, v.fuente) as fuente, coalesce(e.visitas, 0) as visitas, coalesce(e.planes, 0) as planes,
          coalesce(e.pagos, 0) as pagos_iniciados, coalesce(v.n, 0) as ventas, coalesce(v.cobrado, 0) as cobrado, coalesce(v.neto, 0) as neto
        from (select x.origen, case when x.origen = 'otro' then x.fuente end as fuente, count(distinct x.session) filter (where x.event = 'visita') as visitas,
            count(distinct x.session) filter (where x.event = 'oferta') as planes, count(distinct x.session) filter (where x.event = 'click') as pagos from en x group by 1, 2) e
        full join (select x.de, case when x.de = 'otro' then x.fuente end as fuente, count(*) as n, sum(x.monto) as cobrado, sum(x.neto) as neto from v1 x where x.dia between desde and hasta group by 1, 2) v
          on v.de = e.origen and v.fuente is not distinct from e.fuente) o),
    'afuera', (select jsonb_build_object('revision', count(distinct session) filter (where clase = 'revision'), 'prueba', count(distinct session) filter (where clase = 'prueba'),
        'equipo', count(distinct session) filter (where clase = 'equipo')) from e1 where e1.dia between desde and hasta),
    -- Ventas que vinieron de Meta con el anuncio perdido en el link, desde siempre: para la lectura de cada conjunto.
    'sin_anuncio', (select jsonb_build_object('n', count(*), 'cobrado', coalesce(sum(v.monto), 0)) from v1 v where v.de = 'meta'),
    -- Lo que deja cada venta: lo cobrado menos la comisión de Whop, de los últimos 30 días (sin importar el período elegido).
    'equilibrio', (select jsonb_build_object('cpa', round(avg(v.neto), 2), 'ventas', count(*), 'sin_comision', count(*) filter (where v.sin_comision))
        from ve v where v.at >= now() - interval '30 days'),
    'rechazados', (select jsonb_build_object('n', count(*), 'recuperados', count(*) filter (where f.resuelto_at is not null)) from private.negocio_rechazos() f where f.at >= t0 and f.at < t1),
    'video', (select jsonb_build_object('duracion_seg', max(x.duracion_seg), 'vistas', sum(x.vistas), 'plays', sum(x.plays), 'terminaron', sum(x.terminaron), 'clicks', sum(x.clicks),
        'curvas', jsonb_agg(x.curva) filter (where x.curva is not null)) from public.lt_video x where x.dia between desde and hasta having sum(x.vistas) > 0),
    'corridas', (select coalesce(jsonb_object_agg(c.fuente, jsonb_build_object('at', c.at, 'ok', c.ok, 'detalle', c.detalle)), '{}')
        from (select distinct on (x.fuente) x.* from public.lt_corridas x order by x.fuente, x.at desc) c)
  ) into r;
  return r;
end;
$$;

revoke all on function public.lt_sync_auth(text), public.lt_guardar(jsonb), public.lt_guardar_video(jsonb), public.lt_anotar(text, boolean, text, text),
  private.lt_ad(jsonb), private.lt_origen(jsonb), private.lt_eventos(), private.lt_ventas(), private.lt_clientes() from public, anon, authenticated;
grant execute on function public.lt_sync_auth(text), public.lt_guardar(jsonb), public.lt_guardar_video(jsonb), public.lt_anotar(text, boolean, text, text) to service_role;
revoke all on function public.lt_metricas(date, date, text) from public, anon;
grant execute on function public.lt_metricas(date, date, text) to authenticated;

-- ---------- Cada 20 minutos ----------
select cron.schedule('anuncios-low-ticket', '6,26,46 * * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/anuncios-low-ticket',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.lt_cron_key)),
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 60000
  );
$cron$);
