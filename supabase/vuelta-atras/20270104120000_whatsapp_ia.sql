-- Deshace 20270104120000_whatsapp_ia.sql. Se pierden los scripts, las lecturas y los resúmenes de WhatsApp.
select cron.unschedule('whatsapp-semana');
alter publication supabase_realtime drop table public.wa_analisis;
drop function public.wa_desde_instagram(text[]);
drop function public.wa_script_metricas(date, date);
drop function public.wa_analisis_tomar(text, integer);
drop function public.wa_script_borrar(uuid);
drop function public.wa_script_guardar(jsonb);
drop table public.wa_resumenes;
drop table public.wa_analisis;
drop function private.wa_script_de(timestamptz);
drop table public.wa_scripts;
create or replace function public.wa_configurar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_exigir(true);
  update public.wa_config set
    hora_desde = coalesce((p ->> 'hora_desde')::time, hora_desde), hora_hasta = coalesce((p ->> 'hora_hasta')::time, hora_hasta),
    meta_minutos = coalesce((p ->> 'meta_minutos')::integer, meta_minutos),
    agenda_links = case when p ? 'agenda_links' then array(select trim(x) from jsonb_array_elements_text(p -> 'agenda_links') x where length(trim(x)) > 3) else agenda_links end,
    updated_at = now()
  where id;   -- PostgREST frena los update sin where
  -- Con otros links, la etapa "Link enviado" se recalcula.
  if p ? 'agenda_links' then perform private.wa_recalcular(id) from public.wa_conversaciones where link_enviado_en is null and ultimo_en > now() - interval '30 days'; end if;
end;
$$;
alter table public.wa_config drop column analisis_por_dia, drop column analisis_auto;
