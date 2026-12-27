-- Repaso de pagos del low ticket: cada 10 minutos le pregunta a Whop por los pagos de los últimos 3 días y
-- procesa los que el webhook no avisó (función lp, ruta interno). También anota rechazos, reembolsos y contracargos.
select cron.schedule('lp-repaso', '*/10 * * * *', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/lp/interno',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lp-clave', (select token from private.webhook_tokens where name = 'lp_interno')),
    body := '{"accion":"repasar","horas":72}'::jsonb,
    timeout_milliseconds := 60000
  );
$cron$);
