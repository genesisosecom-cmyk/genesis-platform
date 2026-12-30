-- Vuelta atrás de Dm Instagram. Borra los chats guardados, el script y los análisis (en Instagram no cambia nada).
-- Antes: apagar el webhook desde Ajustes en Dm Instagram (o borrarlo en Zernio), y si no, los avisos van a fallar.
-- Los archivos del bucket dm-adjuntos se borran desde el dashboard de Supabase (Storage).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobname) from cron.job where jobname in ('dm-instagram', 'dm-instagram-semana');
  end if;
end $$;
drop function if exists public.dm_script_metricas(date, date), public.dm_metricas(date, date, uuid), public.dm_analisis_tomar(text, integer), public.dm_script_borrar(uuid), public.dm_script_guardar(jsonb),
  public.dm_configurar(jsonb), public.dm_automatico(text, boolean), public.dm_ficha(text, jsonb), public.dm_visto(text, boolean), public.dm_envio_listo(uuid, text, text),
  public.dm_envio_tomar(uuid, text, uuid, text, jsonb, text), public.dm_ventana(timestamptz), public.dm_comentario(jsonb), public.dm_webhook_guardar(text, text), public.dm_webhook_dato(),
  public.dm_evento_soltar(text), public.dm_evento_nuevo(text), public.dm_cambio(text, jsonb), public.dm_anotar(jsonb, jsonb);
drop function if exists private.dm_hay_trabajo(), private.dm_desde_turno(timestamptz, time, time), private.dm_script_de(timestamptz), private.dm_recalcular(text), private.dm_norm(text);
drop table if exists public.dm_resumenes, public.dm_analisis, public.dm_scripts, public.dm_automaticos, public.dm_comentarios, public.dm_mensajes, public.dm_conversaciones, public.dm_config, private.dm_webhook, private.dm_eventos;
drop function if exists private.dm_exigir(boolean), private.dm_acceso(), private.my_setter_id();
-- Quien era solo setter queda como SDR dado de baja: la ficha del equipo pide al menos un rol.
update public.sales_reps set sdr_status = 'baja' where sdr_status is null and closer_status is null;
alter table public.sales_reps drop constraint sales_reps_check;
alter table public.sales_reps drop column setter_status;
alter table public.sales_reps add constraint sales_reps_check check (sdr_status is not null or closer_status is not null);
