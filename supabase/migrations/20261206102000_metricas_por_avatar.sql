-- =====================================================================
-- Métricas por avatar (clase del 15/12: B2C · Lite y B2B · OS).
--
-- crm_ads_metrics suma p_avatar (opcional, la clave de la landing: 'lite' | 'os').
-- Sin p_avatar se comporta igual que antes. Con p_avatar:
--   · registros: solo los de esa landing (lead_launches.landing)
--   · visitas: solo las de las versiones de esa landing (landing_variants)
--   · ventas y cuotas: solo las de leads de esa landing
-- Así todo el tablero que sale de esta función (resumen, por día, fuentes, respuestas, embudo,
-- ventas) se corta por avatar con el mismo cálculo. B2C + B2B + sin landing = total.
--
-- Además:
--   · versiones: salen del catálogo del ciclo (landing_variants). Sin catálogo, '1','2','3' como antes.
--     El ganador solo se calcula entre versiones de la misma landing (con p_avatar o con una sola landing).
--   · respuestas_pauta.ahorro: reparto de la respuesta de la landing Lite.
--   · avatares: tabla landing × segmento (visitas, registros, B2B, B2C, aplicaron, agendaron,
--     cerraron, vendido, cobrado), por landing y por versión. Solo en ciclos con catálogo.
--
-- Igual que tests_vsl_by_launch: se toma la definición viva y se le agregan los cambios.
-- Si alguna de las líneas esperadas no está, la migración falla sin tocar nada.
-- =====================================================================

do $mig$
declare
  d text;
begin
  create function pg_temp.swap(s text, a text, b text, n int default 1) returns text language plpgsql as $f$
  begin
    if (length(s) - length(replace(s, a, ''))) / length(a) <> n then
      raise exception 'metricas_por_avatar: «%» no aparece % vez/veces', a, n;
    end if;
    return replace(s, a, b);
  end $f$;

  d := pg_get_functiondef('public.crm_ads_metrics(text, date, date, text)'::regprocedure);

  d := pg_temp.swap(d, 'p_funnel text DEFAULT NULL::text)', 'p_funnel text DEFAULT NULL::text, p_avatar text DEFAULT NULL::text)');

  d := pg_temp.swap(d, '  a record; b record; pool numeric; z numeric; pval numeric;',
'  a record; b record; pool numeric; z numeric; pval numeric;
  ahorros jsonb; avatares jsonb;
  catalogo text[];
  landings_catalogo int;
  avatar text := nullif(lower(trim(p_avatar)), '''');');

  -- Filtro de avatar sobre los registros y las visitas.
  d := pg_temp.swap(d, '  insert into _ads_l select * from private.ads_leads(launches, d_from, d_to);',
'  insert into _ads_l select * from private.ads_leads(launches, d_from, d_to);
  if avatar is not null then
    delete from _ads_l x where not exists (select 1 from public.lead_launches ll where ll.id = x.id and ll.landing = avatar);
  end if;');
  d := pg_temp.swap(d, $x$    where launch_id = any (launches) and source <> 'Test' and day between d_from and d_to;$x$,
$x$    where launch_id = any (launches) and source <> 'Test' and day between d_from and d_to;
  if avatar is not null then
    delete from _ads_v x where not exists (select 1 from public.landing_variants lv
      where lv.launch_id = any (launches) and lv.variant = x.variant and lv.landing = avatar);
  end if;
  catalogo := (select array_agg(lv.variant order by lv.sort, lv.variant) from public.landing_variants lv
    where lv.launch_id = any (launches) and (avatar is null or lv.landing = avatar));
  landings_catalogo := (select count(distinct lv.landing) from public.landing_variants lv
    where lv.launch_id = any (launches) and (avatar is null or lv.landing = avatar));$x$);

  -- Versiones del catálogo del ciclo (antes: fijas '1','2','3').
  d := pg_temp.swap(d, $x$with vs as (select unnest(array['1', '2', '3']) variant),$x$,
                       $x$with vs as (select unnest(coalesce(catalogo, array['1', '2', '3'])) variant),$x$);
  -- Ganador: solo entre versiones de la misma landing.
  d := pg_temp.swap(d, '  if a.version is not null and b.version is not null then',
                       '  if a.version is not null and b.version is not null and coalesce(landings_catalogo, 0) <= 1 then');

  -- Ventas y cuotas: por la landing del lead.
  d := pg_temp.swap(d, $x$where ll.launch_id = any (launches) and c.result = 'cerro'$x$,
                       $x$where ll.launch_id = any (launches) and c.result = 'cerro' and (avatar is null or ll.landing = avatar)$x$);
  d := pg_temp.swap(d, 'where ll.launch_id = any (launches) and p.paid_at is null and p.due_date is not null',
                       'where ll.launch_id = any (launches) and p.paid_at is null and p.due_date is not null and (avatar is null or ll.landing = avatar)');

  -- Respuestas de Lite (ahorro) y tabla landing × segmento.
  d := pg_temp.swap(d, '  select jsonb_build_object(
    ''optins'', count(*),',
$x$  select jsonb_agg(jsonb_build_object('opcion', k, 'leads', n, 'califican', c) order by n desc) into ahorros
  from (select ll.ahorro k, count(*) n, count(*) filter (where x.califica) c
        from _ads_l x join public.lead_launches ll on ll.id = x.id
        where x.pauta and not x.no_cuenta and ll.ahorro is not null group by 1) q;

  if catalogo is not null then
    with r as (
      select coalesce(ll.landing, 'sin') landing, coalesce(nullif(x.variant, ''), '—') variant, ll.segment,
        ll.applied_at is not null aplico, x.agendo,
        exists (select 1 from public.sales_calls c where c.lead_launch_id = x.id and c.result = 'cerro') cerro,
        (select coalesce(sum(c.amount_total), 0) from public.sales_calls c where c.lead_launch_id = x.id and c.result = 'cerro') vendido,
        (select coalesce(sum(p.amount), 0) from public.payments p join public.sales_calls c on c.id = p.sales_call_id
          where c.lead_launch_id = x.id and c.result = 'cerro' and p.paid_at is not null) cobrado,
        x.pauta, x.califica
      from _ads_l x join public.lead_launches ll on ll.id = x.id
      where not x.no_cuenta
    ),
    vb as (
      select coalesce(lv.landing, 'sin') landing, coalesce(v.variant, '—') variant, v.visits, v.source
      from _ads_v v left join public.landing_variants lv on lv.launch_id = any (launches) and lv.variant = v.variant
    ),
    vis as (
      select landing, case when grouping(variant) = 1 then null else variant end variant, sum(visits) visitas,
        sum(visits) filter (where source = 'Anuncios de Meta') visitas_pauta
      from vb group by grouping sets ((landing), (landing, variant))
    ),
    agg as (
      select landing, case when grouping(variant) = 1 then null else variant end variant,
        count(*) registros, count(*) filter (where pauta) registros_pauta, count(*) filter (where califica) calificados,
        count(*) filter (where segment = 'b2b') b2b, count(*) filter (where segment = 'b2c') b2c,
        count(*) filter (where aplico) aplicaron, count(*) filter (where agendo) agendaron,
        count(*) filter (where cerro) cerraron, sum(vendido) vendido, sum(cobrado) cobrado
      from r group by grouping sets ((landing), (landing, variant))
    ),
    filas as (
      select coalesce(ag.landing, vi.landing) landing, coalesce(ag.variant, vi.variant) variant,
        coalesce(vi.visitas, 0) visitas, coalesce(vi.visitas_pauta, 0) visitas_pauta,
        coalesce(ag.registros, 0) registros, coalesce(ag.registros_pauta, 0) registros_pauta, coalesce(ag.calificados, 0) calificados,
        coalesce(ag.b2b, 0) b2b, coalesce(ag.b2c, 0) b2c, coalesce(ag.aplicaron, 0) aplicaron, coalesce(ag.agendaron, 0) agendaron,
        coalesce(ag.cerraron, 0) cerraron, coalesce(ag.vendido, 0) vendido, coalesce(ag.cobrado, 0) cobrado
      from agg ag
      full join vis vi on vi.landing = ag.landing and vi.variant is not distinct from ag.variant
    )
    select jsonb_agg(jsonb_build_object(
        'landing', f.landing, 'variant', f.variant,
        'landing_name', coalesce((select lv.landing_name from public.landing_variants lv where lv.launch_id = any (launches) and lv.landing = f.landing limit 1),
                                 case f.landing when 'sin' then 'Sin landing' else f.landing end),
        'target_segment', (select lv.target_segment from public.landing_variants lv where lv.launch_id = any (launches) and lv.landing = f.landing limit 1),
        'titular', (select tv.titular from public.landing_variants lv join public.landing_test_variants tv on tv.test_id = lv.test_id and tv.code = lv.variant
                    where lv.launch_id = any (launches) and lv.variant = f.variant limit 1),
        'bajada', (select tv.bajada from public.landing_variants lv join public.landing_test_variants tv on tv.test_id = lv.test_id and tv.code = lv.variant
                    where lv.launch_id = any (launches) and lv.variant = f.variant limit 1),
        'visitas', f.visitas, 'visitas_pauta', f.visitas_pauta, 'registros', f.registros, 'registros_pauta', f.registros_pauta,
        'conversion', private.pct(f.registros, f.visitas), 'calificados', f.calificados,
        'b2b', f.b2b, 'b2c', f.b2c, 'aplicaron', f.aplicaron, 'agendaron', f.agendaron,
        'cerraron', f.cerraron, 'vendido', f.vendido, 'cobrado', f.cobrado)
      order by (select min(lv.sort) from public.landing_variants lv where lv.launch_id = any (launches) and lv.landing = f.landing) nulls last,
        f.variant nulls first)
    into avatares from filas f;
  end if;

  select jsonb_build_object(
    'optins', count(*),$x$);

  d := pg_temp.swap(d, $x$'respuestas_pauta', jsonb_build_object('inversion', coalesce(inversion, '[]'::jsonb),$x$,
                       $x$'avatar', avatar,
    'avatares', avatares,
    'respuestas_pauta', jsonb_build_object('inversion', coalesce(inversion, '[]'::jsonb), 'ahorro', coalesce(ahorros, '[]'::jsonb),$x$);

  drop function public.crm_ads_metrics(text, date, date, text);
  execute d;
end
$mig$;

revoke all on function public.crm_ads_metrics(text, date, date, text, text) from public, anon;
grant execute on function public.crm_ads_metrics(text, date, date, text, text) to authenticated, service_role;
