-- Datos del negocio para el admin: cada persona con sus pagos, LTV, conexiones y uso, y el resumen por período.
--
-- Junta la mentoría (clients + payments) y el low ticket (lp_sales + whop_access) en una sola persona:
-- por cuenta del campus y, si no tiene, por email. Un pago que ya está cargado como cuota no se cuenta otra vez.
-- Las tres funciones públicas exigen ser del equipo (private.is_superadmin) y devuelven estados y fechas:
-- nunca claves, tokens ni el contenido de los chats. Las de private no las puede llamar nadie desde la API.
-- Los datos que todavía no existen (reembolsos, rechazos, renovación) se leen si la columna o la tabla está,
-- y en `fuentes` se avisa cuáles se pueden medir.

-- ---------- Quién es quién ----------
create or replace function private.negocio_claves()
returns table (tipo text, ref text, clave text)
language sql stable security definer set search_path = ''
as $$
  with perf as (
    select p.id, lower(trim(p.email)) as email, 'u_' || p.id as clave from public.profiles p
  ), cli as (
    select c.id, nullif(lower(trim(c.email)), '') as email,
      coalesce('u_' || c.profile_id, (select x.clave from perf x where x.email = nullif(lower(trim(c.email)), '') limit 1),
               'e_' || md5(nullif(lower(trim(c.email)), '')), 'c_' || c.id) as clave
    from public.clients c
  ), mails as (
    select distinct on (m.email) m.email, m.clave
    from (select email, clave, 1 as orden from perf union all select email, clave, 2 from cli where email is not null) m
    where m.email <> '' order by m.email, m.orden
  )
  select 'email', email, clave from mails
  union all select 'cliente', id::text, clave from cli
  union all (select distinct on (w.payment_id) 'pago', w.payment_id, 'u_' || w.profile_id from public.whop_access w
             where w.payment_id is not null and w.profile_id is not null order by w.payment_id, w.created_at desc)
  union all (select distinct on (w.membership_id) 'membresia', w.membership_id, 'u_' || w.profile_id from public.whop_access w
             where w.membership_id is not null and w.profile_id is not null order by w.membership_id, w.created_at desc);
$$;

-- ---------- Pagos rechazados (tabla del webhook de Whop, si ya existe) ----------
create or replace function private.negocio_rechazos()
returns table (clave text, at timestamptz, email text, plan text, amount numeric, currency text, motivo text, resuelto_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if to_regclass('public.lp_payment_failures') is null then return; end if;
  return query execute $q$
    with k as materialized (select * from private.negocio_claves()),
    f as (select to_jsonb(x) - 'raw' as j from public.lp_payment_failures x)
    select coalesce(km.clave, ke.clave, 'e_' || md5(nullif(lower(trim(j->>'email')), '')), 'w_' || (j->>'whop_id')),
      (j->>'at')::timestamptz, j->>'email', j->>'plan', (j->>'amount')::numeric, upper(coalesce(j->>'currency', 'USD')),
      left(j->>'reason', 200), (j->>'recovered_at')::timestamptz
    from f
    left join k km on km.tipo = 'membresia' and km.ref = j->>'membership_id'
    left join k ke on ke.tipo = 'email' and ke.ref = lower(trim(j->>'email'))
  $q$;
end;
$$;

-- ---------- Todos los pagos cobrados, en un mismo formato ----------
create or replace function private.negocio_pagos()
returns table (id text, clave text, origen text, at timestamptz, amount numeric, currency text, devuelto numeric, devuelto_at timestamptz,
               disputa text, disputa_at timestamptz, comision numeric, medio text, concepto text, plan text, motivo_cobro text,
               landing text, titular text, utm jsonb, sesion text, email text, nombre text, duplicado boolean)
language sql stable security definer set search_path = ''
as $$
  with k as materialized (select * from private.negocio_claves()),
  men as (
    select 'm_' || p.id as id, kc.clave, p.paid_at, (p.paid_at::timestamp + interval '12 hours') at time zone 'America/Argentina/Buenos_Aires' as at,
      p.amount, upper(coalesce(p.currency, 'USD')) as currency, p.method,
      case when p.kind = 'upsell' then 'Upsell' when p.installment_number is not null then 'Cuota ' || p.installment_number else 'Pago' end
        || coalesce(' · ' || c.program, '') as concepto,
      c.email, c.full_name
    from public.payments p join public.clients c on c.id = p.client_id
    join k kc on kc.tipo = 'cliente' and kc.ref = c.id::text
    where p.paid_at is not null
  ), s as (
    select x.*, to_jsonb(x) - 'raw' as j, x.raw->'data' as d from public.lp_sales x
  ), low as (
    select 'w_' || s.id as id,
      coalesce(kp.clave, km.clave, ke.clave, 'e_' || md5(nullif(lower(trim(s.email)), '')), 'w_' || s.id) as clave,
      case when s.plan in ('base', 'pro') then 'low_ticket' else 'whop_otro' end as origen,
      s.at, coalesce(s.amount, 0) as amount, upper(coalesce(s.currency, 'USD')) as currency,
      case when lower(coalesce(s.j->>'dispute_status', '')) in ('lost', 'prevented') then coalesce(s.amount, 0)
           else least(coalesce(s.amount, 0), greatest(coalesce((s.j->>'refunded_amount')::numeric, 0), coalesce((s.d->'refunded_amount'->>'amount')::numeric, 0))) end as devuelto,
      coalesce((s.j->>'refunded_at')::timestamptz, (s.d->>'refunded_at')::timestamptz, (s.j->>'disputed_at')::timestamptz) as devuelto_at,
      nullif(s.j->>'dispute_status', '') as disputa,
      (s.j->>'disputed_at')::timestamptz as disputa_at,
      s.amount - (s.d->'amount_after_fees'->>'amount')::numeric as comision,
      s.d->>'payment_method_type' as medio,
      coalesce(s.d->'line_items'->0->>'product_title', 'Compra en Whop') as concepto,
      s.plan, s.d->>'billing_reason' as motivo_cobro, s.landing, s.titular, s.utm, s.session, s.email,
      coalesce(s.d->'user'->>'name', s.d->'user'->>'username') as nombre
    from s
    left join k kp on kp.tipo = 'pago' and kp.ref = s.whop_id
    left join k km on km.tipo = 'membresia' and km.ref = coalesce(s.d->>'membership_id', s.d->'membership'->>'id')
    left join k ke on ke.tipo = 'email' and ke.ref = lower(trim(s.email))
  )
  select id, clave, 'mentoria', at, amount, currency, 0::numeric, null::timestamptz, null, null::timestamptz, null::numeric, method, concepto,
    null, null, null, null, '{}'::jsonb, null, email, full_name, false
  from men
  union all
  select l.id, l.clave, l.origen, l.at, l.amount, l.currency, l.devuelto, case when l.devuelto > 0 then coalesce(l.devuelto_at, l.at) end,
    l.disputa, l.disputa_at, l.comision, l.medio, l.concepto, l.plan, l.motivo_cobro, l.landing, l.titular, l.utm, l.session, l.email, l.nombre,
    -- Un cobro de la mentoría que entró por Whop y además está cargado a mano como cuota.
    l.origen = 'whop_otro' and exists (select 1 from men m where m.clave = l.clave and m.currency = l.currency and abs(m.amount - l.amount) < 1
      and abs(m.paid_at - (l.at at time zone 'America/Argentina/Buenos_Aires')::date) <= 5)
  from low l;
$$;

-- ---------- Qué se puede medir hoy ----------
create or replace function private.negocio_fuentes()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with c as (select table_name || '.' || column_name as x from information_schema.columns where table_schema = 'public' and table_name in ('lp_sales', 'whop_access'))
  select jsonb_build_object(
    'reembolsos', exists (select 1 from c where x = 'lp_sales.refunded_at'),
    'contracargos', exists (select 1 from c where x = 'lp_sales.dispute_status'),
    'rechazos', to_regclass('public.lp_payment_failures') is not null,
    'renovacion', exists (select 1 from c where x = 'whop_access.renews_at'),
    'fecha_baja', exists (select 1 from c where x = 'whop_access.ended_at'),
    'primera_visita', (select min(at) from public.lp_events),
    'primera_venta', (select min(at) from public.lp_sales),
    'app_abierta', (select min(primera_vez) from public.app_instalaciones));
$$;

-- ---------- Una fila por persona ----------
create or replace function private.negocio_personas()
returns setof jsonb
language sql stable security definer set search_path = ''
as $$
  with k as materialized (select * from private.negocio_claves()),
  pg as materialized (select * from private.negocio_pagos()),
  fa as materialized (select * from private.negocio_rechazos()),
  acc as materialized (
    select coalesce('u_' || w.profile_id, ke.clave, 'e_' || md5(nullif(lower(trim(w.email)), '')), (select p.clave from pg p join public.lp_sales s on p.id = 'w_' || s.id where s.whop_id = w.payment_id limit 1)) as clave,
      w.*, to_jsonb(w) as j
    from public.whop_access w left join k ke on ke.tipo = 'email' and ke.ref = lower(trim(w.email))
    where w.plan in ('base', 'pro')
  ),
  -- Un solo acceso por persona: el que está vivo; si no, el último.
  low as (
    select distinct on (a.clave) a.clave, a.status, a.plan, a.paid_at, a.activated_at, a.created_at, a.landing, a.email,
      a.j->>'membership_status' as membresia, (a.j->>'renews_at')::timestamptz as renews_at,
      coalesce((a.j->>'cancel_at_period_end')::boolean, false) as cancela, (a.j->>'ended_at')::timestamptz as ended_at
    from acc a where a.clave is not null
    order by a.clave, case a.status when 'activado' then 0 when 'pagado' then 1 else 2 end, a.created_at desc
  ),
  cli as (
    select kc.clave, (array_agg(c.id order by c.created_at desc))[1] as id, (array_agg(c.full_name order by c.created_at desc))[1] as nombre,
      (array_agg(c.email order by c.created_at desc) filter (where c.email is not null))[1] as email,
      (array_agg(c.phone order by c.created_at desc) filter (where c.phone is not null))[1] as tel,
      string_agg(distinct c.program, ' + ') as programa,
      (array_agg(c.status order by case c.status when 'activo' then 0 when 'pausado' then 1 when 'finalizado' then 2 else 3 end))[1] as estado,
      min(coalesce(c.start_date::timestamp at time zone 'America/Argentina/Buenos_Aires', c.created_at)) as desde
    from public.clients c join k kc on kc.tipo = 'cliente' and kc.ref = c.id::text group by kc.clave
  ),
  cuo as (
    select kc.clave,
      count(*) filter (where p.due_date < (now() at time zone 'America/Argentina/Buenos_Aires')::date) as vencidas,
      min(p.due_date) filter (where p.due_date < (now() at time zone 'America/Argentina/Buenos_Aires')::date) as vencida_desde,
      min(p.due_date) filter (where p.due_date >= (now() at time zone 'America/Argentina/Buenos_Aires')::date) as proxima
    from public.payments p join k kc on kc.tipo = 'cliente' and kc.ref = p.client_id::text where p.paid_at is null group by kc.clave
  ),
  ltv as (
    select x.clave, jsonb_agg(jsonb_build_object('moneda', x.currency, 'cobrado', x.cobrado, 'devuelto', x.devuelto, 'ltv', x.cobrado - x.devuelto,
        'low_ticket', x.low, 'mentoria', x.men, 'pagos', x.n) order by x.cobrado desc) as monedas,
      min(x.primero) as primero, max(x.ultimo) as ultimo, sum(x.n) as pagos
    from (
      select clave, currency, sum(amount) as cobrado, sum(devuelto) as devuelto, count(*) as n, min(at) as primero, max(at) as ultimo,
        coalesce(sum(amount - devuelto) filter (where origen = 'low_ticket'), 0) as low,
        coalesce(sum(amount - devuelto) filter (where origen <> 'low_ticket'), 0) as men
      from pg where not duplicado group by clave, currency
    ) x group by x.clave
  ),
  -- La primera compra del low ticket dice de dónde vino; la última, hasta cuándo pagó.
  lt as (
    select clave, min(at) as primera, max(at) as ultima, count(*) as compras,
      (array_agg(landing order by at))[1] as landing, (array_agg(titular order by at))[1] as titular, (array_agg(utm order by at))[1] as utm,
      (array_agg(amount order by at desc))[1] as cuota, (array_agg(currency order by at desc))[1] as moneda,
      max(devuelto_at) as reembolso_at, sum(devuelto) as devuelto,
      max(coalesce(disputa_at, at)) filter (where disputa is not null and lower(disputa) not in ('won', 'lost', 'prevented', 'warning_closed')) as disputa_at
    from pg where origen = 'low_ticket' group by clave
  ),
  pn as (select distinct on (clave) clave, nombre, email from pg where nombre is not null or email is not null order by clave, at desc),
  re as (
    select f.clave, count(*) as n, max(f.at) as ultimo, (array_agg(f.email order by f.at desc))[1] as email,
      max(f.at) filter (where f.resuelto_at is null and not exists (select 1 from pg p where p.clave = f.clave and p.at > f.at)) as abierto
    from fa f group by f.clave
  ),
  todos as (
    select 'u_' || id as clave from public.profiles
    union select clave from cli union select clave from pg where clave is not null union select clave from low union select clave from re where clave is not null
  ),
  men_ia as (
    select user_id, min(created_at) as primero, max(created_at) as ultimo, count(*) filter (where role = 'user') as n from public.tb_messages group by user_id
  ),
  tst as (
    select t.user_id, min(t.created_at) as primero, max(t.updated_at) as ultimo, count(*) filter (where not t.archived) as n,
      (array_agg(t.current_step order by t.updated_at desc))[1] as paso, count(*) as total,
      (select count(*) from public.tb_steps s join public.tb_tests t2 on t2.id = s.test_id where t2.user_id = t.user_id and s.status = 'listo') as listos
    from public.tb_tests t group by t.user_id
  ),
  bus as (select user_id, count(*) as n, max(created_at) as ultimo from public.ad_searches group by user_id),
  dl as (
    select user_id, count(*) as pedidas, count(*) filter (where uses > 0) as bajadas, min(coalesce(last_used_at, created_at)) filter (where uses > 0) as primera,
      (array_agg(version order by created_at desc) filter (where uses > 0))[1] as version,
      string_agg(distinct os, ',') filter (where uses > 0) as os
    from public.app_downloads group by user_id
  ),
  app as (
    select user_id, min(primera_vez) as primera, max(ultima_vez) as ultima, (array_agg(version order by ultima_vez desc))[1] as version,
      (array_agg(os order by ultima_vez desc))[1] as os, (array_agg(canal order by ultima_vez desc))[1] as canal, (array_agg(conexiones order by ultima_vez desc))[1] as con
    from public.app_instalaciones group by user_id
  ),
  tbc as (select user_id, jsonb_object_agg(provider, status) as c from public.tb_connections group by user_id),
  les as materialized (select l.id, l.module_id from public.lessons l join public.modules m on m.id = l.module_id where l.published and m.published),
  av as (
    select p.id as user_id,
      (select count(*) from les l where not p.modules_restricted or exists (select 1 from public.member_module_access a where a.user_id = p.id and a.module_id = l.module_id)) as total,
      (select count(*) from les l join public.lesson_progress g on g.user_id = p.id and g.module_id = l.module_id and g.lesson_id = l.id and g.completed
        where not p.modules_restricted or exists (select 1 from public.member_module_access a where a.user_id = p.id and a.module_id = l.module_id)) as hechas,
      (select max(greatest(g.last_watched_at, g.completed_at)) from public.lesson_progress g where g.user_id = p.id) as ultima
    from public.profiles p
  ),
  led as (
    select distinct on (lower(l.email)) lower(l.email) as email, coalesce(n.name, ll.launch_id) as origen, ll.source as fuente
    from public.leads l join public.lead_launches ll on ll.lead_id = l.id left join public.launches n on n.id = ll.launch_id
    where l.email is not null order by lower(l.email), ll.created_at
  ),
  b as (
    select t.clave, p.id as profile_id, cli.id as client_id,
      coalesce(nullif(p.full_name, ''), cli.nombre, pn.nombre) as nombre,
      coalesce(p.email, cli.email, low.email, pn.email, re.email) as email, cli.tel,
      coalesce(p.role = 'superadmin', false) as equipo, p.active as cuenta_activa, p.created_at as cuenta_desde, p.must_change_password,
      low.status as low_estado, low.plan as low_plan, low.paid_at as low_pagado, low.activated_at as low_activado, low.membresia, low.renews_at, low.cancela, low.ended_at,
      cli.programa, cli.estado as men_estado, cli.desde as men_desde, coalesce(cuo.vencidas, 0) as vencidas, cuo.vencida_desde, cuo.proxima as cuota_proxima,
      ltv.monedas, ltv.primero, ltv.ultimo, coalesce(ltv.pagos, 0) as pagos,
      lt.primera as lt_primera, lt.ultima as lt_ultima, coalesce(lt.compras, 0) as compras, coalesce(lt.landing, low.landing) as landing, lt.titular, lt.utm, lt.cuota, lt.moneda as lt_moneda,
      lt.reembolso_at, lt.devuelto, lt.disputa_at, re.n as rechazos, re.ultimo as rechazo_at, re.abierto as rechazo_abierto,
      led.origen as lead_origen, led.fuente as lead_fuente,
      coalesce(tbc.c, '{}'::jsonb) as tbc, sh.status as shop_estado, mt.status as meta_estado, app.con as app_con,
      dl.pedidas, coalesce(dl.bajadas, 0) as bajadas, dl.primera as dl_primera, dl.version as dl_version, dl.os as dl_os,
      app.primera as app_primera, app.ultima as app_ultima, app.version as app_version, app.os as app_os, app.canal as app_canal,
      av.total as lec_total, av.hechas as lec_hechas,
      coalesce(tst.n, 0) as tests, tst.paso, coalesce(tst.listos, 0) as pasos_listos, coalesce(men_ia.n, 0) as mensajes, coalesce(bus.n, 0) as busquedas,
      least(tst.primero, men_ia.primero) as primer_uso,
      greatest(p.last_seen_at, av.ultima, men_ia.ultimo, tst.ultimo, bus.ultimo, app.ultima) as ultima_actividad,
      ob.completed_at as onb_completo, ob.started_at as onb_empezo
    from todos t
    left join public.profiles p on t.clave = 'u_' || p.id
    left join cli on cli.clave = t.clave left join low on low.clave = t.clave left join cuo on cuo.clave = t.clave
    left join ltv on ltv.clave = t.clave left join lt on lt.clave = t.clave left join pn on pn.clave = t.clave left join re on re.clave = t.clave
    left join led on led.email = lower(coalesce(p.email, cli.email, low.email, pn.email))
    left join tbc on tbc.user_id = p.id left join public.shopify_connections sh on sh.user_id = p.id left join public.tb_meta_tokens mt on mt.user_id = p.id
    left join dl on dl.user_id = p.id left join app on app.user_id = p.id left join av on av.user_id = p.id
    left join tst on tst.user_id = p.id left join men_ia on men_ia.user_id = p.id left join bus on bus.user_id = p.id
    left join public.onboarding_responses ob on ob.user_id = p.id
  )
  select jsonb_build_object(
    'clave', clave, 'profile_id', profile_id, 'client_id', client_id, 'nombre', nombre, 'email', email, 'tel', tel, 'equipo', equipo,
    'cuenta', case when profile_id is null then 'sin_cuenta' when not cuenta_activa then 'sin_acceso' when must_change_password then 'clave_temporal' else 'activa' end,
    'cuenta_desde', cuenta_desde,
    'low', case when low_estado is not null or compras > 0 then jsonb_build_object('estado', low_estado, 'plan', low_plan, 'primera', lt_primera, 'ultima', lt_ultima, 'pagado', low_pagado,
        'activado', low_activado, 'compras', compras, 'cuota', cuota, 'moneda', lt_moneda, 'membresia', membresia, 'cancela', cancela, 'baja_at', case when low_estado = 'baja' then ended_at end,
        'renueva', case when low_estado = 'baja' then null else coalesce(renews_at, lt_ultima + interval '28 days') end, 'renueva_estimada', renews_at is null,
        'devuelto', devuelto, 'reembolso_at', reembolso_at, 'disputa_at', disputa_at) end,
    'mentoria', case when client_id is not null then jsonb_build_object('estado', men_estado, 'programa', programa, 'desde', men_desde, 'vencidas', vencidas, 'vencida_desde', vencida_desde, 'proxima', cuota_proxima) end,
    'ltv', coalesce(monedas, '[]'::jsonb), 'pagos', pagos, 'primer_pago', primero, 'ultimo_pago', ultimo, 'rechazos', coalesce(rechazos, 0), 'rechazo_at', rechazo_at,
    'origen', jsonb_build_object('landing', landing, 'titular', titular, 'utm', coalesce(utm, '{}'::jsonb), 'lanzamiento', lead_origen, 'fuente', lead_fuente),
    'conexiones', jsonb_build_object(
        'claude', case when app_con->>'claude' = 'conectado' then 'conectado' when app_con ? 'claude' then 'pendiente' else tbc->>'claude' end,
        'shopify', case shop_estado when 'ok' then 'conectado' when 'error' then 'error' else tbc->>'shopify' end,
        'meta', case when meta_estado = 'ok' or app_con->>'meta' = 'conectado' then 'conectado' when meta_estado = 'error' or app_con->>'meta' = 'error' then 'error'
                     when tbc ? 'meta' then tbc->>'meta' when app_con ? 'meta' then 'pendiente' end,
        'fabrica', case when app_con->>'fabrica' = 'lista' then 'conectado' when tbc ? 'fabrica' then tbc->>'fabrica' when app_con ? 'fabrica' then 'pendiente' end,
        'marca', tbc->>'marca', 'fiscal', tbc->>'fiscal'),
    'app', jsonb_build_object('pedidas', coalesce(pedidas, 0), 'bajadas', bajadas, 'bajada_at', dl_primera, 'os', coalesce(app_os, dl_os), 'version', app_version, 'version_bajada', dl_version,
        'canal', app_canal, 'abierta_at', app_primera, 'ultima', app_ultima),
    'avance', jsonb_build_object('hechas', coalesce(lec_hechas, 0), 'total', coalesce(lec_total, 0)),
    'uso', jsonb_build_object('tests', tests, 'paso', paso, 'pasos_listos', pasos_listos, 'mensajes', mensajes, 'busquedas', busquedas, 'primero', primer_uso),
    'onboarding', case when onb_completo is not null then 'completo' when onb_empezo is not null then 'en_curso' end,
    'ultima_actividad', ultima_actividad,
    'alertas', case when equipo then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object('tipo', a.tipo, 'at', a.at) order by a.orden), '[]'::jsonb) from (values
        (1, 'contracargo', disputa_at, disputa_at is not null),
        (2, 'rechazado', rechazo_abierto, rechazo_abierto > now() - interval '30 days'),
        (3, 'sin_activar', low_pagado, low_estado = 'pagado' and low_pagado < now() - interval '1 hour'),
        (4, 'reembolso', reembolso_at, reembolso_at > now() - interval '30 days'),
        (5, 'baja', coalesce(ended_at, lt_ultima), low_estado = 'baja' and coalesce(ended_at, now()) > now() - interval '30 days'),
        (6, 'cuota_vencida', vencida_desde::timestamp at time zone 'America/Argentina/Buenos_Aires', vencidas > 0 and men_estado = 'activo'),
        (7, 'sin_descargar', low_activado, low_estado = 'activado' and low_activado < now() - interval '24 hours' and bajadas = 0 and app_primera is null and primer_uso is null),
        (8, 'sin_usar', coalesce(dl_primera, app_primera), low_estado = 'activado' and coalesce(dl_primera, app_primera) < now() - interval '48 hours' and primer_uso is null),
        (9, 'inactivo', ultima_actividad, low_estado = 'activado' and primer_uso is not null and ultima_actividad < now() - interval '10 days')
      ) a(orden, tipo, at, si) where a.si) end
  )
  from b;
$$;

-- ---------- Funciones del admin ----------
create or replace function public.negocio_personas()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'Solo el equipo puede ver estos datos' using errcode = '42501'; end if;
  return jsonb_build_object('fuentes', private.negocio_fuentes(), 'ahora', now(),
    'personas', coalesce((select jsonb_agg(p order by coalesce(p->>'ultimo_pago', p->>'cuenta_desde') desc nulls last) from private.negocio_personas() p), '[]'::jsonb));
end;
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
    'origenes', coalesce((select jsonb_agg(x order by x.ventas desc) from (
        select landing, titular, nullif(utm->>'utm_source', '') as fuente, nullif(utm->>'utm_campaign', '') as campana, nullif(utm->>'utm_content', '') as anuncio,
          count(*) as ventas, sum(amount - devuelto) as neto, currency as moneda
        from v where origen = 'low_ticket' and nro = 1 and at >= desde and at < hasta group by 1, 2, 3, 4, 5, currency order by count(*) desc limit 40) x), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;

/** Todo lo de una persona: pagos, cuotas, accesos, conexiones, descargas, tests y módulos. */
create or replace function public.negocio_persona(p_clave text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  base jsonb;
  uid uuid;
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'Solo el equipo puede ver estos datos' using errcode = '42501'; end if;
  select p into base from private.negocio_personas() p where p->>'clave' = p_clave limit 1;
  if base is null then return null; end if;
  uid := (base->>'profile_id')::uuid;
  return jsonb_build_object('persona', base, 'fuentes', private.negocio_fuentes(),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'origen', g.origen, 'at', g.at, 'monto', g.amount, 'moneda', g.currency, 'devuelto', g.devuelto, 'devuelto_at', g.devuelto_at,
        'disputa', g.disputa, 'comision', g.comision, 'medio', g.medio, 'concepto', g.concepto, 'plan', g.plan, 'motivo', g.motivo_cobro, 'landing', g.landing, 'titular', g.titular, 'utm', g.utm, 'duplicado', g.duplicado) order by g.at desc)
      from private.negocio_pagos() g where g.clave = p_clave), '[]'::jsonb),
    'rechazos', coalesce((select jsonb_agg(jsonb_build_object('at', f.at, 'monto', f.amount, 'moneda', f.currency, 'plan', f.plan, 'motivo', f.motivo, 'resuelto_at', f.resuelto_at) order by f.at desc)
      from private.negocio_rechazos() f where f.clave = p_clave), '[]'::jsonb),
    'cuotas', coalesce((select jsonb_agg(jsonb_build_object('n', p.installment_number, 'vence', p.due_date, 'monto', p.amount, 'moneda', p.currency, 'client_id', p.client_id) order by p.due_date)
      from public.payments p join private.negocio_claves() k on k.tipo = 'cliente' and k.ref = p.client_id::text where k.clave = p_clave and p.paid_at is null), '[]'::jsonb),
    'recorrido', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'evento', e.event, 'landing', e.landing, 'titular', e.titular, 'plan', e.plan) order by e.at)
      from public.lp_events e where e.session in (select g.sesion from private.negocio_pagos() g where g.clave = p_clave and g.sesion is not null)), '[]'::jsonb),
    'conexiones', jsonb_build_object(
      'verificadas', coalesce((select jsonb_object_agg(c.provider, jsonb_build_object('estado', c.status, 'verificada', c.verified_at, 'actualizada', c.updated_at)) from public.tb_connections c where c.user_id = uid), '{}'::jsonb),
      'shopify', (select jsonb_build_object('estado', s.status, 'tienda', s.shop_domain, 'nombre', s.shop_name, 'moneda', s.currency, 'desde', s.connected_at, 'actualizada', s.updated_at) from public.shopify_connections s where s.user_id = uid),
      'meta', (select jsonb_build_object('estado', m.status, 'cuenta', m.account_name, 'moneda', m.currency, 'desde', m.saved_at) from public.tb_meta_tokens m where m.user_id = uid),
      'app', coalesce((select jsonb_agg(jsonb_build_object('sistema', i.sistema, 'os', i.os, 'version', i.version, 'canal', i.canal, 'conexiones', i.conexiones, 'primera', i.primera_vez, 'ultima', i.ultima_vez) order by i.ultima_vez desc)
        from public.app_instalaciones i where i.user_id = uid), '[]'::jsonb)),
    'descargas', coalesce((select jsonb_agg(jsonb_build_object('at', x.created_at, 'os', x.os, 'version', x.version, 'canal', x.canal, 'usada', x.uses > 0) order by x.created_at desc)
      from (select * from public.app_downloads a where a.user_id = uid order by a.created_at desc limit 20) x), '[]'::jsonb),
    'tests', coalesce((select jsonb_agg(jsonb_build_object('nombre', t.name, 'producto', t.product, 'paso', t.current_step, 'archivado', t.archived, 'creado', t.created_at, 'actualizado', t.updated_at,
        'pasos', coalesce((select jsonb_agg(jsonb_build_object('paso', s.step, 'estado', s.status, 'at', s.updated_at) order by s.updated_at) from public.tb_steps s where s.test_id = t.id), '[]'::jsonb)) order by t.updated_at desc)
      from public.tb_tests t where t.user_id = uid), '[]'::jsonb),
    'modulos', coalesce((select jsonb_agg(jsonb_build_object('titulo', m.title, 'total', y.total, 'hechas', y.hechas) order by m.position)
      from public.modules m join public.profiles pr on pr.id = uid
      cross join lateral (select count(*) as total, count(g.lesson_id) as hechas from public.lessons l
        left join public.lesson_progress g on g.user_id = uid and g.module_id = l.module_id and g.lesson_id = l.id and g.completed where l.module_id = m.id and l.published) y
      where m.published and y.total > 0 and (not pr.modules_restricted or exists (select 1 from public.member_module_access a where a.user_id = uid and a.module_id = m.id))), '[]'::jsonb));
end;
$$;

revoke execute on function private.negocio_claves(), private.negocio_rechazos(), private.negocio_pagos(), private.negocio_fuentes(), private.negocio_personas() from public, anon, authenticated;
revoke execute on function public.negocio_personas(), public.negocio_resumen(timestamptz, timestamptz), public.negocio_persona(text) from public, anon;
grant execute on function public.negocio_personas(), public.negocio_resumen(timestamptz, timestamptz), public.negocio_persona(text) to authenticated;
