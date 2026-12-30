-- =====================================================================
-- Contenido · trial reels: del pipeline a Instagram, por Zernio.
--
-- 1. trial_config: subida automática prendida o en pausa, horas y cuenta.
-- 2. trial_dias: el tema de cada día y cuándo salieron todos los de ese día.
-- 3. content_trials: lo que lleva cada trial reel (video, descripción,
--    respuesta automática, lead magnet, criterio) y cómo va su subida.
-- 4. La cola. Una pieza sale sola si está en «Programado», le llegó la hora
--    y pasó el criterio con la subida automática prendida, o la programó
--    una persona. Sacarla de «Programado» la saca de la cola.
-- 5. La carga diaria, con un permiso que vence.
--
-- Todo se escribe por funciones: desde el navegador las tablas solo se leen.
-- Vuelta atrás: supabase/vuelta-atras/20261230000000_trial_reels.sql
-- =====================================================================

-- ---------- 1. Configuración ----------
create table public.trial_config (
  id boolean primary key default true check (id),
  auto boolean not null default false,
  horas time[] not null default array['12:00', '16:00', '20:00']::time[] check (cardinality(horas) = 3),
  por_dia integer not null default 3 check (por_dia between 1 and 6),     -- tope de automáticos por día
  -- MANUAL: sigue en prueba hasta que alguien lo pase desde Instagram. SS_PERFORMANCE: lo pasa Instagram si rinde.
  graduacion text not null default 'MANUAL' check (graduacion in ('MANUAL', 'SS_PERFORMANCE')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.trial_config (id) values (true);

-- ---------- 2. El tema de cada día ----------
create table public.trial_dias (
  dia date primary key,
  tema text not null default '',
  completo_en timestamptz,                  -- cuándo terminó de subir el último del día
  updated_at timestamptz not null default now()
);

-- ---------- 3. Cada trial reel ----------
create table public.content_trials (
  piece_id uuid primary key references public.content_pieces (id) on delete cascade,
  dia date,
  orden smallint check (orden between 1 and 6),
  video_path text,                          -- bucket trial-reels
  video_info jsonb not null default '{}'::jsonb check (jsonb_typeof(video_info) = 'object'),   -- {duracion_s, ancho, alto, bytes}
  portada_path text,
  portada_ms integer not null default 0 check (portada_ms >= 0),
  descripcion text not null default '' check (length(descripcion) <= 2200),
  guion text not null default '',
  lead_nombre text not null default '',
  lead_url text check (lead_url is null or lead_url ~ '^https://'),
  -- Quién contesta el comentario. Uno solo por pieza, para que no contesten dos.
  respuesta text not null default 'ninguna' check (respuesta in ('zernio', 'manychat', 'ninguna')),
  respuesta_estado text not null default 'falta' check (respuesta_estado in ('falta', 'lista', 'activa', 'fallo')),
  textos jsonb not null default '{}'::jsonb check (jsonb_typeof(textos) = 'object'),           -- {publica, privado, boton, seguir, boton_sigo, no_sigue, mensaje, boton_link, seguimiento}
  respuesta_id text,                        -- la automatización en Zernio
  respuesta_clave uuid,
  respuesta_error text,
  respuesta_intentos integer not null default 0,
  -- El control de calidad: {paso, resumen, puntos: [{punto, paso, nota}]}. Null = sin revisar.
  criterio jsonb check (criterio is null or jsonb_typeof(criterio) = 'object'),
  aprobado_en timestamptz,                  -- la programó una persona
  aprobado_por uuid references public.profiles (id) on delete set null,
  -- La subida
  subida text not null default 'pendiente' check (subida in ('pendiente', 'subiendo', 'subida', 'fallo', 'revisar')),
  subida_clave uuid,                        -- Idempotency-Key: la misma en cada reintento
  subida_cuerpo jsonb,                      -- lo que se mandó, para reintentar exactamente lo mismo
  subida_desde timestamptz,
  subida_en timestamptz,
  subida_error text,
  intentos integer not null default 0,
  post_id text,                             -- id en Zernio
  red_id text,                              -- id en Instagram
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dia, orden)
);
create index content_trials_cola_idx on public.content_trials (subida) where subida in ('pendiente', 'subiendo');
create trigger content_trials_touch before update on public.content_trials for each row execute function private.touch_updated_at();

-- ---------- 4. La cola ----------
/** Lo que le falta para salir sola. Vacío = completa. */
create function private.trial_falta(t public.content_trials, p_palabra text)
returns text[] language sql stable set search_path = '' as $$
  select array_remove(array[
    case when t.video_path is null then 'el video' end,
    case when trim(t.descripcion) = '' then 'la descripción' end,
    case when t.respuesta <> 'ninguna' and coalesce(trim(p_palabra), '') = '' then 'la palabra' end,
    case when t.respuesta = 'zernio' and t.lead_url is null then 'el link del lead magnet' end,
    case when t.respuesta = 'zernio' and (coalesce(trim(t.textos ->> 'privado'), '') = '' or coalesce(trim(t.textos ->> 'mensaje'), '') = '') then 'los textos de la respuesta' end,
    case when t.respuesta = 'manychat' and t.respuesta_estado not in ('lista', 'activa') then 'la respuesta en ManyChat' end
  ], null);
$$;
create function private.trial_admin()
returns void language plpgsql stable set search_path = '' as $$
begin
  if not (select private.is_superadmin()) then raise exception 'Tu usuario no puede cambiar los trial reels.'; end if;
end;
$$;

/** Carga o corrige los datos de un trial reel desde la ficha. Solo cambia las claves que vienen. */
create function public.trial_guardar(p_piece uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.content_trials;
begin
  perform private.trial_admin();
  if not exists (select 1 from public.content_pieces where id = p_piece and format = 'trial_reel') then raise exception 'Esa pieza no es un trial reel, o ya no está.'; end if;
  insert into public.content_trials (piece_id) values (p_piece) on conflict (piece_id) do nothing;
  select * into t from public.content_trials where piece_id = p_piece for update;
  if t.subida in ('subiendo', 'subida', 'revisar') and p ?| array['video_path', 'video_info', 'portada_path', 'portada_ms', 'descripcion'] then
    raise exception 'Ya se mandó a Instagram: el video y la descripción no se cambian desde acá.';
  end if;
  if t.respuesta_estado = 'activa' and t.respuesta = 'zernio' and p ?| array['respuesta', 'textos', 'lead_url'] then
    raise exception 'La respuesta ya está activa en Zernio. Se cambia desde Zernio.';
  end if;
  update public.content_trials set
    video_path = case when p ? 'video_path' then p ->> 'video_path' else video_path end,
    video_info = case when p ? 'video_info' then coalesce(nullif(p -> 'video_info', 'null'), '{}') else video_info end,
    portada_path = case when p ? 'portada_path' then p ->> 'portada_path' else portada_path end,
    portada_ms = coalesce((p ->> 'portada_ms')::integer, portada_ms),
    descripcion = coalesce(p ->> 'descripcion', descripcion),
    lead_nombre = coalesce(p ->> 'lead_nombre', lead_nombre),
    lead_url = case when p ? 'lead_url' then nullif(trim(p ->> 'lead_url'), '') else lead_url end,
    respuesta = coalesce(p ->> 'respuesta', respuesta),
    -- La de Zernio la arma el servidor: queda lista para cuando salga. La de ManyChat la marca una persona, y si
    -- cambia quién contesta, lo que se sabía de la otra ya no vale. «Activa» y «fallo» no se ponen desde acá.
    respuesta_estado = case
      when coalesce(p ->> 'respuesta', respuesta) = 'zernio' then case when respuesta = 'zernio' and respuesta_estado = 'activa' then 'activa' else 'lista' end
      when p ? 'respuesta' and p ->> 'respuesta' <> respuesta then 'falta'
      when p ->> 'respuesta_estado' in ('falta', 'lista') then p ->> 'respuesta_estado' else respuesta_estado end,
    respuesta_error = null,
    respuesta_intentos = 0,
    textos = case when p ? 'textos' then textos || (p -> 'textos') else textos end,
    -- El criterio era para el otro video: con uno nuevo hay que mirarlo de vuelta.
    criterio = case when p ? 'video_path' and p ->> 'video_path' is distinct from video_path then null else criterio end,
    aprobado_en = case when p ? 'video_path' and p ->> 'video_path' is distinct from video_path then null else aprobado_en end
  where piece_id = p_piece;
end;
$$;

/** Una persona la pone en la cola para esa hora (o para ahora). Vale aunque no haya pasado el criterio. */
create function public.trial_programar(p_piece uuid, p_cuando timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.content_trials;
begin
  perform private.trial_admin();
  select * into t from public.content_trials where piece_id = p_piece for update;
  if not found or t.video_path is null then raise exception 'Falta el video.'; end if;
  if trim(t.descripcion) = '' then raise exception 'Falta la descripción.'; end if;
  if t.subida not in ('pendiente', 'fallo') then raise exception 'Ya se mandó a Instagram: no se puede volver a programar.'; end if;
  if p_cuando is not null and p_cuando < now() - interval '5 minutes' then raise exception 'Esa hora ya pasó.'; end if;
  -- Falló de verdad (Zernio lo confirmó): el próximo intento es una subida nueva.
  update public.content_trials set aprobado_en = now(), aprobado_por = auth.uid(), subida = 'pendiente', subida_error = null,
    subida_clave = null, subida_cuerpo = null, post_id = null, intentos = 0 where piece_id = p_piece;
  update public.content_pieces set publish_at = coalesce(p_cuando, now()), status = 'programado' where id = p_piece;
end;
$$;

/** Cuando no se supo si salió (se cortó la conexión y Zernio no contestó), lo resuelve quien lo mira en Instagram. */
create function public.trial_resolver(p_piece uuid, p_salio boolean, p_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.trial_admin();
  if not exists (select 1 from public.content_trials where piece_id = p_piece and subida = 'revisar') then raise exception 'Esa pieza no tiene nada para resolver.'; end if;
  perform public.trial_avance(p_piece, case when p_salio
    then jsonb_build_object('subida', 'subida', 'subida_error', null) || case when nullif(trim(p_url), '') is null then '{}'::jsonb else jsonb_build_object('url', trim(p_url)) end
    else jsonb_build_object('subida', 'fallo', 'subida_error', 'No salió en Instagram.') end);
end;
$$;

create function public.trial_configurar(p jsonb)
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

/** El tema de un día. La usa el equipo desde el admin y el proceso diario desde la base. */
create function public.trial_tema(p_dia date, p_tema text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then perform private.trial_admin(); end if;
  insert into public.trial_dias (dia, tema) values (p_dia, trim(p_tema))
    on conflict (dia) do update set tema = excluded.tema, updated_at = now();
end;
$$;

create function private.trial_hoy() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

/**
 * Toma UNA pieza para subir y la deja en «subiendo», o no devuelve nada. Es el único camino a Instagram:
 * dos llamadas a la vez no pueden tomar la misma. Con p_piece, la que pidió una persona; sin él, la próxima de la cola.
 */
create function public.trial_tomar(p_piece uuid default null)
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

/** Lo que le fue pasando a una subida o a su respuesta. Solo la llama el servidor. */
create function public.trial_avance(p_piece uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.content_trials;
begin
  update public.content_trials set
    subida = coalesce(p ->> 'subida', subida),
    subida_cuerpo = case when p ? 'subida_cuerpo' then nullif(p -> 'subida_cuerpo', 'null') else subida_cuerpo end,
    subida_error = case when p ? 'subida_error' then left(p ->> 'subida_error', 400) else subida_error end,
    subida_en = case when p ->> 'subida' = 'subida' then coalesce(subida_en, (p ->> 'subida_en')::timestamptz, now()) else subida_en end,
    post_id = coalesce(p ->> 'post_id', post_id),
    red_id = coalesce(p ->> 'red_id', red_id),
    respuesta_estado = coalesce(p ->> 'respuesta_estado', respuesta_estado),
    respuesta_id = coalesce(p ->> 'respuesta_id', respuesta_id),
    respuesta_clave = coalesce((p ->> 'respuesta_clave')::uuid, respuesta_clave),
    respuesta_error = case when p ? 'respuesta_error' then left(p ->> 'respuesta_error', 400) else respuesta_error end,
    respuesta_intentos = coalesce((p ->> 'respuesta_intentos')::integer, respuesta_intentos)
  where piece_id = p_piece returning * into t;
  if not found then return; end if;
  if p ->> 'subida' = 'subida' then
    update public.content_pieces set status = 'publicado', publish_at = t.subida_en, url = coalesce(p ->> 'url', url) where id = p_piece;
    -- El último del día cierra el día: ahí se pregunta el tema del siguiente.
    if t.dia is not null and not exists (
      select 1 from public.content_trials x join public.content_pieces cp on cp.id = x.piece_id where x.dia = t.dia and x.subida <> 'subida' and cp.status <> 'descartado') then
      insert into public.trial_dias (dia, completo_en) values (t.dia, now()) on conflict (dia) do update set completo_en = coalesce(public.trial_dias.completo_en, now()), updated_at = now();
    end if;
  elsif p ->> 'subida' = 'fallo' then
    -- Una que falló no se reintenta sola: la vuelve a programar una persona.
    update public.content_trials set aprobado_en = null where piece_id = p_piece;
  end if;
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

/** ¿Hay algo para hacer? Así el reloj no llama a la función cada 5 minutos para nada. */
create function private.trial_hay_trabajo()
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.content_trials where subida = 'subiendo')
    or exists (select 1 from public.content_trials t where t.subida = 'subida' and t.respuesta = 'zernio' and t.respuesta_estado = 'lista' and t.respuesta_intentos < 6)
    or exists (select 1 from public.content_trials t join public.content_pieces cp on cp.id = t.piece_id
      where t.subida = 'pendiente' and cp.status = 'programado' and cp.publish_at <= now() and cp.publish_at > now() - interval '6 hours'
        and (t.aprobado_en is not null or ((select auto from public.trial_config) and (t.criterio ->> 'paso')::boolean is true)));
$$;

-- content_mover: igual que antes, y además sabe de trial reels.
create or replace function public.content_mover(p_piece uuid, p_step text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_status text;
  v_actual text;
  v_trial public.content_trials;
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
  select * into v_trial from public.content_trials where piece_id = p_piece;
  if found then
    if v_trial.subida in ('subiendo', 'revisar') then raise exception 'Se está subiendo a Instagram: esperá a que termine.'; end if;
    if p_step = 'programado' then
      if v_actual <> 'programado' then perform public.trial_programar(p_piece, (select publish_at from public.content_pieces where id = p_piece)); end if;
      return;
    end if;
  end if;
  -- El paso fino se guarda primero, así el registro anota un solo cambio.
  if v_status = 'idea' then
    insert into public.content_pipeline (piece_id, step) values (p_piece, p_step)
      on conflict (piece_id) do update set step = excluded.step;
    if v_actual <> 'idea' then update public.content_pieces set status = 'idea' where id = p_piece; end if;
  elsif not (p_step = 'edicion' and v_actual = 'editado') then
    update public.content_pieces set status = v_status where id = p_piece;
  end if;
end;
$$;

/**
 * Pase lo que pase con el estado (desde la ficha, la lista o Poppy Genesis), una pieza que se está subiendo no se
 * mueve ni se borra, y la que sale de «Programado» pierde el sí que tenía.
 */
create function private.trial_cuidar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_subida text;
begin
  select subida into v_subida from public.content_trials where piece_id = old.id;
  if v_subida is null then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if v_subida in ('subiendo', 'revisar') then raise exception 'Se está subiendo a Instagram: esperá a que termine.'; end if;
    return old;
  end if;
  if new.status is distinct from old.status then
    if v_subida in ('subiendo', 'revisar') and new.status <> 'publicado' then raise exception 'Se está subiendo a Instagram: esperá a que termine.'; end if;
    if old.status = 'programado' and new.status <> 'publicado' then update public.content_trials set aprobado_en = null, aprobado_por = null where piece_id = old.id; end if;
  end if;
  return new;
end;
$$;
create trigger content_pieces_trial before update of status or delete on public.content_pieces for each row execute function private.trial_cuidar();

-- ---------- 5. La carga diaria ----------
create table private.trial_permisos (huella bytea primary key, dia date not null, vence timestamptz not null);
/** Permiso para cargar los reels de un día: vence en 2 horas y se gasta al terminar la carga. Solo desde la base. */
create function private.trial_permiso_nuevo(p_dia date)
returns text language plpgsql set search_path = '' as $$
declare
  v text := 'tr_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if p_dia < private.trial_hoy() or p_dia > private.trial_hoy() + 7 then raise exception 'El día tiene que ser de hoy a 7 días.'; end if;
  delete from private.trial_permisos where vence < now();
  insert into private.trial_permisos values (sha256(convert_to(v, 'UTF8')), p_dia, now() + interval '2 hours');
  return v;
end;
$$;
create function public.trial_permiso_dia(p_permiso text)
returns date language sql stable security definer set search_path = '' as $$
  select dia from private.trial_permisos where huella = sha256(convert_to(coalesce(p_permiso, ''), 'UTF8')) and vence > now();
$$;

/**
 * Carga (o corrige) los trial reels de un día. Se puede repetir: cada pieza es día + orden, y la que ya se mandó no se toca.
 * {tema, funnel, reels: [{orden, titulo, video_path, video_info, portada_path, portada_ms, descripcion, palabra, hora, guion, lead_nombre, lead_url, respuesta, textos, criterio}]}
 */
create function public.trial_cargar(p_permiso text, p jsonb)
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

-- ---------- Permisos ----------
alter table public.trial_config enable row level security;
alter table public.trial_dias enable row level security;
alter table public.content_trials enable row level security;
create policy "trial_config: el admin lee" on public.trial_config for select to authenticated using ((select private.is_superadmin()));
create policy "trial_dias: el admin lee" on public.trial_dias for select to authenticated using ((select private.is_superadmin()));
create policy "content_trials: el admin lee" on public.content_trials for select to authenticated using ((select private.is_superadmin()));
revoke all on public.trial_config, public.trial_dias, public.content_trials from anon, authenticated;
grant select on public.trial_config, public.trial_dias, public.content_trials to authenticated, service_role;
revoke all on private.trial_permisos from public, anon, authenticated;

revoke execute on function private.trial_falta(public.content_trials, text), private.trial_hoy(), private.trial_hay_trabajo(), private.trial_cuidar(), private.trial_permiso_nuevo(date) from public, anon, authenticated;
revoke execute on function private.trial_admin() from public, anon;
revoke execute on function public.trial_guardar(uuid, jsonb), public.trial_programar(uuid, timestamptz), public.trial_resolver(uuid, boolean, text), public.trial_configurar(jsonb), public.trial_tema(date, text), public.trial_dia_estado(date) from public, anon;
grant execute on function public.trial_guardar(uuid, jsonb), public.trial_programar(uuid, timestamptz), public.trial_resolver(uuid, boolean, text), public.trial_configurar(jsonb), public.trial_tema(date, text), public.trial_dia_estado(date) to authenticated;
revoke execute on function public.trial_tomar(uuid), public.trial_avance(uuid, jsonb), public.trial_permiso_dia(text), public.trial_cargar(text, jsonb) from public, anon, authenticated;
grant execute on function public.trial_tomar(uuid), public.trial_avance(uuid, jsonb), public.trial_permiso_dia(text), public.trial_cargar(text, jsonb) to service_role;

-- ---------- Archivos ----------
-- Los videos son privados: la función le pasa a Zernio una copia al subir. El lead magnet lo abre quien reciba el link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('trial-reels', 'trial-reels', false, 52428800, array['video/mp4', 'image/jpeg', 'image/png']),
  ('lead-magnets', 'lead-magnets', true, 52428800, array['application/pdf'])
on conflict (id) do nothing;
create policy "trial-reels: solo admin" on storage.objects for all to authenticated
  using (bucket_id in ('trial-reels', 'lead-magnets') and (select private.is_superadmin())) with check (bucket_id in ('trial-reels', 'lead-magnets') and (select private.is_superadmin()));
