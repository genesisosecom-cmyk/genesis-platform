-- WhatsApp: la lectura de la IA, igual que en Dm Instagram.
-- Cada chat se analiza contra el script que valía cuando se habló: temperatura, resumen, en qué paso se cayó.
-- Los lunes se arma el resumen de la semana. Las lecturas las ven solo los admins; el script lo lee todo el equipo de chats.

-- ---------- 1. Los ajustes ----------
alter table public.wa_config
  add column analisis_auto boolean not null default false,
  add column analisis_por_dia integer not null default 30 check (analisis_por_dia between 1 and 200);

create or replace function public.wa_configurar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_exigir(true);
  update public.wa_config set
    hora_desde = coalesce((p ->> 'hora_desde')::time, hora_desde), hora_hasta = coalesce((p ->> 'hora_hasta')::time, hora_hasta),
    meta_minutos = coalesce((p ->> 'meta_minutos')::integer, meta_minutos),
    agenda_links = case when p ? 'agenda_links' then array(select trim(x) from jsonb_array_elements_text(p -> 'agenda_links') x where length(trim(x)) > 3) else agenda_links end,
    analisis_auto = coalesce((p ->> 'analisis_auto')::boolean, analisis_auto), analisis_por_dia = coalesce((p ->> 'analisis_por_dia')::integer, analisis_por_dia),
    updated_at = now()
  where id;   -- PostgREST frena los update sin where
  -- Con otros links, la etapa "Link enviado" se recalcula.
  if p ? 'agenda_links' then perform private.wa_recalcular(id) from public.wa_conversaciones where link_enviado_en is null and ultimo_en > now() - interval '30 days'; end if;
end;
$$;

-- ---------- 2. El script ----------
create table public.wa_scripts (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (trim(nombre) <> ''),
  vigente_desde timestamptz not null unique,        -- hasta que empieza la versión siguiente
  -- [{id, titulo, texto, objetivo, obligatorio}] en orden
  pasos jsonb not null check (jsonb_typeof(pasos) = 'array' and jsonb_array_length(pasos) between 1 and 25),
  reglas text not null default '' check (length(reglas) <= 4000),
  que_cambio text not null default '',
  creado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function private.wa_script_de(p_en timestamptz)
returns uuid language sql stable set search_path = '' as $$ select id from public.wa_scripts where vigente_desde <= p_en order by vigente_desde desc limit 1 $$;

-- ---------- 3. Análisis con IA ----------
create table public.wa_analisis (
  conversacion_id text primary key references public.wa_conversaciones (id) on delete cascade,
  script_id uuid references public.wa_scripts (id) on delete restrict,   -- el que valía cuando se habló. Null = no había ninguno
  estado text not null default 'pendiente' check (estado in ('pendiente', 'analizando', 'listo', 'error')),
  hasta timestamptz,                                -- el último mensaje que miró
  puntaje integer check (puntaje between 0 and 100),   -- null sin script
  temperatura text check (temperatura in ('caliente', 'tibio', 'frio')),
  cayo_en text,                                     -- id del paso donde dejó de contestar
  resultado jsonb,
  error text,
  modelo text,
  uso jsonb,
  pedido_en timestamptz not null default now(),
  analizado_en timestamptz
);
create index wa_analisis_script_idx on public.wa_analisis (script_id);
create table public.wa_resumenes (
  semana date primary key,                          -- el lunes
  estado text not null default 'pendiente' check (estado in ('pendiente', 'armando', 'listo', 'error')),
  chats integer not null default 0,
  resultado jsonb,
  error text,
  modelo text,
  uso jsonb,
  updated_at timestamptz not null default now()
);

/** Guarda una versión. Una que ya se usó para analizar no se pisa: se carga otra con su fecha. */
create function public.wa_script_guardar(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_desde timestamptz := coalesce((p ->> 'vigente_desde')::timestamptz, now());
  v_pasos jsonb;
begin
  perform private.wa_exigir(true);
  select jsonb_agg(jsonb_build_object('id', coalesce(nullif(x ->> 'id', ''), 'p' || n), 'titulo', left(trim(x ->> 'titulo'), 120), 'texto', left(coalesce(x ->> 'texto', ''), 2000),
    'objetivo', left(coalesce(x ->> 'objetivo', ''), 600), 'obligatorio', coalesce((x ->> 'obligatorio')::boolean, true)) order by n)
    into v_pasos from jsonb_array_elements(p -> 'pasos') with ordinality t(x, n) where trim(coalesce(x ->> 'titulo', '')) <> '';
  if v_pasos is null then raise exception 'El script necesita al menos un paso con nombre.'; end if;
  if (select count(distinct x ->> 'id') from jsonb_array_elements(v_pasos) x) <> jsonb_array_length(v_pasos) then raise exception 'Hay dos pasos con el mismo identificador.'; end if;
  if exists (select 1 from public.wa_scripts where vigente_desde = v_desde and id is distinct from v_id) then raise exception 'Ya hay una versión que empieza en ese momento.'; end if;
  if v_id is null then
    insert into public.wa_scripts (nombre, vigente_desde, pasos, reglas, que_cambio, creado_por)
      values (trim(p ->> 'nombre'), v_desde, v_pasos, coalesce(p ->> 'reglas', ''), coalesce(p ->> 'que_cambio', ''), private.actor_name()) returning id into v_id;
  else
    if exists (select 1 from public.wa_analisis where script_id = v_id and estado = 'listo') then raise exception 'Con esta versión ya se analizaron chats. Guardala como versión nueva, así se pueden comparar.'; end if;
    update public.wa_scripts set nombre = trim(p ->> 'nombre'), vigente_desde = v_desde, pasos = v_pasos, reglas = coalesce(p ->> 'reglas', ''), que_cambio = coalesce(p ->> 'que_cambio', ''), updated_at = now() where id = v_id;
    if not found then raise exception 'Esa versión ya no está.'; end if;
  end if;
  return v_id;
end;
$$;
create function public.wa_script_borrar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_exigir(true);
  if exists (select 1 from public.wa_analisis where script_id = p_id) then raise exception 'Con esta versión ya se analizaron chats: no se puede borrar.'; end if;
  delete from public.wa_scripts where id = p_id;
end;
$$;

/** Toma chats para analizar: uno que pidió una persona, o los que quedaron quietos hace 12 horas, hasta el tope del día. Los grupos no. */
create function public.wa_analisis_tomar(p_conv text default null, p_max integer default 1)
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  c public.wa_config;
  v_hoy integer;
begin
  perform pg_advisory_xact_lock(hashtext('wa_analisis_tomar'));
  select * into c from public.wa_config;
  if p_conv is null then
    if not c.analisis_auto then return; end if;
    select count(*) into v_hoy from public.wa_analisis where coalesce(analizado_en, pedido_en) >= date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' and estado <> 'pendiente';
    p_max := least(p_max, c.analisis_por_dia - v_hoy);
    if p_max <= 0 then return; end if;
  end if;
  return query
  insert into public.wa_analisis as a (conversacion_id, script_id, estado, pedido_en)
  select d.id, private.wa_script_de(d.primer_humano_en), 'analizando', now()
  from public.wa_conversaciones d left join public.wa_analisis x on x.conversacion_id = d.id
  where d.primer_humano_en is not null and d.primer_lead_en is not null and not d.grupo
    and (p_conv is null or d.id = p_conv)
    and (x.estado is distinct from 'analizando' or x.pedido_en < now() - interval '10 minutes')
    and (p_conv is not null or (d.ultimo_en between now() - interval '14 days' and now() - interval '12 hours' and (x.hasta is null or x.hasta < d.ultimo_en)
      and (x.estado is distinct from 'error' or x.pedido_en < now() - interval '1 day')
      and (select count(*) from public.wa_mensajes m where m.conversacion_id = d.id and m.de = 'lead') >= 2))
  order by d.ultimo_en desc limit p_max
  on conflict (conversacion_id) do update set estado = 'analizando', script_id = excluded.script_id, pedido_en = now(), error = null
  returning a.conversacion_id;
end;
$$;

/** Cómo se cumplió cada versión del script, según el análisis de los chats que empezaron entre dos fechas. */
create function public.wa_script_metricas(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wa_exigir(true);
  return (
    with a as (
      select x.*, c.agendo_en is not null as agendo, c.link_enviado_en is not null as con_link from public.wa_analisis x join public.wa_conversaciones c on c.id = x.conversacion_id
      where x.estado = 'listo' and c.empezo_en >= p_desde::timestamp at time zone 'America/Argentina/Buenos_Aires' and c.empezo_en < (p_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
    ), p as (
      select a.script_id, s ->> 'id' as paso, count(*) filter (where s ->> 'estado' = 'hecho') as hechos, count(*) filter (where s ->> 'estado' = 'a_medias') as a_medias,
        count(*) filter (where s ->> 'estado' = 'salteado') as salteados, count(*) filter (where a.cayo_en = s ->> 'id') as cayeron, count(*) filter (where s ->> 'estado' <> 'no_llego') as llegaron
      from a cross join lateral jsonb_array_elements(coalesce(a.resultado -> 'pasos', '[]')) s group by 1, 2
    )
    select jsonb_build_object(
      'analizados', (select count(*) from a), 'sin_script', (select count(*) from a where script_id is null),
      'temperaturas', (select coalesce(jsonb_object_agg(temperatura, n), '{}') from (select temperatura, count(*) n from a where temperatura is not null group by 1) t),
      'versiones', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre, 'vigente_desde', s.vigente_desde, 'chats', v.chats, 'puntaje', v.puntaje, 'links', v.links, 'agendados', v.agendados,
          'pasos', (select jsonb_agg(jsonb_build_object('id', q ->> 'id', 'titulo', q ->> 'titulo', 'llegaron', coalesce(p.llegaron, 0), 'hechos', coalesce(p.hechos, 0), 'a_medias', coalesce(p.a_medias, 0), 'salteados', coalesce(p.salteados, 0), 'cayeron', coalesce(p.cayeron, 0)) order by n)
            from jsonb_array_elements(s.pasos) with ordinality t(q, n) left join p on p.script_id = s.id and p.paso = q ->> 'id')) order by s.vigente_desde desc), '[]')
        from public.wa_scripts s join (select script_id, count(*) chats, round(avg(puntaje)) puntaje, count(*) filter (where con_link) links, count(*) filter (where agendo) agendados from a where script_id is not null group by 1) v on v.script_id = s.id)
    ));
end;
$$;

-- ---------- 4. Vino de Instagram ----------
/** Los chats de Instagram de los mismos leads, que empezaron antes que el de WhatsApp. Sale del teléfono que el lead dejó en Leads. */
create function public.wa_desde_instagram(p_convs text[])
returns table (conversacion_id text, dm_id text, usuario text, empezo_en timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct on (w.id) w.id, d.id, d.usuario, d.empezo_en
  from public.wa_conversaciones w join public.dm_conversaciones d on d.lead_id = w.lead_id
  where w.id = any (p_convs) and w.lead_id is not null and private.dm_acceso()
    and d.empezo_en is not null and (w.empezo_en is null or d.empezo_en <= w.empezo_en)
  order by w.id, d.empezo_en
$$;

-- ---------- Permisos ----------
alter table public.wa_scripts enable row level security;
alter table public.wa_analisis enable row level security;
alter table public.wa_resumenes enable row level security;
revoke all on public.wa_scripts, public.wa_analisis, public.wa_resumenes from anon, authenticated;
grant select on public.wa_scripts, public.wa_analisis, public.wa_resumenes to authenticated;
create policy "wa_scripts: el equipo de chats lee" on public.wa_scripts for select to authenticated using ((select private.dm_acceso()));
create policy "wa_analisis: solo admin" on public.wa_analisis for select to authenticated using ((select private.is_superadmin()));
create policy "wa_resumenes: solo admin" on public.wa_resumenes for select to authenticated using ((select private.is_superadmin()));
revoke all on function private.wa_script_de(timestamptz) from public, anon, authenticated;
revoke all on function public.wa_script_guardar(jsonb), public.wa_script_borrar(uuid), public.wa_analisis_tomar(text, integer), public.wa_script_metricas(date, date), public.wa_desde_instagram(text[]) from public, anon, authenticated;
grant execute on function public.wa_analisis_tomar(text, integer), public.wa_script_metricas(date, date) to service_role;
grant execute on function public.wa_script_guardar(jsonb), public.wa_script_borrar(uuid), public.wa_script_metricas(date, date), public.wa_desde_instagram(text[]) to authenticated;
alter publication supabase_realtime add table public.wa_analisis;

-- ---------- El reloj de la semana ----------
-- Lunes 8:00 (Argentina): el resumen de la semana que terminó. Se aplica con la función whatsapp ya desplegada.
select cron.schedule('whatsapp-semana', '0 11 * * 1', $cron$
  select net.http_post(
    url := 'https://zanwrwysbmvgytfzymaz.supabase.co/functions/v1/whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select key from private.vsl_cron_key)),
    body := '{"action":"semana"}'::jsonb,
    timeout_milliseconds := 140000
  ) where private.wa_hay_trabajo() and (select analisis_auto from public.wa_config);
$cron$);
