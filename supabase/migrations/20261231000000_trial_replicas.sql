-- Trial reels · réplicas de un ganador. Un día común sigue siendo de 3; cuando un reel ganó, ese día se suman hasta 3
-- réplicas con otro ángulo. Orden 1 a 3: los nuevos. Orden 4 a 6: las réplicas, con sus propias horas y su propio tope.
-- No toca lo que ya está cargado. Va antes que el admin que lo usa. Vuelta atrás: supabase/vuelta-atras/20261231000000_trial_replicas.sql
alter table public.trial_config
  add column horas_replicas time[] not null default array['14:00', '18:00', '22:00']::time[] check (cardinality(horas_replicas) = 3),
  add column replicas_por_dia integer not null default 3 check (replicas_por_dia between 0 and 3);
alter table public.content_trials
  add column replica_de uuid references public.content_pieces (id) on delete set null,   -- el reel que ganó
  add column angulo text not null default '';                                            -- qué cambia contra el original
create index content_trials_replica_idx on public.content_trials (replica_de) where replica_de is not null;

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
      -- El tope va aparte para los nuevos y para las réplicas: unas no le sacan el lugar a los otros.
      and (select count(*) from public.content_trials x where x.aprobado_en is null and (coalesce(x.orden, 1) > 3) = (coalesce(t.orden, 1) > 3) and (x.subida in ('subiendo', 'revisar')
        or (x.subida = 'subida' and (x.subida_en at time zone 'America/Argentina/Buenos_Aires')::date = private.trial_hoy()))) < case when coalesce(t.orden, 1) > 3 then c.replicas_por_dia else c.por_dia end))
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
    horas_replicas = case when p ? 'horas_replicas' then (select array_agg(h::time order by h::time) from jsonb_array_elements_text(p -> 'horas_replicas') h) else horas_replicas end,
    graduacion = coalesce(p ->> 'graduacion', graduacion),
    updated_at = now(), updated_by = auth.uid();
end;
$$;

drop function public.trial_dia_estado(date);
/**
 * Cómo viene un día: para saber cuándo preguntar el próximo tema. `frenados` son los que no van a salir solos. Las réplicas ya están
 * contadas en los totales: `por_salir - replicas_por_salir` son los nuevos que faltan. */
create function public.trial_dia_estado(p_dia date)
returns table (tema text, total integer, subidos integer, por_salir integer, frenados integer, completo_en timestamptz, replicas integer, replicas_por_salir integer)
language sql stable security invoker set search_path = '' as $$
  with x as (
    select t.subida = 'subida' as salio, t.orden > 3 as replica,
      t.subida = 'subiendo' or (t.subida = 'pendiente' and cp.status = 'programado' and cp.publish_at > now() - interval '6 hours'
        and (t.aprobado_en is not null or ((select c.auto from public.trial_config c) and (t.criterio ->> 'paso')::boolean is true))) as sale
    from public.content_trials t join public.content_pieces cp on cp.id = t.piece_id
    where t.dia = p_dia and cp.status <> 'descartado')
  select (select d.tema from public.trial_dias d where d.dia = p_dia), count(*)::integer, (count(*) filter (where salio))::integer,
    (count(*) filter (where sale))::integer, (count(*) filter (where not salio and not sale))::integer,
    (select d.completo_en from public.trial_dias d where d.dia = p_dia),
    (count(*) filter (where replica))::integer, (count(*) filter (where replica and sale))::integer
  from x;
$$;
revoke execute on function public.trial_dia_estado(date) from public, anon;
grant execute on function public.trial_dia_estado(date) to authenticated;

/**
 * Carga (o corrige) los trial reels de un día. Se puede repetir: cada pieza es día + orden, y la que ya se mandó no se toca.
 * {tema, funnel, reels: [{orden, titulo, video_path, video_info, portada_path, portada_ms, descripcion, palabra, hora, guion, lead_nombre, lead_url, respuesta, textos, criterio, replica_de, angulo}]}
 * Orden 1 a 3: los nuevos. Orden 4 a 6: réplicas de un reel que ya salió y ganó (`replica_de`). Una réplica mal cargada se
 * saltea y se avisa, así nunca frena a los nuevos.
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
  v_gano uuid;
  v_motivo text;
begin
  if v_dia is null then raise exception 'El permiso no existe o venció.'; end if;
  if jsonb_array_length(coalesce(p -> 'reels', '[]')) not between 1 and 6 then raise exception 'Tienen que venir de 1 a 6 reels.'; end if;
  if (select count(distinct trim(x ->> 'descripcion')) from jsonb_array_elements(p -> 'reels') x) <> jsonb_array_length(p -> 'reels') then raise exception 'Hay dos descripciones iguales.'; end if;
  select * into c from public.trial_config;
  if coalesce(p ->> 'tema', '') <> '' then perform public.trial_tema(v_dia, p ->> 'tema'); end if;

  for r in select x from jsonb_array_elements(p -> 'reels') x order by (x ->> 'orden')::int loop
    v_gano := null;
    if (r ->> 'orden')::int > 3 then
      v_motivo := null;
      begin v_gano := nullif(r ->> 'replica_de', '')::uuid; exception when others then v_gano := null; end;
      if v_gano is null then v_motivo := 'Falta decir de qué reel es réplica.';
      elsif not exists (select 1 from public.content_trials g where g.piece_id = v_gano and g.subida = 'subida') then v_motivo := 'El reel que replica no está o todavía no salió.';
      else
        -- Cada ganador se replica una sola vez: todas sus réplicas van el mismo día.
        select 'Ese reel ya se replicó el ' || to_char(min(g.dia), 'DD/MM') || '.' into v_motivo from public.content_trials g join public.content_pieces gp on gp.id = g.piece_id
          where g.replica_de = v_gano and g.dia <> v_dia and gp.status <> 'descartado' having count(*) > 0;
      end if;
      if v_motivo is not null then
        v_salida := v_salida || jsonb_build_object('orden', r -> 'orden', 'resultado', 'no cargada', 'motivo', v_motivo);
        continue;
      end if;
    end if;
    -- El video tiene que estar en la carpeta de ese día.
    if coalesce(r ->> 'video_path', '') not like v_dia::text || '/%' or not exists (select 1 from storage.objects o where o.bucket_id = 'trial-reels' and o.name = r ->> 'video_path') then
      raise exception 'Reel %: el video no está subido.', r ->> 'orden';
    end if;
    -- «Pasó» solo si hay puntos y pasaron todos: no alcanza con decirlo.
    v_paso := coalesce((r #>> '{criterio,paso}')::boolean, false) and jsonb_array_length(coalesce(r #> '{criterio,puntos}', '[]')) > 0
      and not exists (select 1 from jsonb_array_elements(r #> '{criterio,puntos}') q where (q ->> 'paso')::boolean is not true);
    v_sale := (v_dia + coalesce((r ->> 'hora')::time, case when v_gano is null then c.horas[(r ->> 'orden')::int] else c.horas_replicas[(r ->> 'orden')::int - 3] end)) at time zone 'America/Argentina/Buenos_Aires';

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
      replica_de = v_gano, angulo = case when v_gano is null then '' else coalesce(trim(r ->> 'angulo'), '') end,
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
  -- Si el día ya se había dado por completo y entró algo más, vuelve a estar abierto.
  update public.trial_dias set completo_en = null, updated_at = now() where dia = v_dia and completo_en is not null and exists (
    select 1 from public.content_trials x join public.content_pieces cp on cp.id = x.piece_id where x.dia = v_dia and x.subida <> 'subida' and cp.status <> 'descartado');
  delete from private.trial_permisos where huella = sha256(convert_to(p_permiso, 'UTF8'));
  return jsonb_build_object('dia', v_dia, 'auto', c.auto, 'reels', v_salida);
end;
$$;
