-- El plan de USD 49 ('base') también lo controla la base, no solo la pantalla.
--
--   Test Builder (incluido en 'base'): sus agentes buscan y leen el método como siempre.
--   Genesis AI (plan completo): el material que es solo suyo y sus conversaciones nuevas piden plan 'pro',
--   cuenta de la mentoría (sin plan) o equipo.
--
-- Para esas otras cuentas no cambia nada: mismas funciones, misma firma, mismos cupos. El plan se lee en cada
-- pedido, así que al pasar de 49 a 78 se abre enseguida. Los anuncios los controla la Edge Function gethookd.

-- Los agentes del Test Builder (ids de src/testbuilder/agents.ts, todos menos 'genesis'). Si se suma uno, va acá.
create or replace function private.tb_agentes()
returns text[]
language sql immutable set search_path = ''
as $$
  select array['configuracion', 'buscador', 'validador', 'investigador', 'cotizacion', 'fiscal', 'oferta',
               'marca', 'tienda', 'meta', 'estratega', 'creativos', 'lanzador', 'analista'];
$$;
revoke all on function private.tb_agentes() from public, anon, authenticated;

-- ¿La cuenta logueada puede usar una función del plan completo? 'ai' = Genesis AI, 'ads' = anuncios y Brand Scraper.
-- Ahora también pide que la cuenta esté activa.
create or replace function public.can_use_feature(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_superadmin(), false)
    or (p_feature in ('ai', 'ads')
        and coalesce((select p.active and p.plan is distinct from 'base'
                      from public.profiles p where p.id = (select auth.uid())), false));
$$;
revoke execute on function public.can_use_feature(text) from public, anon;
grant execute on function public.can_use_feature(text) to authenticated;

-- ---------- Buscar en el método ----------
create or replace function public.kb_search(q text, agent text default null, n integer default 6)
returns table (slug text, kind text, title text, snippet text, rank real, doc_date date)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
  v_base boolean;
  v_tb text[] := private.tb_agentes();
begin
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null then return; end if;
  v_base := not public.can_use_feature('ai');
  -- Plan base: solo buscan los agentes del Test Builder. Sin error, porque el campus reintenta sin agente.
  if v_base and (agent is null or not (agent = any (v_tb))) then return; end if;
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
  if found or not v_base then return; end if;
  -- Plan base y nada en lo propio del agente: se busca en todo lo del Test Builder.
  return query
    with query as (select websearch_to_tsquery('spanish', coalesce(q, '')) as tq)
    select d.slug, d.kind, d.title,
           ts_headline('spanish', d.body, query.tq,
             'MaxWords=60, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "') as snippet,
           ts_rank(d.tsv, query.tq) as rank,
           null::date as doc_date
    from public.kb_docs d, query
    where d.tsv @@ query.tq
      and d.kind <> 'llamada'
      and (d.agents = '{}' or d.agents && v_tb)
    order by rank desc
    limit least(greatest(coalesce(n, 6), 1), 12);
end;
$$;

-- ---------- Leer un documento entero ----------
create or replace function public.kb_leer(p_slug text, p_agente text default null)
returns table (slug text, kind text, title text, body text)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_equipo boolean;
  v_base boolean;
  v_tb text[] := private.tb_agentes();
  v_slug text := left(coalesce(p_slug, ''), 300);
begin
  select w.uid, w.equipo into v_uid, v_equipo from private.ia_quien() w;
  if v_uid is null or v_slug = '' then return; end if;
  v_base := not public.can_use_feature('ai');
  if v_base and (p_agente is null or not (p_agente = any (v_tb))) then
    raise exception 'Genesis AI es parte del Plan completo.' using errcode = '42501';
  end if;
  if not private.ia_usar(v_uid, v_equipo, 'lectura', p_agente, v_slug) then
    return query select v_slug, 'cupo'::text, 'Límite de hoy'::text,
      'Se alcanzó el límite de lecturas del método por hoy. Se renueva en 24 horas.'::text;
    return;
  end if;
  return query
    select d.slug, d.kind, d.title, d.body from public.kb_docs d
    where d.slug = v_slug and (v_equipo or d.kind <> 'llamada')
      and (not v_base or d.agents = '{}' or d.agents && v_tb);
  if found then return; end if;
  return query
    select v_slug, min(d.kind), regexp_replace(min(d.title), ' \(parte \d+ de \d+\)$', ''),
           string_agg(d.body, E'\n\n' order by (substring(d.slug from length(v_slug) + 3))::int)
    from public.kb_docs d
    where left(d.slug, length(v_slug) + 2) = v_slug || '.p'
      and substring(d.slug from length(v_slug) + 3) ~ '^\d{1,4}$'
      and (v_equipo or d.kind <> 'llamada')
      and (not v_base or d.agents = '{}' or d.agents && v_tb)
    having count(*) > 0;
end;
$$;

revoke all on function public.kb_search(text, text, integer) from public, anon;
revoke all on function public.kb_leer(text, text) from public, anon;
grant execute on function public.kb_search(text, text, integer) to authenticated;
grant execute on function public.kb_leer(text, text) to authenticated;

-- ---------- Conversaciones de Genesis AI ----------
-- Se guardan con agente 'genesis' o 'genesis-…'. Las que ya existen se siguen leyendo y borrando; las nuevas piden
-- el plan completo. Son políticas restrictivas: se suman a "tb_messages: el dueño", que no cambia.
drop policy if exists "tb_messages: Genesis AI pide plan completo (crear)" on public.tb_messages;
create policy "tb_messages: Genesis AI pide plan completo (crear)" on public.tb_messages
  as restrictive for insert to authenticated
  with check (agent !~ '^genesis(-|$)' or (select public.can_use_feature('ai')));
drop policy if exists "tb_messages: Genesis AI pide plan completo (editar)" on public.tb_messages;
create policy "tb_messages: Genesis AI pide plan completo (editar)" on public.tb_messages
  as restrictive for update to authenticated
  using (true)
  with check (agent !~ '^genesis(-|$)' or (select public.can_use_feature('ai')));
