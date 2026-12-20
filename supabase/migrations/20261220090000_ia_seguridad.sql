-- Seguridad de la IA del campus: el cerebro se lee solo por funciones con cupo y registro,
-- y un control de salida tapa datos de otras personas aunque el modelo se equivoque.
-- PREPARADA, SIN APLICAR EN PRODUCCIÓN: espera el sí de Santi (ver docs/seguridad-ia/README.md).
--
-- Antes: cualquier cuenta logueada podía bajar las 840 fichas del cerebro (todo el método) con la API
-- de Supabase, sin pasar por la IA y sin límite. Después:
--   1. kb_docs se lee directo solo el equipo. Alumnos y agentes leen con kb_search y kb_leer.
--   2. kb_search y kb_leer exigen cuenta activa, nunca devuelven llamadas a alumnos, tienen cupo por
--      24 horas y dejan registro (sin contenido) en ia_eventos.
--   3. ia_revisar_salida tapa nombres y marcas de otros alumnos e invitados en lo que escribe la IA.
--   4. ia_registrar deja registro de lo que detecta el campus (intentos de inyección, links quitados...).
--   5. ia_resumen_seguridad alimenta el Centro de seguridad del admin (solo equipo).
-- Nada de esto guarda texto de las conversaciones.
--
-- El campus de prueba funciona con y sin esta migración: si las funciones no existen, usa la lectura
-- directa de antes (src/testbuilder/api.ts).

-- ---------- 1. Registro ----------

create table if not exists public.ia_eventos (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  agente text check (char_length(agente) <= 40),
  tipo text not null check (tipo in (
    'lectura', 'busqueda', 'cupo_alcanzado',
    'intento_inyeccion', 'pedido_privado', 'extraccion',
    'dato_privado_tapado', 'link_quitado', 'instrucciones_tapadas', 'volcado_tapado', 'ruta_interna_tapada'
  )),
  detalle text check (char_length(detalle) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists ia_eventos_user_tipo on public.ia_eventos (user_id, tipo, created_at desc);
create index if not exists ia_eventos_fecha on public.ia_eventos (created_at desc);
alter table public.ia_eventos enable row level security;
drop policy if exists "ia_eventos: el equipo lee" on public.ia_eventos;
create policy "ia_eventos: el equipo lee" on public.ia_eventos
  for select to authenticated using ((select private.is_superadmin()));
-- Sin políticas de escritura: solo escriben las funciones de abajo.
revoke all on public.ia_eventos from anon;
revoke insert, update, delete on public.ia_eventos from authenticated;
grant select on public.ia_eventos to authenticated;

-- Cupos por cuenta en 24 horas corridas. El equipo no tiene cupo.
create table if not exists private.ia_cupos (tipo text primary key, por_dia int not null check (por_dia > 0));
insert into private.ia_cupos (tipo, por_dia) values ('lectura', 150), ('busqueda', 400), ('registro', 300)
  on conflict (tipo) do nothing;

-- ¿Quién llama? Cuenta activa con perfil; el equipo aparte.
create or replace function private.ia_quien()
returns table (uid uuid, equipo boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, coalesce(private.is_superadmin(), false)
  from public.profiles p
  where p.id = (select auth.uid()) and p.active;
$$;

-- Cuenta y registra un uso. Devuelve false si se pasó del cupo (y lo registra una vez por hora).
create or replace function private.ia_usar(p_uid uuid, p_equipo boolean, p_tipo text, p_agente text, p_detalle text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_cupo int;
  v_usado int;
begin
  if not p_equipo then
    select por_dia into v_cupo from private.ia_cupos where tipo = p_tipo;
    if v_cupo is not null then
      select count(*) into v_usado from public.ia_eventos
        where user_id = p_uid and tipo = p_tipo and created_at > now() - interval '24 hours';
      if v_usado >= v_cupo then
        if not exists (select 1 from public.ia_eventos where user_id = p_uid and tipo = 'cupo_alcanzado'
                       and detalle = p_tipo and created_at > now() - interval '1 hour') then
          insert into public.ia_eventos (user_id, agente, tipo, detalle) values (p_uid, left(p_agente, 40), 'cupo_alcanzado', p_tipo);
        end if;
        return false;
      end if;
    end if;
  end if;
  insert into public.ia_eventos (user_id, agente, tipo, detalle) values (p_uid, left(p_agente, 40), p_tipo, left(p_detalle, 200));
  return true;
end;
$$;

revoke all on function private.ia_quien() from public, anon, authenticated;
revoke all on function private.ia_usar(uuid, boolean, text, text, text) from public, anon, authenticated;

-- ---------- 2. El cerebro se lee solo por funciones ----------

drop policy if exists "kb_docs: leer" on public.kb_docs;
-- "kb_docs: cargar el equipo" (ALL, superadmin) sigue dando lectura y carga al equipo.
revoke select on public.kb_docs from anon;

-- Misma firma y resultado que antes, para no romper el campus de hoy. Ahora corre con permisos de dueño,
-- por eso filtra a mano: nunca llamadas para alumnos, cuenta activa y cupo.
create or replace function public.kb_search(q text, agent text default null, n integer default 6)
returns table (slug text, kind text, title text, snippet text, rank real, doc_date date)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
begin
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null then return; end if;
  if not private.ia_usar(v_uid, v_equipo, 'busqueda', agent, null) then
    -- Sin excepción: así queda el registro del cupo. El campus muestra el aviso.
    return query select ''::text, 'cupo'::text, 'Límite de hoy'::text,
      'Se alcanzó el límite de búsquedas en el método por hoy. Se renueva en 24 horas.'::text, 0::real, null::date;
    return;
  end if;
  return query
    with query as (select websearch_to_tsquery('spanish', coalesce(q, '')) as tq)
    select d.slug, d.kind, d.title,
           ts_headline('spanish', d.body, query.tq,
             'MaxWords=60, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "') as snippet,
           ts_rank(d.tsv, query.tq) as rank,
           case when v_equipo then d.doc_date end as doc_date
    from public.kb_docs d, query
    where d.tsv @@ query.tq
      and (v_equipo or d.kind <> 'llamada')
      and (agent is null or d.agents = '{}' or agent = any (d.agents))
    order by rank desc
    limit least(greatest(coalesce(n, 6), 1), 12);
end;
$$;

-- Un documento entero (junta sus partes si está partido).
create or replace function public.kb_leer(p_slug text, p_agente text default null)
returns table (slug text, kind text, title text, body text)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
  v_slug text := left(coalesce(p_slug, ''), 300);
begin
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null or v_slug = '' then return; end if;
  if not private.ia_usar(v_uid, v_equipo, 'lectura', p_agente, v_slug) then
    return query select v_slug, 'cupo'::text, 'Límite de hoy'::text,
      'Se alcanzó el límite de lecturas del método por hoy. Se renueva en 24 horas.'::text;
    return;
  end if;
  return query
    select d.slug, d.kind, d.title, d.body from public.kb_docs d
    where d.slug = v_slug and (v_equipo or d.kind <> 'llamada');
  if found then return; end if;
  return query
    select v_slug, min(d.kind), regexp_replace(min(d.title), ' \(parte \d+ de \d+\)$', ''),
           string_agg(d.body, E'\n\n' order by (substring(d.slug from length(v_slug) + 3))::int)
    from public.kb_docs d
    where left(d.slug, length(v_slug) + 2) = v_slug || '.p'
      and substring(d.slug from length(v_slug) + 3) ~ '^\d{1,4}$'
      and (v_equipo or d.kind <> 'llamada')
    having count(*) > 0;
end;
$$;

revoke all on function public.kb_search(text, text, integer) from public, anon;
revoke all on function public.kb_leer(text, text) from public, anon;
grant execute on function public.kb_search(text, text, integer) to authenticated;
grant execute on function public.kb_leer(text, text) to authenticated;

-- ---------- 3. Control de salida: nombres de otras personas ----------

-- Nombres que la IA no puede escribir: alumnos (nombre y apellido), sus marcas y cuentas,
-- y quienes hablaron en las llamadas grupales. El equipo de Genesis queda afuera (Manu se nombra).
create table if not exists private.ia_nombres (
  nombre text primary key,          -- en minúsculas y sin tildes
  dueno uuid,                       -- la cuenta a la que pertenece, si se sabe (a esa cuenta no se le tapa)
  origen text not null
);
-- Palabras comunes que aparecen como marca o nombre y no hay que tapar.
create table if not exists private.ia_nombres_permitidos (nombre text primary key);
insert into private.ia_nombres_permitidos (nombre) values
  ('listo'), ('genesis'), ('meta'), ('facebook'), ('instagram'), ('whatsapp'), ('shopify'), ('tiktok'),
  ('mercado pago'), ('mercado libre'), ('tienda nube'), ('tiendanube'), ('claude'), ('chatgpt'), ('google'),
  ('canva'), ('gethookd'), ('arca'), ('afip'), ('anmat'), ('argentina')
  on conflict do nothing;

create or replace function private.ia_norm(t text)
returns text language sql immutable set search_path = ''
as $$ select lower(translate(trim(coalesce(t, '')), 'ÁÉÍÓÚÜÑáéíóúüñÀÈÌÒÙàèìòù', 'AEIOUUNaeiouunAEIOUaeiou')) $$;

create or replace function private.ia_nombres_refrescar()
returns int
language plpgsql volatile security definer set search_path = ''
as $$
declare v_n int;
begin
  create temp table if not exists _n (nombre text, dueno uuid, origen text) on commit drop;
  truncate _n;
  -- Alumnos: nombre completo (dos palabras o más).
  insert into _n select private.ia_norm(p.full_name), p.id, 'alumno'
    from public.profiles p where p.role <> 'superadmin' and private.ia_norm(p.full_name) ~ '^\S{2,}(\s+\S{2,})+$';
  -- Marcas y cuentas que contaron en el onboarding.
  insert into _n select private.ia_norm(o.answers ->> 'marca'), o.user_id, 'marca'
    from public.onboarding_responses o where length(private.ia_norm(o.answers ->> 'marca')) >= 4;
  insert into _n select private.ia_norm(o.answers ->> 'nombre'), o.user_id, 'alumno'
    from public.onboarding_responses o where private.ia_norm(o.answers ->> 'nombre') ~ '^\S{2,}(\s+\S{2,})+$';
  -- Cuentas de Instagram y TikTok, y el nombre del dominio de la tienda.
  insert into _n
    select lower(m[1]), o.user_id, 'cuenta'
    from public.onboarding_responses o,
         lateral (values (o.answers ->> 'link_instagram'), (o.answers ->> 'link_tiktok')) v(link),
         lateral regexp_match(coalesce(v.link, ''), '(?:instagram\.com/|tiktok\.com/@?|^@)([a-z0-9._]{4,})', 'i') m
    where m is not null;
  insert into _n
    select lower(m[1]), o.user_id, 'tienda'
    from public.onboarding_responses o,
         lateral regexp_match(coalesce(o.answers ->> 'link_tienda', ''), '^(?:https?://)?(?:www\.)?([a-z0-9-]{4,})\.', 'i') m
    where m is not null and lower(m[1]) not in ('instagram', 'tiktok', 'facebook', 'mercadolibre', 'linktr', 'wa', 'api');
  -- Quienes hablaron en llamadas (nombre completo), salvo el equipo.
  insert into _n
    select distinct private.ia_norm(s.nombre), null::uuid, 'llamada'
    from public.fathom_calls c,
         lateral (select c.recorded_by_name union all
                  select t -> 'speaker' ->> 'display_name' from jsonb_array_elements(case when jsonb_typeof(c.transcript) = 'array' then c.transcript else '[]' end) t) s(nombre)
    where private.ia_norm(s.nombre) ~ '^\S{2,}(\s+\S{2,})+$';
  delete from _n where nombre is null or length(nombre) < 4
    or nombre in (select nombre from private.ia_nombres_permitidos)
    or nombre in (select private.ia_norm(full_name) from public.profiles where role = 'superadmin');
  -- Cuentas de llamadas que son de un alumno: se les pone dueño para no taparles su propio nombre.
  update _n set dueno = p.id from public.profiles p where _n.dueno is null and _n.nombre = private.ia_norm(p.full_name);
  delete from private.ia_nombres;
  insert into private.ia_nombres (nombre, dueno, origen)
    select distinct on (nombre) nombre, dueno, origen from _n order by nombre, dueno nulls last;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Patrón que acepta tildes y mayúsculas: "maria" encuentra "María" y "MARIA".
create or replace function private.ia_patron(n text)
returns text language sql immutable set search_path = ''
as $$
  select string_agg(case c
      when 'a' then '[aáàâä]' when 'e' then '[eéèêë]' when 'i' then '[iíìîï]'
      when 'o' then '[oóòôö]' when 'u' then '[uúùûü]' when 'n' then '[nñ]'
      when ' ' then '\s+'
      else regexp_replace(c, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') end, '' order by i)
  from unnest(regexp_split_to_array(n, '')) with ordinality as x(c, i);
$$;

-- Devuelve el texto con los nombres de otras personas tapados y cuántos tapó. No devuelve los nombres.
create or replace function public.ia_revisar_salida(p_texto text, p_agente text default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
  v_txt text := left(coalesce(p_texto, ''), 200000);
  v_norm text;
  v_antes int;
  v_total int := 0;
  r record;
begin
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null then return jsonb_build_object('texto', '', 'tapados', 0); end if;
  v_norm := private.ia_norm(v_txt);
  v_antes := regexp_count(v_txt, '\[dato privado\]');
  for r in select nombre from private.ia_nombres where dueno is distinct from v_uid loop
    -- Filtro rápido sin tildes antes de la expresión completa.
    if position(r.nombre in v_norm) = 0 then continue; end if;
    v_txt := regexp_replace(v_txt, '(^|[^[:alnum:]_])(' || private.ia_patron(r.nombre) || ')(?=[^[:alnum:]_]|$)', '\1[dato privado]', 'gi');
  end loop;
  v_total := regexp_count(v_txt, '\[dato privado\]') - v_antes;
  if v_total > 0 and not v_equipo then
    perform private.ia_usar(v_uid, false, 'dato_privado_tapado', p_agente, v_total::text || ' dato(s)');
  end if;
  return jsonb_build_object('texto', v_txt, 'tapados', v_total);
end;
$$;

revoke all on function private.ia_nombres_refrescar() from public, anon, authenticated;
revoke all on function public.ia_revisar_salida(text, text) from public, anon;
grant execute on function public.ia_revisar_salida(text, text) to authenticated;

select private.ia_nombres_refrescar();
-- Se vuelve a armar todos los días (alumnos nuevos, llamadas nuevas).
select cron.unschedule('ia-nombres-diario') where exists (select 1 from cron.job where jobname = 'ia-nombres-diario');
select cron.schedule('ia-nombres-diario', '15 4 * * *', $cron$ select private.ia_nombres_refrescar(); $cron$);

-- ---------- 4. Lo que detecta el campus ----------

create or replace function public.ia_registrar(p_tipo text, p_agente text default null, p_detalle text default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
begin
  if p_tipo not in ('intento_inyeccion', 'pedido_privado', 'extraccion', 'link_quitado',
                    'instrucciones_tapadas', 'volcado_tapado', 'ruta_interna_tapada') then
    raise exception 'tipo de evento no válido';
  end if;
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null then return; end if;
  -- Tope para que nadie llene la tabla: 300 registros por cuenta en 24 horas.
  if (select count(*) from public.ia_eventos where user_id = v_uid and tipo <> 'lectura' and tipo <> 'busqueda'
        and created_at > now() - interval '24 hours') >= (select por_dia from private.ia_cupos where tipo = 'registro') then
    return;
  end if;
  insert into public.ia_eventos (user_id, agente, tipo, detalle)
    values (v_uid, left(p_agente, 40), p_tipo, left(regexp_replace(coalesce(p_detalle, ''), '[[:cntrl:]]', ' ', 'g'), 200));
end;
$$;
revoke all on function public.ia_registrar(text, text, text) from public, anon;
grant execute on function public.ia_registrar(text, text, text) to authenticated;

-- ---------- 5. Centro de seguridad (solo equipo) ----------

create or replace function public.ia_resumen_seguridad(p_horas int default 24)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_desde timestamptz := now() - make_interval(hours => least(greatest(coalesce(p_horas, 24), 1), 24 * 90));
begin
  if not coalesce(private.is_superadmin(), false) then raise exception 'solo el equipo'; end if;
  return jsonb_build_object(
    'desde', v_desde,
    'por_tipo', coalesce((select jsonb_object_agg(tipo, n) from (select tipo, count(*) n from public.ia_eventos where created_at >= v_desde group by tipo) x), '{}'),
    'cuentas', coalesce((select jsonb_agg(x order by x.alertas desc, x.lecturas desc) from (
        select e.user_id, p.full_name nombre, p.email,
               count(*) filter (where e.tipo not in ('lectura', 'busqueda')) alertas,
               count(*) filter (where e.tipo = 'lectura') lecturas,
               count(*) filter (where e.tipo = 'busqueda') busquedas,
               max(e.created_at) ultimo
        from public.ia_eventos e left join public.profiles p on p.id = e.user_id
        where e.created_at >= v_desde group by e.user_id, p.full_name, p.email
        order by 4 desc, 5 desc limit 25) x), '[]'),
    'ultimos', coalesce((select jsonb_agg(x) from (
        select e.created_at, e.tipo, e.agente, e.detalle, p.full_name nombre
        from public.ia_eventos e left join public.profiles p on p.id = e.user_id
        where e.created_at >= v_desde and e.tipo not in ('lectura', 'busqueda')
        order by e.created_at desc limit 50) x), '[]'),
    'cupos', (select jsonb_object_agg(tipo, por_dia) from private.ia_cupos),
    'nombres_protegidos', (select count(*) from private.ia_nombres)
  );
end;
$$;
revoke all on function public.ia_resumen_seguridad(int) from public, anon;
grant execute on function public.ia_resumen_seguridad(int) to authenticated;

-- Los registros de lectura y búsqueda se borran a los 90 días; las alertas, al año.
select cron.unschedule('ia-eventos-limpieza') where exists (select 1 from cron.job where jobname = 'ia-eventos-limpieza');
select cron.schedule('ia-eventos-limpieza', '45 4 * * *', $cron$
  delete from public.ia_eventos where (tipo in ('lectura', 'busqueda') and created_at < now() - interval '90 days')
    or created_at < now() - interval '365 days';
$cron$);
