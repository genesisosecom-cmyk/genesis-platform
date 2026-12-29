-- Trae las métricas de Zernio cada 2 horas. Se aplica después de publicar la función social-metrics
-- y de cargar ZERNIO_API_KEY en los secretos. Usa la misma clave interna que los otros crones.
select cron.schedule('social-metrics', '41 */2 * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/social-metrics',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 120000
  );
$cron$);
