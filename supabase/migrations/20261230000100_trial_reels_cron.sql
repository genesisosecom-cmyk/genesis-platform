-- El reloj de los trial reels: cada 5 minutos, y solo si hay algo para hacer. Va aparte: se aplica con la función
-- trial-reels ya desplegada. Pausar la subida automática desde el admin no necesita tocar esto.
select cron.schedule('trial-reels', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/trial-reels',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"reloj"}'::jsonb,
    timeout_milliseconds := 120000
  ) where private.trial_hay_trabajo();
$cron$);
