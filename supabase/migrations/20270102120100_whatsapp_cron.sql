-- El reloj de WhatsApp. Va aparte: se aplica con la función whatsapp ya desplegada.
-- Los mensajes entran al instante por el webhook; esto sigue la importación y trae lo que se haya perdido.
select cron.schedule('whatsapp', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"reloj"}'::jsonb,
    timeout_milliseconds := 140000
  ) where private.wa_hay_trabajo();
$cron$);
