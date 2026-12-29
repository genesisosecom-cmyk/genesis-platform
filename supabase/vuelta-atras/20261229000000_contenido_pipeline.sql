-- Deshace 20261229000000_contenido_pipeline.sql y 20261229000100_social_cron.sql.
-- Borra lo cargado en el pipeline y las métricas guardadas. content_pieces y content_production quedan como están.
-- Las imágenes del bucket content-thumbs se borran desde el dashboard de Supabase (Storage) antes de borrar el bucket.
do $$ begin
  if exists (select 1 from cron.job where jobname = 'social-metrics') then perform cron.unschedule('social-metrics'); end if;
end $$;
drop trigger if exists content_pieces_step on public.content_pieces;
drop function if exists public.content_mover(uuid, text);
drop function if exists public.social_guardar(jsonb);
drop table if exists public.content_options, public.content_steps, public.content_pipeline, public.social_days, public.social_posts, public.social_accounts, public.social_sync;
drop function if exists private.content_step_log();
drop function if exists private.content_step_of(text, text);
drop function if exists private.social_code(text);
drop policy if exists "content-thumbs: solo admin" on storage.objects;
