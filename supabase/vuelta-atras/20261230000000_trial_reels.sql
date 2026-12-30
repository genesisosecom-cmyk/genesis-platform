-- Deshace 20261230000000_trial_reels.sql y 20261230000100_trial_reels_cron.sql. Las piezas quedan en content_pieces;
-- se pierde su video, descripción y estado de subida. Lo ya publicado en Instagram no se toca.
-- Los archivos de los buckets trial-reels y lead-magnets se borran desde el dashboard de Supabase (Storage).
do $$ begin
  if exists (select 1 from cron.job where jobname = 'trial-reels') then perform cron.unschedule('trial-reels'); end if;
end $$;
drop trigger if exists content_pieces_trial on public.content_pieces;
drop function if exists private.trial_cuidar(), private.trial_hay_trabajo(), private.trial_permiso_nuevo(date);
drop function if exists public.trial_cargar(text, jsonb), public.trial_resolver(uuid, boolean, text), public.trial_permiso_dia(text), public.trial_dia_estado(date), public.trial_avance(uuid, jsonb), public.trial_tomar(uuid),
  public.trial_tema(date, text), public.trial_configurar(jsonb), public.trial_guardar(uuid, jsonb);
-- content_mover como estaba en 20261229000000_contenido_pipeline.sql.
create or replace function public.content_mover(p_piece uuid, p_step text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_status text;
  v_actual text;
begin
  v_status := case p_step
    when 'idea' then 'idea' when 'packaging' then 'idea' when 'preproduccion' then 'idea'
    when 'grabacion' then 'guion' when 'edicion' then 'grabado'
    when 'programado' then 'programado' when 'subido' then 'publicado' when 'descartado' then 'descartado' end;
  if v_status is null then raise exception 'Ese paso no existe: %', p_step; end if;
  select status into v_actual from public.content_pieces where id = p_piece for update;
  if not found then raise exception 'Esa pieza ya no está, o tu usuario no puede cambiarla.'; end if;
  if p_step = 'programado' and (select publish_at from public.content_pieces where id = p_piece) is null then
    raise exception 'Falta la fecha de subida.';
  end if;
  if exists (select 1 from public.content_production where piece_id = p_piece and publication ->> 'estado' in ('programado', 'publicando', 'sin_aprobar')) then
    raise exception 'Está programada en Zernio: se cancela desde Poppy Genesis antes de moverla.';
  end if;
  if v_status = 'idea' then
    insert into public.content_pipeline (piece_id, step) values (p_piece, p_step)
      on conflict (piece_id) do update set step = excluded.step;
    if v_actual <> 'idea' then update public.content_pieces set status = 'idea' where id = p_piece; end if;
  elsif not (p_step = 'edicion' and v_actual = 'editado') then
    update public.content_pieces set status = v_status where id = p_piece;
  end if;
end;
$$;
drop function if exists public.trial_programar(uuid, timestamptz);
drop function if exists private.trial_falta(public.content_trials, text);
drop table if exists public.content_trials, public.trial_dias, public.trial_config, private.trial_permisos;
drop function if exists private.trial_admin(), private.trial_hoy();
drop policy if exists "trial-reels: solo admin" on storage.objects;
