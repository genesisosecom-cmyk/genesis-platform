-- Privacidad del cerebro de Genesis (IA del campus).
--
-- Hasta acá, cualquier usuario logueado del campus podía leer kb_docs entero, incluidas las llamadas grupales de
-- Fathom (resumen y transcripción): marcas, productos y números de otros alumnos. Genesis AI y los agentes del
-- Test Builder corren con la sesión del alumno, así que también las leían y las contaban.
--
-- 1. Las llamadas (kind 'llamada') las lee solo el equipo. kb_search es security invoker: para un alumno ya no
--    devuelve llamadas.
-- 2. Lo que sirve de las llamadas entra como criterios del método (kind 'aprendizaje'), sin alumnos, marcas,
--    fechas ni "en la llamada". Los arma la Edge Function cerebro-aprendizajes y se guardan solo con
--    kb_aprendizajes_guardar (service role).
-- 3. La sincronización del cerebro desde el repo de Manu borra lo que no está en su carpeta (salvo las llamadas):
--    un trigger impide que borre los criterios; solo kb_aprendizajes_guardar los reemplaza.

-- ---------- 1. Las llamadas, solo el equipo ----------
drop policy if exists "kb_docs: leer" on public.kb_docs;
create policy "kb_docs: leer" on public.kb_docs for select to authenticated
  using (kind <> 'llamada' or (select private.is_superadmin()));

-- ---------- 2. Criterios del método sacados de las llamadas ----------
alter table public.kb_docs drop constraint if exists kb_docs_kind_check;
alter table public.kb_docs add constraint kb_docs_kind_check
  check (kind in ('clase', 'skill', 'sop', 'regla', 'fabrica', 'conocimiento', 'recurso', 'llamada', 'aprendizaje'));

create or replace function private.kb_aprendizajes_protegidos()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.kind = 'aprendizaje' and coalesce(current_setting('genesis.kb_aprendizajes', true), '') <> 'on' then
    return null; -- se ignora el borrado: los criterios solo los reemplaza kb_aprendizajes_guardar
  end if;
  return old;
end;
$$;
drop trigger if exists kb_docs_aprendizajes_protegidos on public.kb_docs;
create trigger kb_docs_aprendizajes_protegidos before delete on public.kb_docs
  for each row execute function private.kb_aprendizajes_protegidos();

-- Reemplaza todos los criterios por los nuevos (p_docs: [{ slug, title, body }]).
create or replace function public.kb_aprendizajes_guardar(p_docs jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int := 0;
  d jsonb;
begin
  if jsonb_typeof(p_docs) <> 'array' then raise exception 'p_docs tiene que ser una lista'; end if;
  perform set_config('genesis.kb_aprendizajes', 'on', true);
  delete from public.kb_docs where kind = 'aprendizaje';
  for d in select * from jsonb_array_elements(p_docs) loop
    if coalesce(d->>'slug', '') !~ '^aprendizajes/[a-z0-9_-]{2,60}$' then raise exception 'Slug inválido: %', d->>'slug'; end if;
    insert into public.kb_docs (slug, kind, title, agents, source, body, doc_date)
    values (d->>'slug', 'aprendizaje', left(coalesce(d->>'title', ''), 200), '{}', 'llamadas', coalesce(d->>'body', ''), null)
    on conflict (slug) do update set kind = excluded.kind, title = excluded.title, body = excluded.body, doc_date = null, source = excluded.source;
    n := n + 1;
  end loop;
  perform set_config('genesis.kb_aprendizajes', '', true);
  return n;
end;
$$;
revoke all on function public.kb_aprendizajes_guardar(jsonb) from public, anon, authenticated;
grant execute on function public.kb_aprendizajes_guardar(jsonb) to service_role;

-- La sincronización de llamadas borraba "lo que no está elegido" mirando solo kind = 'llamada': sigue igual (los
-- criterios tienen otro kind). Los criterios se rehacen una vez por semana, después del análisis de ventas.
select cron.unschedule('cerebro-aprendizajes-semanal') where exists (select 1 from cron.job where jobname = 'cerebro-aprendizajes-semanal');
select cron.schedule('cerebro-aprendizajes-semanal', '30 3 * * 6', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/cerebro-aprendizajes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 30000
  );
$cron$);
