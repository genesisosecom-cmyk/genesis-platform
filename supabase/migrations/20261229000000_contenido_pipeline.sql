-- =====================================================================
-- Contenido · pipeline de cada video y métricas de redes (Zernio).
--
-- 1. content_pipeline: los pasos previos a grabar (títulos y miniaturas,
--    preproducción) y los datos de cada paso. No cambia content_pieces:
--    su `status` sigue mandando y ninguna pieza se mueve de lugar.
-- 2. content_options: los títulos y miniaturas A, B y C que compiten.
-- 3. content_steps: cuándo entró cada pieza a cada paso. Se anota sola,
--    también si el cambio viene de Poppy Genesis.
-- 4. social_*: publicaciones y métricas de Instagram y YouTube. Las
--    escribe solo el servidor (función social-metrics).
--
-- Vuelta atrás: supabase/vuelta-atras/20261229000000_contenido_pipeline.sql
-- =====================================================================

-- ---------- 1. Datos de cada paso ----------
create table public.content_pipeline (
  piece_id uuid primary key references public.content_pieces (id) on delete cascade,
  -- Solo cuenta mientras la pieza está en «idea»: de ahí en más manda content_pieces.status.
  step text not null default 'idea' check (step in ('idea', 'packaging', 'preproduccion')),
  idea_source text check (idea_source in ('poppy', 'propia')),
  prep jsonb not null default '[]'::jsonb check (jsonb_typeof(prep) = 'array'),   -- [{texto, listo}]
  script_url text check (script_url is null or script_url ~ '^https://'),
  record_on date,
  raw_url text check (raw_url is null or raw_url ~ '^https://'),                  -- el crudo
  editor text not null default '',
  edit_due date,
  -- La competencia en YouTube: {que, desde, hasta, resultado, pct: {A,B,C}, ganadora}. Se carga a mano.
  test jsonb check (test is null or jsonb_typeof(test) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 2. Títulos y miniaturas que compiten (YouTube admite hasta 3) ----------
create table public.content_options (
  id uuid primary key default gen_random_uuid(),
  piece_id uuid not null references public.content_pieces (id) on delete cascade,
  kind text not null check (kind in ('titulo', 'miniatura')),
  slot text not null check (slot in ('A', 'B', 'C')),
  body text not null default '',            -- el título, o la idea de la miniatura
  image_path text,                          -- miniatura subida (bucket content-thumbs)
  updated_at timestamptz not null default now(),
  unique (piece_id, kind, slot)
);

-- ---------- 3. Registro de los pasos ----------
create table public.content_steps (
  id bigint generated always as identity primary key,
  piece_id uuid not null references public.content_pieces (id) on delete cascade,
  step text not null check (step in ('idea', 'packaging', 'preproduccion', 'grabacion', 'edicion', 'programado', 'subido', 'descartado')),
  entered_at timestamptz not null default now(),
  by_user uuid references public.profiles (id) on delete set null
);
create index content_steps_piece_idx on public.content_steps (piece_id, entered_at);

/** Paso del pipeline según el estado de la pieza y, si todavía es idea, el paso fino. */
create function private.content_step_of(p_status text, p_step text)
returns text language sql immutable set search_path = '' as $$
  select case p_status
    when 'idea' then coalesce(p_step, 'idea')
    when 'guion' then 'grabacion'
    when 'grabado' then 'edicion'
    when 'editado' then 'edicion'
    when 'programado' then 'programado'
    when 'publicado' then 'subido'
    else 'descartado'
  end;
$$;

create function private.content_step_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_piece uuid;
  v_now text;
  v_last text;
begin
  -- Un `if` y no un `case`: cada tabla tiene columnas distintas.
  if tg_table_name = 'content_pieces' then v_piece := new.id; else v_piece := new.piece_id; end if;
  -- El paso fino solo cuenta mientras es idea: si no, no hubo cambio de paso que anotar.
  if tg_table_name = 'content_pipeline' and not exists (select 1 from public.content_pieces where id = v_piece and status = 'idea') then return null; end if;
  select private.content_step_of(cp.status, pl.step) into v_now
    from public.content_pieces cp left join public.content_pipeline pl on pl.piece_id = cp.id
    where cp.id = v_piece;
  select s.step into v_last from public.content_steps s where s.piece_id = v_piece order by s.id desc limit 1;
  if v_now is not null and v_now is distinct from v_last then
    insert into public.content_steps (piece_id, step, by_user)
    values (v_piece, v_now, (select p.id from public.profiles p where p.id = auth.uid()));
  end if;
  return null;
end;
$$;
revoke execute on function private.content_step_of(text, text), private.content_step_log() from public, anon, authenticated;

create trigger content_pieces_step after insert or update of status on public.content_pieces
  for each row execute function private.content_step_log();
create trigger content_pipeline_step after insert or update of step on public.content_pipeline
  for each row execute function private.content_step_log();
create trigger content_pipeline_touch before update on public.content_pipeline
  for each row execute function private.touch_updated_at();
create trigger content_options_touch before update on public.content_options
  for each row execute function private.touch_updated_at();

/** Pasa una pieza a otro paso, todo junto o nada. Corre con los permisos de quien la llama. */
create function public.content_mover(p_piece uuid, p_step text)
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
revoke execute on function public.content_mover(uuid, text) from public, anon;
grant execute on function public.content_mover(uuid, text) to authenticated;

-- ---------- 4. Redes ----------
create table public.social_accounts (
  id text primary key,                      -- id de la cuenta en Zernio
  platform text not null check (platform in ('instagram', 'youtube')),
  username text not null default '',
  display_name text,
  picture_url text,
  profile_url text,
  -- Una cuenta nueva no se muestra ni se guardan sus publicaciones hasta que un admin la prende.
  visible boolean not null default false,
  needs_reconnection boolean not null default false,
  followers bigint,
  connected_at timestamptz,
  synced_at timestamptz
);
create table public.social_posts (
  id text primary key,                      -- plataforma:id de la publicación en la red
  account_id text not null references public.social_accounts (id) on delete cascade,
  platform text not null,
  url text,
  body text not null default '',
  thumbnail_url text,
  media_type text,
  duration_s integer,
  published_at timestamptz,
  -- Un dato que la red no da queda en null, nunca en 0.
  views bigint, reach bigint, impressions bigint, likes bigint, comments bigint, shares bigint, saves bigint, follows bigint,
  engagement_rate numeric, avg_watch_ms bigint, total_watch_ms bigint, skip_rate numeric,
  sync_status text not null default 'pending',
  metrics_at timestamptz,                   -- de cuándo es el dato
  piece_id uuid references public.content_pieces (id) on delete set null
);
create index social_posts_account_idx on public.social_posts (account_id, published_at desc);
create index social_posts_piece_idx on public.social_posts (piece_id) where piece_id is not null;
create table public.social_days (
  account_id text not null references public.social_accounts (id) on delete cascade,
  day date not null,
  followers bigint, views bigint, reach bigint, likes bigint, comments bigint, shares bigint, saves bigint,
  watch_minutes numeric, subs_gained bigint, subs_lost bigint,   -- solo YouTube
  primary key (account_id, day)
);
create table public.social_sync (
  id boolean primary key default true check (id),
  started_at timestamptz,
  ok_at timestamptz,
  error text
);
insert into public.social_sync (id) values (true);

/** Id de la publicación dentro de un link de YouTube o Instagram, para unirlo con su pieza. */
create function private.social_code(p_url text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(
    substring(p_url from '(?:youtu\.be/|youtube\.com/(?:shorts/|live/|embed/|watch\?(?:[^#]*&)?v=))([A-Za-z0-9_-]{11})'),
    substring(p_url from 'instagram\.com/(?:[^/]+/)?(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)'));
$$;
revoke execute on function private.social_code(text) from public, anon, authenticated;

/**
 * Guarda una tanda de lo que trajo Zernio. Solo la llama el servidor.
 * {cuentas:[…], publicaciones:[…], dias:[…], ok:bool, error:text}
 */
create function public.social_guardar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.social_accounts as a (id, platform, username, display_name, picture_url, profile_url, needs_reconnection, followers, connected_at)
  select x.id, x.platform, coalesce(x.username, ''), x.display_name, x.picture_url, x.profile_url, coalesce(x.needs_reconnection, false), x.followers, x.connected_at
  from jsonb_to_recordset(coalesce(p -> 'cuentas', '[]')) as x(id text, platform text, username text, display_name text, picture_url text, profile_url text, needs_reconnection boolean, followers bigint, connected_at timestamptz)
  on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, picture_url = excluded.picture_url,
    profile_url = excluded.profile_url, needs_reconnection = excluded.needs_reconnection,
    followers = coalesce(excluded.followers, a.followers), connected_at = coalesce(a.connected_at, excluded.connected_at);

  insert into public.social_posts as s (id, account_id, platform, url, body, thumbnail_url, media_type, duration_s, published_at,
    views, reach, impressions, likes, comments, shares, saves, follows, engagement_rate, avg_watch_ms, total_watch_ms, skip_rate, sync_status, metrics_at)
  select x.id, x.account_id, x.platform, x.url, coalesce(x.body, ''), x.thumbnail_url, x.media_type, x.duration_s, x.published_at,
    x.views, x.reach, x.impressions, x.likes, x.comments, x.shares, x.saves, x.follows, x.engagement_rate, x.avg_watch_ms, x.total_watch_ms, x.skip_rate, coalesce(x.sync_status, 'pending'), x.metrics_at
  from jsonb_to_recordset(coalesce(p -> 'publicaciones', '[]')) as x(id text, account_id text, platform text, url text, body text, thumbnail_url text, media_type text, duration_s integer, published_at timestamptz,
    views bigint, reach bigint, impressions bigint, likes bigint, comments bigint, shares bigint, saves bigint, follows bigint, engagement_rate numeric, avg_watch_ms bigint, total_watch_ms bigint, skip_rate numeric, sync_status text, metrics_at timestamptz)
  join public.social_accounts a on a.id = x.account_id and a.visible
  on conflict (id) do update set url = excluded.url, body = coalesce(nullif(excluded.body, ''), s.body), thumbnail_url = coalesce(excluded.thumbnail_url, s.thumbnail_url),
    media_type = coalesce(excluded.media_type, s.media_type), duration_s = coalesce(excluded.duration_s, s.duration_s), published_at = coalesce(excluded.published_at, s.published_at),
    -- Si esta vez la red no contestó, queda el último dato con su fecha.
    views = coalesce(excluded.views, s.views), reach = coalesce(excluded.reach, s.reach), impressions = coalesce(excluded.impressions, s.impressions),
    likes = coalesce(excluded.likes, s.likes), comments = coalesce(excluded.comments, s.comments), shares = coalesce(excluded.shares, s.shares), saves = coalesce(excluded.saves, s.saves),
    follows = coalesce(excluded.follows, s.follows), engagement_rate = coalesce(excluded.engagement_rate, s.engagement_rate), avg_watch_ms = coalesce(excluded.avg_watch_ms, s.avg_watch_ms),
    total_watch_ms = coalesce(excluded.total_watch_ms, s.total_watch_ms), skip_rate = coalesce(excluded.skip_rate, s.skip_rate),
    sync_status = excluded.sync_status, metrics_at = coalesce(excluded.metrics_at, s.metrics_at);

  insert into public.social_days as d (account_id, day, followers, views, reach, likes, comments, shares, saves, watch_minutes, subs_gained, subs_lost)
  select x.account_id, x.day, x.followers, x.views, x.reach, x.likes, x.comments, x.shares, x.saves, x.watch_minutes, x.subs_gained, x.subs_lost
  from jsonb_to_recordset(coalesce(p -> 'dias', '[]')) as x(account_id text, day date, followers bigint, views bigint, reach bigint, likes bigint, comments bigint, shares bigint, saves bigint, watch_minutes numeric, subs_gained bigint, subs_lost bigint)
  join public.social_accounts a on a.id = x.account_id and a.visible
  on conflict (account_id, day) do update set followers = coalesce(excluded.followers, d.followers), views = coalesce(excluded.views, d.views), reach = coalesce(excluded.reach, d.reach),
    likes = coalesce(excluded.likes, d.likes), comments = coalesce(excluded.comments, d.comments), shares = coalesce(excluded.shares, d.shares), saves = coalesce(excluded.saves, d.saves),
    watch_minutes = coalesce(excluded.watch_minutes, d.watch_minutes), subs_gained = coalesce(excluded.subs_gained, d.subs_gained), subs_lost = coalesce(excluded.subs_lost, d.subs_lost);

  -- Une cada publicación con la pieza que ya tiene su link. Lo que se unió a mano no se toca.
  update public.social_posts s set piece_id = cp.id
  from public.content_pieces cp
  where s.piece_id is null and cp.url is not null and private.social_code(cp.url) is not null and private.social_code(cp.url) = private.social_code(s.url);

  if p ? 'empieza' then update public.social_sync set started_at = now(); end if;
  if (p ->> 'ok')::boolean then
    update public.social_sync set ok_at = now(), error = left(p ->> 'error', 400), started_at = null;   -- con ok, `error` es un aviso parcial
    update public.social_accounts set synced_at = now() where visible;
  elsif p ? 'error' then
    update public.social_sync set error = left(p ->> 'error', 400), started_at = null;
  end if;
end;
$$;
revoke execute on function public.social_guardar(jsonb) from public, anon, authenticated;
grant execute on function public.social_guardar(jsonb) to service_role;

-- ---------- Permisos: igual que content_production, solo superadmin ----------
alter table public.content_pipeline enable row level security;
alter table public.content_options enable row level security;
alter table public.content_steps enable row level security;
alter table public.social_accounts enable row level security;
alter table public.social_posts enable row level security;
alter table public.social_days enable row level security;
alter table public.social_sync enable row level security;

create policy "content_pipeline: solo admin" on public.content_pipeline for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "content_options: solo admin" on public.content_options for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "content_steps: el admin lee" on public.content_steps for select to authenticated using ((select private.is_superadmin()));
create policy "social_accounts: el admin lee" on public.social_accounts for select to authenticated using ((select private.is_superadmin()));
create policy "social_accounts: el admin elige cuáles se ven" on public.social_accounts for update to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "social_posts: el admin lee" on public.social_posts for select to authenticated using ((select private.is_superadmin()));
create policy "social_posts: el admin une piezas" on public.social_posts for update to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "social_days: el admin lee" on public.social_days for select to authenticated using ((select private.is_superadmin()));
create policy "social_sync: el admin lee" on public.social_sync for select to authenticated using ((select private.is_superadmin()));

revoke all on public.content_pipeline, public.content_options, public.content_steps, public.social_accounts, public.social_posts, public.social_days, public.social_sync from anon, authenticated;
grant select, insert, update, delete on public.content_pipeline, public.content_options to authenticated;
grant select on public.content_steps, public.social_accounts, public.social_posts, public.social_days, public.social_sync to authenticated;
grant update (visible) on public.social_accounts to authenticated;
grant select on public.social_accounts, public.social_sync to service_role;
grant update (piece_id) on public.social_posts to authenticated;

-- ---------- Miniaturas ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-thumbs', 'content-thumbs', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
create policy "content-thumbs: solo admin" on storage.objects for all to authenticated
  using (bucket_id = 'content-thumbs' and (select private.is_superadmin())) with check (bucket_id = 'content-thumbs' and (select private.is_superadmin()));
