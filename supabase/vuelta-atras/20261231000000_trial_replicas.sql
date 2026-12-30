-- Deshace 20261231000000_trial_replicas.sql. Las réplicas quedan cargadas como piezas comunes y pierden de qué reel salieron.
drop function public.trial_dia_estado(date);
/**
 * Toma UNA pieza para subir y la deja en «subiendo», o no devuelve nada. Es el único camino a Instagram:
 * dos llamadas a la vez no pueden tomar la misma. Con p_piece, la que pidió una persona; sin él, la próxima de la cola.
 */
create or replace function public.trial_tomar(p_piece uuid default null)
returns setof public.content_trials language plpgsql security definer set search_path = '' as $$
declare
  c public.trial_config;
  v_id uuid;
begin
  -- Una sola toma a la vez: así el tope por día no se pasa con dos corridas juntas.
  perform pg_advisory_xact_lock(hashtext('trial_tomar'));
  select * into c from public.trial_config;
  select t.piece_id into v_id
  from public.content_trials t join public.content_pieces cp on cp.id = t.piece_id
  where t.subida = 'pendiente' and cp.status = 'programado' and cp.format = 'trial_reel'
    and t.video_path is not null and trim(t.descripcion) <> ''
    and (p_piece is null or t.piece_id = p_piece)
    and cp.publish_at <= now() and cp.publish_at > now() - interval '6 hours'
    and (t.aprobado_en is not null or (
      c.auto and (t.criterio ->> 'paso')::boolean is true and cardinality(private.trial_falta(t, cp.keyword)) = 0
      and (select count(*) from public.content_trials x where x.aprobado_en is null and (x.subida in ('subiendo', 'revisar')
        or (x.subida = 'subida' and (x.subida_en at time zone 'America/Argentina/Buenos_Aires')::date = private.trial_hoy()))) < c.por_dia))
  order by cp.publish_at, t.orden
  limit 1 for update of t;
  if v_id is null then return; end if;
  return query update public.content_trials set subida = 'subiendo', subida_clave = coalesce(subida_clave, gen_random_uuid()),
    subida_desde = now(), subida_error = null, intentos = intentos + 1 where piece_id = v_id returning *;
end;
$$;

create or replace function public.trial_configurar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.trial_admin();
  update public.trial_config set
    auto = coalesce((p ->> 'auto')::boolean, auto),
    horas = case when p ? 'horas' then (select array_agg(h::time order by h::time) from jsonb_array_elements_text(p -> 'horas') h) else horas end,
    graduacion = coalesce(p ->> 'graduacion', graduacion),
    updated_at = now(), updated_by = auth.uid();
end;
$$;

/**
 * Carga (o corrige) los trial reels de un día. Se puede repetir: cada pieza es día + orden, y la que ya se mandó no se toca.
 * {tema, funnel, reels: [{orden, titulo, video_path, video_info, portada_path, portada_ms, descripcion, palabra, hora, guion, lead_nombre, lead_url, respuesta, textos, criterio}]}
 */
create or replace function public.trial_cargar(p_permiso text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_dia date := public.trial_permiso_dia(p_permiso);
  c public.trial_config;
  r jsonb;
  v_id uuid;
  v_subida text;
  v_paso boolean;
  v_sale timestamptz;
  t public.content_trials;
  v_falta text[];
  v_salida jsonb := '[]';
begin
  if v_dia is null then raise exception 'El permiso no existe o venció.'; end if;
  if jsonb_array_length(coalesce(p -> 'reels', '[]')) not between 1 and 6 then raise exception 'Tienen que venir de 1 a 6 reels.'; end if;
  if (select count(distinct trim(x ->> 'descripcion')) from jsonb_array_elements(p -> 'reels') x) <> jsonb_array_length(p -> 'reels') then raise exception 'Hay dos descripciones iguales.'; end if;
  select * into c from public.trial_config;
  if coalesce(p ->> 'tema', '') <> '' then perform public.trial_tema(v_dia, p ->> 'tema'); end if;

  for r in select x from jsonb_array_elements(p -> 'reels') x order by (x ->> 'orden')::int loop
    -- El video tiene que estar en la carpeta de ese día.
    if coalesce(r ->> 'video_path', '') not like v_dia::text || '/%' or not exists (select 1 from storage.objects o where o.bucket_id = 'trial-reels' and o.name = r ->> 'video_path') then
      raise exception 'Reel %: el video no está subido.', r ->> 'orden';
    end if;
    -- «Pasó» solo si hay puntos y pasaron todos: no alcanza con decirlo.
    v_paso := coalesce((r #>> '{criterio,paso}')::boolean, false) and jsonb_array_length(coalesce(r #> '{criterio,puntos}', '[]')) > 0
      and not exists (select 1 from jsonb_array_elements(r #> '{criterio,puntos}') q where (q ->> 'paso')::boolean is not true);
    v_sale := (v_dia + coalesce((r ->> 'hora')::time, c.horas[least((r ->> 'orden')::int, 3)])) at time zone 'America/Argentina/Buenos_Aires';

    select x.piece_id, x.subida into v_id, v_subida from public.content_trials x where x.dia = v_dia and x.orden = (r ->> 'orden')::int for update;
    if v_id is not null and v_subida <> 'pendiente' then
      v_salida := v_salida || jsonb_build_object('orden', r -> 'orden', 'id', v_id, 'resultado', 'intacta', 'subida', v_subida);
      continue;
    end if;
    if v_id is null then
      insert into public.content_pieces (funnel_id, format, job, title, status, publish_at)
        values (coalesce(p ->> 'funnel', 'evergreen-organico'), 'trial_reel', 'atraccion', r ->> 'titulo', 'editado', v_sale) returning id into v_id;
      insert into public.content_trials (piece_id, dia, orden) values (v_id, v_dia, (r ->> 'orden')::int);
    end if;
    update public.content_trials set
      video_path = r ->> 'video_path', video_info = coalesce(nullif(r -> 'video_info', 'null'), '{}'), portada_path = r ->> 'portada_path', portada_ms = coalesce((r ->> 'portada_ms')::int, 0),
      descripcion = trim(r ->> 'descripcion'), guion = coalesce(r ->> 'guion', ''), lead_nombre = coalesce(r ->> 'lead_nombre', ''), lead_url = r ->> 'lead_url',
      respuesta = coalesce(r ->> 'respuesta', 'ninguna'),
      -- ManyChat se arma aparte: si alguien ya marcó que está lista, una carga repetida no lo pisa.
      respuesta_estado = case when r ->> 'respuesta' = 'zernio' then 'lista' when r ->> 'respuesta' = 'manychat' and respuesta = 'manychat' then respuesta_estado else 'falta' end,
      textos = coalesce(nullif(r -> 'textos', 'null'), '{}'),
      criterio = coalesce(nullif(r -> 'criterio', 'null'), '{}') || jsonb_build_object('paso', v_paso)
      where piece_id = v_id returning * into t;
    v_falta := private.trial_falta(t, r ->> 'palabra');
    update public.content_pieces set title = r ->> 'titulo', keyword = upper(nullif(trim(r ->> 'palabra'), '')), publish_at = v_sale,
      status = case when v_paso and cardinality(v_falta) = 0 then 'programado' else 'editado' end where id = v_id;
    v_salida := v_salida || jsonb_build_object('orden', r -> 'orden', 'id', v_id, 'resultado', case when v_paso and cardinality(v_falta) = 0 then 'programada' else 'para revisar' end, 'paso', v_paso, 'falta', to_jsonb(v_falta), 'sale', v_sale);
  end loop;
  delete from private.trial_permisos where huella = sha256(convert_to(p_permiso, 'UTF8'));
  return jsonb_build_object('dia', v_dia, 'auto', c.auto, 'reels', v_salida);
end;
$$;

/** Cómo viene un día: para saber cuándo preguntar el próximo tema. `frenados` son los que no van a salir solos. */
create function public.trial_dia_estado(p_dia date)
returns table (tema text, total integer, subidos integer, por_salir integer, frenados integer, completo_en timestamptz)
language sql stable security invoker set search_path = '' as $$
  with x as (
    select t.subida = 'subida' as salio,
      t.subida = 'subiendo' or (t.subida = 'pendiente' and cp.status = 'programado' and cp.publish_at > now() - interval '6 hours'
        and (t.aprobado_en is not null or ((select c.auto from public.trial_config c) and (t.criterio ->> 'paso')::boolean is true))) as sale
    from public.content_trials t join public.content_pieces cp on cp.id = t.piece_id
    where t.dia = p_dia and cp.status <> 'descartado')
  select (select d.tema from public.trial_dias d where d.dia = p_dia), count(*)::integer, (count(*) filter (where salio))::integer,
    (count(*) filter (where sale))::integer, (count(*) filter (where not salio and not sale))::integer,
    (select d.completo_en from public.trial_dias d where d.dia = p_dia)
  from x;
$$;
revoke execute on function public.trial_dia_estado(date) from public, anon;
grant execute on function public.trial_dia_estado(date) to authenticated;
alter table public.content_trials drop column replica_de, drop column angulo;
alter table public.trial_config drop column horas_replicas, drop column replicas_por_dia;
