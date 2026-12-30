-- El reloj de Dm Instagram. Va aparte: se aplica con la función dm-instagram ya desplegada.
-- Los mensajes entran al instante por el webhook; esto trae lo que se haya perdido, sigue la importación y analiza.
create function private.dm_hay_trabajo()
returns boolean language sql stable set search_path = '' as $$ select estado in ('importando', 'conectada') from public.dm_config $$;
select cron.schedule('dm-instagram', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/dm-instagram',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"reloj"}'::jsonb,
    timeout_milliseconds := 140000
  ) where private.dm_hay_trabajo();
$cron$);
-- Lunes 8:00 (Argentina): el resumen de la semana que terminó.
select cron.schedule('dm-instagram-semana', '0 11 * * 1', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/dm-instagram',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"semana"}'::jsonb,
    timeout_milliseconds := 140000
  ) where private.dm_hay_trabajo() and (select analisis_auto from public.dm_config);
$cron$);
