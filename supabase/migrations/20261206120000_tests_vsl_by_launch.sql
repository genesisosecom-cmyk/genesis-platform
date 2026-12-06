-- =====================================================================
-- Versiones (tests de la landing) y VSL, por ciclo.
-- crm_landing_tests y crm_vsl suman p_launch (opcional). Sin p_launch se comportan
-- igual que antes; con p_launch:
--   · visitas y registros: solo los de ese ciclo (launch_id).
--   · tests: los que tienen datos en el ciclo; si es el ciclo actual, también los abiertos.
--   · VSL: las reproducciones de vTurb no tienen ciclo, así que se toman los días del
--     ciclo (private.launch_window) y solo los players que tienen días en ese período.
--
-- Igual que en metrics_by_funnel: se toma la definición viva y se le agrega el filtro.
-- Si alguna de las líneas esperadas no está, la migración falla sin tocar nada.
-- =====================================================================

-- Días de un ciclo: desde su primera visita o registro hasta el día anterior al
-- primer movimiento del ciclo siguiente del mismo funnel (o hasta hoy).
-- Un ciclo sin movimiento todavía no tiene días (desde = null).
create or replace function private.launch_window(p_launch text)
returns table (desde date, hasta date)
language sql
stable
security definer
set search_path = ''
as $$
  with f as (
    select l.id, least(
      (select min(v.day) from public.landing_visits v where v.launch_id = l.id and v.source <> 'Test'),
      (select min((ll.optin_at at time zone 'America/Argentina/Buenos_Aires')::date) from public.lead_launches ll where ll.launch_id = l.id and ll.optin_at is not null)
    ) d
    from public.launches l
    where l.funnel_id = (select x.funnel_id from public.launches x where x.id = p_launch)
  )
  select me.d,
    coalesce((select min(o.d) - 1 from f o where o.id <> me.id and o.d > me.d), (now() at time zone 'America/Argentina/Buenos_Aires')::date)
  from f me
  where me.id = p_launch;
$$;
revoke all on function private.launch_window(text) from public, anon, authenticated;

do $mig$
declare
  d text;
begin
  -- Reemplaza `a` por `b`; falla si `a` no aparece exactamente `n` veces.
  create function pg_temp.swap(s text, a text, b text, n int default 1) returns text language plpgsql as $f$
  begin
    if (length(s) - length(replace(s, a, ''))) / length(a) <> n then
      raise exception 'tests_vsl_by_launch: «%» no aparece % vez/veces', a, n;
    end if;
    return replace(s, a, b);
  end $f$;

  -- crm_landing_tests
  d := pg_get_functiondef('public.crm_landing_tests(date, date, text, text, text, text, boolean)'::regprocedure);
  d := pg_temp.swap(d, 'p_estable boolean DEFAULT true)', 'p_estable boolean DEFAULT true, p_launch text DEFAULT NULL::text)');
  d := pg_temp.swap(d, $x$where g.source <> 'Test' and g.at >= from_ts and g.at < to_ts$x$,
                       $x$where g.source <> 'Test' and g.at >= from_ts and g.at < to_ts and (p_launch is null or g.launch_id = p_launch)$x$);
  d := pg_temp.swap(d, $x$where lv.source <> 'Test' and lv.day <= log_day$x$,
                       $x$where lv.source <> 'Test' and lv.day <= log_day and (p_launch is null or lv.launch_id = p_launch)$x$);
  d := pg_temp.swap(d, 'where ll.optin_at is not null and ll.no_cuenta_reason is null',
                       'where ll.optin_at is not null and ll.no_cuenta_reason is null and (p_launch is null or ll.launch_id = p_launch)');
  d := pg_temp.swap(d, $x$where source = 'Anuncios de Meta' and day::timestamp$x$,
                       $x$where source = 'Anuncios de Meta' and (p_launch is null or launch_id = p_launch) and day::timestamp$x$);
  d := pg_temp.swap(d, 'left join eventos on eventos.test_id = t.id',
                       'left join eventos on eventos.test_id = t.id
      where p_launch is null
        or (t.ends_at is null and exists (select 1 from public.launches l where l.id = p_launch and l.is_current))
        or exists (select 1 from _lt_v x where x.test_id = t.id) or exists (select 1 from _lt_o x where x.test_id = t.id)');
  d := pg_temp.swap(d, 'from public.landing_visit_log where ', 'from public.landing_visit_log where (p_launch is null or launch_id = p_launch) and ', 3);
  d := pg_temp.swap(d, 'from public.lead_launches where tracking', 'from public.lead_launches where (p_launch is null or launch_id = p_launch) and tracking', 3);
  d := pg_temp.swap(d, $x$'log_desde', log_since,$x$, $x$'log_desde', log_since, 'launch', p_launch,$x$);
  drop function public.crm_landing_tests(date, date, text, text, text, text, boolean);
  execute d;

  -- crm_vsl
  d := pg_get_functiondef('public.crm_vsl(text)'::regprocedure);
  d := pg_temp.swap(d, $x$p_fuente text DEFAULT 'todas'::text)$x$, $x$p_fuente text DEFAULT 'todas'::text, p_launch text DEFAULT NULL::text)$x$);
  d := pg_temp.swap(d, $x$fuente text := coalesce(nullif(p_fuente, ''), 'todas');$x$,
                       $x$fuente text := coalesce(nullif(p_fuente, ''), 'todas');
  win_desde date := (select w.desde from private.launch_window(p_launch) w);
  win_hasta date := (select w.hasta from private.launch_window(p_launch) w);$x$);
  d := pg_temp.swap(d, $x$interval '1 day') d$x$, $x$interval '1 day') d
    where p_launch is null or d::date between win_desde and win_hasta$x$);
  d := pg_temp.swap(d, $x$di.dia >= log_day and g.source <> 'Test'$x$, $x$di.dia >= log_day and g.source <> 'Test' and (p_launch is null or g.launch_id = p_launch)$x$);
  d := pg_temp.swap(d, $x$di.dia < log_day and lv.source <> 'Test'$x$, $x$di.dia < log_day and lv.source <> 'Test' and (p_launch is null or lv.launch_id = p_launch)$x$);
  d := pg_temp.swap(d, 'where ll.optin_at is not null and ll.no_cuenta_reason is null',
                       'where ll.optin_at is not null and ll.no_cuenta_reason is null and (p_launch is null or ll.launch_id = p_launch)');
  d := pg_temp.swap(d, 'from public.vsl_players p left join filas f on f.player_id = p.player_id',
                       'from public.vsl_players p left join filas f on f.player_id = p.player_id
      where p_launch is null or f.j is not null');
  d := pg_temp.swap(d, $x$'log_desde', log_since,$x$, $x$'log_desde', log_since, 'launch', p_launch,$x$);
  drop function public.crm_vsl(text);
  execute d;

  drop function pg_temp.swap(text, text, text, int);
end
$mig$;

revoke all on function public.crm_landing_tests(date, date, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.crm_landing_tests(date, date, text, text, text, text, boolean, text) to authenticated, service_role;
revoke all on function public.crm_vsl(text, text) from public, anon;
grant execute on function public.crm_vsl(text, text) to authenticated, service_role;
