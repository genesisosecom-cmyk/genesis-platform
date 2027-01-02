-- Vuelta atrás de WhatsApp. Borra los chats guardados (en WhatsApp no cambia nada).
-- Antes: pausar desde Ajustes en WhatsApp (o borrar el webhook en Zernio), y si no, los avisos van a fallar.
-- Los archivos del bucket wa-adjuntos se borran desde el dashboard de Supabase (Storage).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobname) from cron.job where jobname = 'whatsapp';
  end if;
end $$;
drop function if exists public.wa_metricas(date, date, uuid), public.wa_configurar(jsonb), public.wa_lead(text), public.wa_ficha(text, jsonb), public.wa_visto(text, boolean),
  public.wa_envio_listo(uuid, text, text), public.wa_envio_tomar(uuid, text, uuid, text, jsonb, text, text), public.wa_ventana(timestamptz), public.wa_webhook_guardar(text, text), public.wa_webhook_dato(),
  public.wa_evento_soltar(text), public.wa_evento_nuevo(text), public.wa_adjunto_guardado(text, integer, text), public.wa_cambio(text, jsonb), public.wa_anotar(jsonb, jsonb);
drop table if exists public.wa_mensajes, public.wa_conversaciones, public.wa_config, private.wa_webhook, private.wa_eventos;
drop function if exists private.wa_hay_trabajo(), private.wa_recalcular(text), private.wa_conversacion_antes(), private.wa_exigir(boolean);
drop index if exists public.leads_phone10_idx;
