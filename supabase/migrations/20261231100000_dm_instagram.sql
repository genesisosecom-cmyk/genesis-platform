-- =====================================================================
-- Dm Instagram: los mensajes directos de la cuenta adentro del admin, por Zernio.
--
-- 1. Rol de setter en el equipo (sales_reps): entra solo a los chats.
-- 2. Configuración: cuenta, horario, meta de respuesta, links de agenda.
-- 3. Conversaciones y mensajes. Los escribe el servidor (webhook, importación
--    y envíos); el navegador los lee y cambia la ficha por funciones.
-- 4. El script del setter, con versiones y desde cuándo vale cada una.
-- 5. Análisis con IA de cada chat y resumen de la semana. Solo admin.
-- 6. Métricas.
--
-- Son datos personales de terceros: leen el superadmin y el setter habilitado.
-- Nada se prende acá: hasta que un admin conecte la cuenta no entra ni sale nada.
-- Vuelta atrás: supabase/vuelta-atras/20261231100000_dm_instagram.sql
-- =====================================================================

-- ---------- 1. Quién entra ----------
alter table public.sales_reps add column setter_status text check (setter_status in ('activo', 'pausado', 'baja'));   -- null = no es setter
alter table public.sales_reps drop constraint sales_reps_check;
alter table public.sales_reps add constraint sales_reps_check check (sdr_status is not null or closer_status is not null or setter_status is not null);

create function private.my_setter_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.sales_reps r join public.profiles p on p.id = r.profile_id
  where r.profile_id = (select auth.uid()) and r.setter_status in ('activo', 'pausado') and p.active and not p.must_change_password;
$$;
create function private.dm_acceso()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_superadmin() or private.my_setter_id() is not null;
$$;
create function private.dm_exigir(p_admin boolean default false)
returns void language plpgsql stable set search_path = '' as $$
begin
  if (select auth.role()) = 'service_role' then return; end if;
  if not (case when p_admin then private.is_superadmin() else private.dm_acceso() end) then raise exception 'Tu usuario no puede hacer esto en Dm Instagram.'; end if;
end;
$$;

-- ---------- 2. Configuración ----------
create table public.dm_config (
  id boolean primary key default true check (id),
  cuenta_id text,                                   -- la cuenta de Instagram en Zernio
  usuario text,
  estado text not null default 'sin_conectar' check (estado in ('sin_conectar', 'importando', 'conectada', 'pausada')),
  importado integer not null default 0,
  cursor_importacion text,
  sincronizado_en timestamptz,
  aviso text,                                       -- lo último que falló y tiene que ver una persona
  otra_app boolean not null default false,          -- los mensajes llegan con otra app a cargo: no se puede mandar
  hora_desde time not null default '09:00',
  hora_hasta time not null default '21:00',
  meta_minutos integer not null default 60 check (meta_minutos between 1 and 1440),
  agenda_links text[] not null default array['widget/booking', 'calendly.com'],
  analisis_auto boolean not null default false,
  analisis_por_dia integer not null default 30 check (analisis_por_dia between 1 and 200),
  updated_at timestamptz not null default now(),
  check (hora_desde < hora_hasta)
);
insert into public.dm_config (id) values (true);
-- El webhook y su firma: solo el servidor.
create table private.dm_webhook (id boolean primary key default true check (id), webhook_id text, secreto text not null);
create table private.dm_eventos (id text primary key, recibido_en timestamptz not null default now());

-- ---------- 3. Conversaciones y mensajes ----------
create table public.dm_conversaciones (
  id text primary key,                              -- id en Zernio
  cuenta_id text not null,
  persona_id text,
  usuario text,
  nombre text not null default '',
  foto text,
  sigue boolean,
  seguidores integer,
  verificado boolean not null default false,
  link text,                                        -- el chat en Instagram
  -- Se calculan solos con los mensajes
  empezo_en timestamptz,
  ultimo_en timestamptz,
  ultimo_texto text not null default '',
  ultimo_de text check (ultimo_de in ('lead', 'setter', 'instagram', 'manychat')),
  ultimo_lead_en timestamptz,                       -- de acá sale la ventana de 24 horas y de 7 días
  primer_lead_en timestamptz,
  primer_humano_en timestamptz,
  sin_leer integer not null default 0,
  visto_en timestamptz,
  -- La ficha
  etapa text not null default 'nuevo' check (etapa in ('nuevo', 'conversando', 'calificado', 'link_enviado', 'agendado', 'descartado')),
  etapa_manual boolean not null default false,
  calificado_en timestamptz,
  link_enviado_en timestamptz,
  agendo_en timestamptz,
  setter_id uuid references public.sales_reps (id) on delete set null,
  notas text not null default '' check (length(notas) <= 4000),
  archivada boolean not null default false,
  origen text check (origen in ('comentario', 'historia', 'seguidor', 'directo')),
  origen_palabra text,
  origen_pieza uuid references public.content_pieces (id) on delete set null,
  origen_post text,                                 -- id del reel o post en Instagram
  lead_id uuid references public.leads (id) on delete set null,
  otra_app boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index dm_conversaciones_ultimo_idx on public.dm_conversaciones (archivada, ultimo_en desc);
create index dm_conversaciones_empezo_idx on public.dm_conversaciones (empezo_en);
create index dm_conversaciones_usuario_idx on public.dm_conversaciones (lower(usuario));
create index dm_conversaciones_setter_idx on public.dm_conversaciones (setter_id);
create index dm_conversaciones_pieza_idx on public.dm_conversaciones (origen_pieza);
create index dm_conversaciones_lead_idx on public.dm_conversaciones (lead_id);
create trigger dm_conversaciones_touch before update on public.dm_conversaciones for each row execute function private.touch_updated_at();

create table public.dm_mensajes (
  id text primary key,                              -- id en Instagram; "local:<clave>" mientras se manda
  conversacion_id text not null references public.dm_conversaciones (id) on delete cascade,
  -- lead: la otra persona. setter: salió de este módulo. instagram: lo escribió alguien del equipo en la app. manychat: automático.
  de text not null check (de in ('lead', 'setter', 'instagram', 'manychat')),
  autor uuid references public.sales_reps (id) on delete set null,
  autor_nombre text,
  texto text not null default '',
  adjuntos jsonb not null default '[]'::jsonb check (jsonb_typeof(adjuntos) = 'array'),      -- [{tipo, url, renovar}]
  botones jsonb not null default '[]'::jsonb check (jsonb_typeof(botones) = 'array'),        -- los de un mensaje automático
  historia jsonb,                                   -- contestó o mencionó una historia
  responde_a text,
  reacciones jsonb not null default '[]'::jsonb check (jsonb_typeof(reacciones) = 'array'),  -- [{emoji, de}]
  en timestamptz not null,
  leido_en timestamptz,
  editado boolean not null default false,
  borrado boolean not null default false,
  sin_contenido boolean not null default false,     -- Instagram no entrega lo que era (audio viejo, sticker)
  estado text not null default 'enviado' check (estado in ('enviando', 'enviado', 'fallo')),
  error text,
  clave uuid unique,                                -- Idempotency-Key: un reintento no manda dos veces
  created_at timestamptz not null default now()
);
create index dm_mensajes_chat_idx on public.dm_mensajes (conversacion_id, en);
create index dm_mensajes_en_idx on public.dm_mensajes (en);
create index dm_mensajes_autor_idx on public.dm_mensajes (autor);

/** Comentarios de los reels, para saber de cuál vino cada chat. */
create table public.dm_comentarios (
  id text primary key,
  persona_id text,
  usuario text,
  texto text not null default '',
  post_id text,
  en timestamptz not null
);
create index dm_comentarios_usuario_idx on public.dm_comentarios (lower(usuario), en desc);

/** Textos que una persona marcó como automáticos (o como escritos a mano). */
create table public.dm_automaticos (texto text primary key, automatico boolean not null default true, updated_at timestamptz not null default now());

create function private.dm_norm(p text)
returns text language sql immutable set search_path = '' as $$ select left(lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g')), 1000) $$;

/** Pone al día lo que sale de los mensajes: último, sin leer, etapa automática, origen y lead. */
create function private.dm_recalcular(p_conv text)
returns void language plpgsql set search_path = '' as $$
declare
  c public.dm_conversaciones;
  u public.dm_mensajes;
  v_links text[];
  v_link timestamptz;
  v_contesto boolean;
  v_auto text;
  k record;
  v_rango constant text[] := array['nuevo', 'conversando', 'calificado', 'link_enviado', 'agendado'];
begin
  select * into c from public.dm_conversaciones where id = p_conv for update;
  if not found then return; end if;
  select agenda_links into v_links from public.dm_config;
  select * into u from public.dm_mensajes where conversacion_id = p_conv and estado <> 'fallo' order by en desc, created_at desc limit 1;
  select min(en), min(en) filter (where de = 'lead'), max(en) filter (where de = 'lead'), min(en) filter (where de in ('setter', 'instagram'))
    into c.empezo_en, c.primer_lead_en, c.ultimo_lead_en, c.primer_humano_en
    from public.dm_mensajes where conversacion_id = p_conv and estado <> 'fallo';
  select count(*) into c.sin_leer from public.dm_mensajes where conversacion_id = p_conv and de = 'lead' and en > coalesce(c.visto_en, '-infinity');
  select min(m.en) into v_link from public.dm_mensajes m
    where m.conversacion_id = p_conv and m.de <> 'lead' and m.estado <> 'fallo'
      and exists (select 1 from unnest(v_links) l where trim(l) <> '' and position(lower(l) in lower(m.texto || m.botones::text)) > 0);
  v_contesto := exists (select 1 from public.dm_mensajes where conversacion_id = p_conv and de = 'lead' and en > c.primer_humano_en);
  -- Quién es en el CRM, por el usuario de Instagram, y si ya tiene una llamada agendada.
  if c.lead_id is null and c.usuario is not null then
    select l.id into c.lead_id from public.leads l where lower(ltrim(trim(l.instagram), '@')) = lower(c.usuario) order by l.created_at desc limit 1;
  end if;
  if c.agendo_en is null and c.lead_id is not null then
    select min(g.created_at) into c.agendo_en from public.ghl_appointments g
      where g.lead_id = c.lead_id and g.status is distinct from 'cancelled' and g.created_at >= c.empezo_en;
  end if;
  c.link_enviado_en := coalesce(c.link_enviado_en, v_link);
  -- De dónde vino: un comentario de los 7 días anteriores (o de la primera hora), una historia, o escribió directo.
  if c.origen is null or c.origen = 'directo' or c.origen = 'seguidor' then
    select x.texto, x.post_id into k from public.dm_comentarios x
      where (lower(x.usuario) = lower(c.usuario) or x.persona_id = c.persona_id) and x.en between c.empezo_en - interval '7 days' and c.empezo_en + interval '1 hour'
      order by x.en desc limit 1;
    if found then
      c.origen := 'comentario'; c.origen_post := k.post_id;
      select p.piece_id into c.origen_pieza from public.social_posts p where p.id = 'instagram:' || k.post_id and p.piece_id is not null;
      select coalesce((select upper(cp.keyword) from public.content_pieces cp where cp.id = c.origen_pieza and trim(cp.keyword) <> ''),
        (select upper(cp.keyword) from public.content_pieces cp where trim(cp.keyword) <> '' and position(lower(trim(cp.keyword)) in lower(k.texto)) > 0 order by length(cp.keyword) desc limit 1)) into c.origen_palabra;
    elsif exists (select 1 from public.dm_mensajes where conversacion_id = p_conv and de = 'lead' and en = c.primer_lead_en and historia is not null) then
      c.origen := 'historia';
    elsif c.empezo_en is not null then
      c.origen := case when c.primer_lead_en = c.empezo_en then 'directo' else 'seguidor' end;
      select upper(cp.keyword) into c.origen_palabra from public.content_pieces cp join public.dm_mensajes m on m.conversacion_id = p_conv and m.de = 'lead' and m.en = c.primer_lead_en
        where trim(cp.keyword) <> '' and lower(trim(m.texto)) = lower(trim(cp.keyword)) limit 1;
    end if;
  end if;
  -- La etapa avanza sola y nunca retrocede. Si la puso una persona, solo la mueve una llamada agendada.
  v_auto := case when c.agendo_en is not null then 'agendado' when c.link_enviado_en is not null then 'link_enviado' when v_contesto then 'conversando' else 'nuevo' end;
  if (not c.etapa_manual and array_position(v_rango, v_auto) > array_position(v_rango, c.etapa)) or (v_auto = 'agendado' and c.etapa <> 'agendado') then c.etapa := v_auto; end if;
  update public.dm_conversaciones set
    empezo_en = c.empezo_en, primer_lead_en = c.primer_lead_en, ultimo_lead_en = c.ultimo_lead_en, primer_humano_en = c.primer_humano_en, sin_leer = c.sin_leer,
    ultimo_en = coalesce(u.en, ultimo_en), ultimo_de = coalesce(u.de, ultimo_de),
    ultimo_texto = case when u.id is null then ultimo_texto when u.borrado then 'Mensaje eliminado' when trim(u.texto) <> '' then left(u.texto, 200)
      when u.adjuntos <> '[]' then case u.adjuntos -> 0 ->> 'tipo' when 'image' then 'Foto' when 'video' then 'Video' when 'audio' then 'Audio' else 'Adjunto' end
      when u.historia is not null then 'Respondió a una historia' else 'Mensaje' end,
    lead_id = c.lead_id, agendo_en = c.agendo_en, link_enviado_en = c.link_enviado_en, etapa = c.etapa,
    origen = c.origen, origen_palabra = c.origen_palabra, origen_pieza = c.origen_pieza, origen_post = c.origen_post
  where id = p_conv;
end;
$$;

/** Guarda un chat y sus mensajes. Es la única entrada desde Instagram: repetir la misma llamada no duplica nada. */
create function public.dm_anotar(p_conv jsonb, p_msgs jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_id text := p_conv ->> 'id';
begin
  if coalesce(v_id, '') = '' then raise exception 'Falta el id de la conversación.'; end if;
  insert into public.dm_conversaciones as d (id, cuenta_id, persona_id, usuario, nombre, foto, sigue, seguidores, verificado, link, visto_en, archivada, otra_app)
  values (v_id, p_conv ->> 'cuenta_id', p_conv ->> 'persona_id', p_conv ->> 'usuario', coalesce(p_conv ->> 'nombre', ''), p_conv ->> 'foto', (p_conv ->> 'sigue')::boolean, (p_conv ->> 'seguidores')::integer,
    coalesce((p_conv ->> 'verificado')::boolean, false), p_conv ->> 'link', (p_conv ->> 'visto_en')::timestamptz, coalesce((p_conv ->> 'archivada')::boolean, false), coalesce((p_conv ->> 'otra_app')::boolean, false))
  on conflict (id) do update set
    persona_id = coalesce(excluded.persona_id, d.persona_id), usuario = coalesce(excluded.usuario, d.usuario),
    nombre = case when excluded.nombre <> '' then excluded.nombre else d.nombre end, foto = coalesce(excluded.foto, d.foto),
    sigue = coalesce(excluded.sigue, d.sigue), seguidores = coalesce(excluded.seguidores, d.seguidores), verificado = excluded.verificado or d.verificado,
    link = coalesce(excluded.link, d.link), otra_app = case when p_conv ? 'otra_app' then excluded.otra_app else d.otra_app end,
    -- Escribió de nuevo: vuelve a la bandeja.
    archivada = d.archivada and not exists (select 1 from jsonb_array_elements(p_msgs) m where m ->> 'de' = 'lead' and (m ->> 'en')::timestamptz > coalesce(d.ultimo_en, '-infinity'));
  insert into public.dm_mensajes as m (id, conversacion_id, de, texto, adjuntos, botones, historia, responde_a, reacciones, en, leido_en, editado, borrado, sin_contenido)
  select x ->> 'id', v_id,
    case when x ->> 'de' = 'lead' then 'lead'
      when a.automatico is not null then case when a.automatico then 'manychat' else 'instagram' end
      else x ->> 'de' end,
    coalesce(x ->> 'texto', ''), coalesce(x -> 'adjuntos', '[]'), coalesce(x -> 'botones', '[]'), nullif(x -> 'historia', 'null'), x ->> 'responde_a', coalesce(x -> 'reacciones', '[]'),
    (x ->> 'en')::timestamptz, (x ->> 'leido_en')::timestamptz, coalesce((x ->> 'editado')::boolean, false), coalesce((x ->> 'borrado')::boolean, false), coalesce((x ->> 'sin_contenido')::boolean, false)
  from jsonb_array_elements(p_msgs) x left join public.dm_automaticos a on a.texto = private.dm_norm(x ->> 'texto') and trim(coalesce(x ->> 'texto', '')) <> ''
  where coalesce(x ->> 'id', '') <> ''
  on conflict (id) do update set
    -- Lo que salió de este módulo sigue siendo de quien lo mandó.
    texto = case when excluded.borrado then m.texto when excluded.texto <> '' then excluded.texto else m.texto end,
    adjuntos = case when excluded.adjuntos <> '[]' then excluded.adjuntos else m.adjuntos end,
    reacciones = case when excluded.reacciones <> '[]' then excluded.reacciones else m.reacciones end,
    leido_en = coalesce(excluded.leido_en, m.leido_en), editado = m.editado or excluded.editado, borrado = m.borrado or excluded.borrado;
  perform private.dm_recalcular(v_id);
end;
$$;

/** Cambios sueltos de un mensaje que ya está: visto, reacción, edición o borrado. */
create function public.dm_cambio(p_msg text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.dm_mensajes;
begin
  select * into m from public.dm_mensajes where id = p_msg for update;
  if not found then return; end if;
  if p ? 'leido_en' then
    -- "Visto" vale para todo lo anterior.
    update public.dm_mensajes set leido_en = (p ->> 'leido_en')::timestamptz where conversacion_id = m.conversacion_id and de <> 'lead' and leido_en is null and en <= m.en;
  end if;
  update public.dm_mensajes set
    texto = coalesce(p ->> 'texto', texto), editado = editado or p ? 'texto', borrado = borrado or coalesce((p ->> 'borrado')::boolean, false),
    reacciones = case when p ? 'reaccion_de' then
      coalesce((select jsonb_agg(r) from jsonb_array_elements(reacciones) r where r ->> 'de' <> p ->> 'reaccion_de'), '[]')
      || case when coalesce(p ->> 'emoji', '') <> '' then jsonb_build_array(jsonb_build_object('emoji', p ->> 'emoji', 'de', p ->> 'reaccion_de')) else '[]' end else reacciones end
  where id = p_msg;
  perform private.dm_recalcular(m.conversacion_id);
end;
$$;

/** ¿Es la primera vez que llega este aviso? Zernio puede repetirlos. */
create function public.dm_evento_nuevo(p_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from private.dm_eventos where recibido_en < now() - interval '7 days';
  insert into private.dm_eventos (id) values (p_id) on conflict do nothing;
  return found;
end;
$$;
create function public.dm_evento_soltar(p_id text) returns void language sql security definer set search_path = '' as $$ delete from private.dm_eventos where id = p_id $$;
create function public.dm_webhook_dato() returns jsonb language sql stable security definer set search_path = '' as $$ select to_jsonb(w) - 'id' from private.dm_webhook w $$;
create function public.dm_webhook_guardar(p_webhook text, p_secreto text) returns void language sql security definer set search_path = '' as $$
  insert into private.dm_webhook (webhook_id, secreto) values (p_webhook, p_secreto) on conflict (id) do update set webhook_id = excluded.webhook_id, secreto = excluded.secreto;
$$;

create function public.dm_comentario(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v text;
begin
  insert into public.dm_comentarios (id, persona_id, usuario, texto, post_id, en)
    values (p ->> 'id', p ->> 'persona_id', p ->> 'usuario', left(coalesce(p ->> 'texto', ''), 500), p ->> 'post_id', (p ->> 'en')::timestamptz) on conflict (id) do nothing;
  for v in select id from public.dm_conversaciones where (lower(usuario) = lower(p ->> 'usuario') or persona_id = p ->> 'persona_id') and origen is distinct from 'comentario' loop
    perform private.dm_recalcular(v);
  end loop;
end;
$$;

-- ---------- Mandar ----------
/** libre: 24 horas desde lo último que escribió. humana: hasta 7 días, solo a mano. cerrada: desde Instagram. */
create function public.dm_ventana(p_ultimo timestamptz)
returns text language sql stable set search_path = '' as $$
  select case when p_ultimo > now() - interval '24 hours' then 'libre' when p_ultimo > now() - interval '7 days' then 'humana' else 'cerrada' end;
$$;

/** Anota un mensaje antes de mandarlo. Con la misma clave devuelve el que ya estaba y `nuevo` en falso. */
create function public.dm_envio_tomar(p_usuario uuid, p_conv text, p_clave uuid, p_texto text, p_adjuntos jsonb default '[]', p_responde text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.dm_conversaciones;
  m public.dm_mensajes;
  r public.sales_reps;
  v_nombre text;
  v_nuevo boolean := true;
begin
  select * into c from public.dm_conversaciones where id = p_conv for update;
  if not found then raise exception 'Ese chat ya no está.'; end if;
  if public.dm_ventana(c.ultimo_lead_en) = 'cerrada' then raise exception 'Pasaron más de 7 días desde lo último que escribió. Instagram solo deja contestar desde su app.'; end if;
  if trim(coalesce(p_texto, '')) = '' and p_adjuntos = '[]' then raise exception 'El mensaje está vacío.'; end if;
  if length(p_texto) > 1000 then raise exception 'Instagram acepta hasta 1.000 caracteres por mensaje.'; end if;
  select * into m from public.dm_mensajes where clave = p_clave;
  if found then
    if m.conversacion_id <> p_conv then raise exception 'Esa clave es de otro mensaje.'; end if;
    if m.estado = 'enviado' then v_nuevo := false; else update public.dm_mensajes set estado = 'enviando', error = null where id = m.id returning * into m; end if;
  else
    select * into r from public.sales_reps where profile_id = p_usuario;
    select coalesce(r.name, nullif(full_name, ''), email) into v_nombre from public.profiles where id = p_usuario;
    insert into public.dm_mensajes (id, conversacion_id, de, autor, autor_nombre, texto, adjuntos, responde_a, en, estado, clave)
      values ('local:' || p_clave, p_conv, 'setter', r.id, v_nombre, coalesce(p_texto, ''), p_adjuntos, p_responde, now(), 'enviando', p_clave) returning * into m;
    update public.dm_conversaciones set setter_id = coalesce(setter_id, r.id), visto_en = now() where id = p_conv;
  end if;
  perform private.dm_recalcular(p_conv);
  return jsonb_build_object('nuevo', v_nuevo, 'id', m.id, 'ventana', public.dm_ventana(c.ultimo_lead_en), 'cuenta_id', c.cuenta_id);
end;
$$;

create function public.dm_envio_listo(p_clave uuid, p_id text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.dm_mensajes;
begin
  select * into m from public.dm_mensajes where clave = p_clave for update;
  if not found then return; end if;
  if p_error is not null then
    update public.dm_mensajes set estado = 'fallo', error = left(p_error, 300) where clave = p_clave;
  else
    -- El aviso de Instagram pudo llegar antes que la respuesta del envío: queda uno solo.
    delete from public.dm_mensajes where id = p_id and clave is distinct from p_clave;
    update public.dm_mensajes set id = coalesce(p_id, id), estado = 'enviado', error = null where clave = p_clave;
  end if;
  perform private.dm_recalcular(m.conversacion_id);
end;
$$;

-- ---------- Lo que cambia el equipo desde la pantalla ----------
create function public.dm_visto(p_conv text, p_visto boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.dm_exigir();
  update public.dm_conversaciones set visto_en = case when p_visto then now() else ultimo_lead_en - interval '1 millisecond' end where id = p_conv;
  perform private.dm_recalcular(p_conv);
end;
$$;

create function public.dm_ficha(p_conv text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_etapa text := p ->> 'etapa';
begin
  perform private.dm_exigir();
  update public.dm_conversaciones set
    notas = coalesce(p ->> 'notas', notas),
    setter_id = case when p ? 'setter_id' then (p ->> 'setter_id')::uuid else setter_id end,
    archivada = coalesce((p ->> 'archivada')::boolean, archivada),
    etapa = coalesce(v_etapa, etapa), etapa_manual = etapa_manual or v_etapa is not null,
    calificado_en = case when v_etapa in ('nuevo', 'conversando', 'descartado') then null when v_etapa in ('calificado', 'link_enviado', 'agendado') then coalesce(calificado_en, now()) else calificado_en end,
    agendo_en = case when v_etapa is null then agendo_en when v_etapa = 'agendado' then coalesce(agendo_en, now()) end
  where id = p_conv;
  if not found then raise exception 'Ese chat ya no está.'; end if;
end;
$$;

/** Corrige quién escribió un mensaje que salió de la cuenta: vale para todos los que dicen lo mismo, también los que lleguen. */
create function public.dm_automatico(p_msg text, p_automatico boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_texto text;
  v_ids text[];
  v text;
begin
  perform private.dm_exigir(true);
  select private.dm_norm(texto) into v_texto from public.dm_mensajes where id = p_msg and de in ('instagram', 'manychat');
  if coalesce(v_texto, '') = '' then raise exception 'Ese mensaje no se puede marcar.'; end if;
  insert into public.dm_automaticos (texto, automatico) values (v_texto, p_automatico) on conflict (texto) do update set automatico = excluded.automatico, updated_at = now();
  with x as (update public.dm_mensajes set de = case when p_automatico then 'manychat' else 'instagram' end
    where de in ('instagram', 'manychat') and private.dm_norm(texto) = v_texto returning conversacion_id)
  select array_agg(distinct conversacion_id) into v_ids from x;
  foreach v in array coalesce(v_ids, '{}') loop perform private.dm_recalcular(v); end loop;
  return coalesce(cardinality(v_ids), 0);
end;
$$;

create function public.dm_configurar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.dm_exigir(true);
  update public.dm_config set
    hora_desde = coalesce((p ->> 'hora_desde')::time, hora_desde), hora_hasta = coalesce((p ->> 'hora_hasta')::time, hora_hasta),
    meta_minutos = coalesce((p ->> 'meta_minutos')::integer, meta_minutos),
    agenda_links = case when p ? 'agenda_links' then array(select trim(x) from jsonb_array_elements_text(p -> 'agenda_links') x where length(trim(x)) > 3) else agenda_links end,
    analisis_auto = coalesce((p ->> 'analisis_auto')::boolean, analisis_auto), analisis_por_dia = coalesce((p ->> 'analisis_por_dia')::integer, analisis_por_dia), updated_at = now()
  where id;   -- PostgREST frena los update sin where
end;
$$;

-- ---------- 4. El script ----------
create table public.dm_scripts (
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

create function private.dm_script_de(p_en timestamptz)
returns uuid language sql stable set search_path = '' as $$ select id from public.dm_scripts where vigente_desde <= p_en order by vigente_desde desc limit 1 $$;

-- ---------- 5. Análisis con IA ----------
create table public.dm_analisis (
  conversacion_id text primary key references public.dm_conversaciones (id) on delete cascade,
  script_id uuid references public.dm_scripts (id) on delete restrict,   -- el que valía cuando se habló. Null = no había ninguno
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
create index dm_analisis_script_idx on public.dm_analisis (script_id);
create table public.dm_resumenes (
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
create function public.dm_script_guardar(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_desde timestamptz := coalesce((p ->> 'vigente_desde')::timestamptz, now());
  v_pasos jsonb;
begin
  perform private.dm_exigir(true);
  select jsonb_agg(jsonb_build_object('id', coalesce(nullif(x ->> 'id', ''), 'p' || n), 'titulo', left(trim(x ->> 'titulo'), 120), 'texto', left(coalesce(x ->> 'texto', ''), 2000),
    'objetivo', left(coalesce(x ->> 'objetivo', ''), 600), 'obligatorio', coalesce((x ->> 'obligatorio')::boolean, true)) order by n)
    into v_pasos from jsonb_array_elements(p -> 'pasos') with ordinality t(x, n) where trim(coalesce(x ->> 'titulo', '')) <> '';
  if v_pasos is null then raise exception 'El script necesita al menos un paso con nombre.'; end if;
  if (select count(distinct x ->> 'id') from jsonb_array_elements(v_pasos) x) <> jsonb_array_length(v_pasos) then raise exception 'Hay dos pasos con el mismo identificador.'; end if;
  if exists (select 1 from public.dm_scripts where vigente_desde = v_desde and id is distinct from v_id) then raise exception 'Ya hay una versión que empieza en ese momento.'; end if;
  if v_id is null then
    insert into public.dm_scripts (nombre, vigente_desde, pasos, reglas, que_cambio, creado_por)
      values (trim(p ->> 'nombre'), v_desde, v_pasos, coalesce(p ->> 'reglas', ''), coalesce(p ->> 'que_cambio', ''), private.actor_name()) returning id into v_id;
  else
    if exists (select 1 from public.dm_analisis where script_id = v_id and estado = 'listo') then raise exception 'Con esta versión ya se analizaron chats. Guardala como versión nueva, así se pueden comparar.'; end if;
    update public.dm_scripts set nombre = trim(p ->> 'nombre'), vigente_desde = v_desde, pasos = v_pasos, reglas = coalesce(p ->> 'reglas', ''), que_cambio = coalesce(p ->> 'que_cambio', ''), updated_at = now() where id = v_id;
    if not found then raise exception 'Esa versión ya no está.'; end if;
  end if;
  return v_id;
end;
$$;
create function public.dm_script_borrar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.dm_exigir(true);
  if exists (select 1 from public.dm_analisis where script_id = p_id) then raise exception 'Con esta versión ya se analizaron chats: no se puede borrar.'; end if;
  delete from public.dm_scripts where id = p_id;
end;
$$;

/** Toma chats para analizar: uno que pidió una persona, o los que quedaron quietos hace 12 horas, hasta el tope del día. */
create function public.dm_analisis_tomar(p_conv text default null, p_max integer default 1)
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  c public.dm_config;
  v_hoy integer;
begin
  perform pg_advisory_xact_lock(hashtext('dm_analisis_tomar'));
  select * into c from public.dm_config;
  if p_conv is null then
    if not c.analisis_auto then return; end if;
    select count(*) into v_hoy from public.dm_analisis where coalesce(analizado_en, pedido_en) >= date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires' and estado <> 'pendiente';
    p_max := least(p_max, c.analisis_por_dia - v_hoy);
    if p_max <= 0 then return; end if;
  end if;
  return query
  insert into public.dm_analisis as a (conversacion_id, script_id, estado, pedido_en)
  select d.id, private.dm_script_de(d.primer_humano_en), 'analizando', now()
  from public.dm_conversaciones d left join public.dm_analisis x on x.conversacion_id = d.id
  where d.primer_humano_en is not null and d.primer_lead_en is not null
    and (p_conv is null or d.id = p_conv)
    and (x.estado is distinct from 'analizando' or x.pedido_en < now() - interval '10 minutes')
    and (p_conv is not null or (d.ultimo_en between now() - interval '14 days' and now() - interval '12 hours' and (x.hasta is null or x.hasta < d.ultimo_en)
      and (x.estado is distinct from 'error' or x.pedido_en < now() - interval '1 day')
      and (select count(*) from public.dm_mensajes m where m.conversacion_id = d.id and m.de = 'lead') >= 2))
  order by d.ultimo_en desc limit p_max
  on conflict (conversacion_id) do update set estado = 'analizando', script_id = excluded.script_id, pedido_en = now(), error = null
  returning a.conversacion_id;
end;
$$;

-- ---------- 6. Métricas ----------
/** Si escribió fuera de hora, la espera cuenta desde que abre el turno. */
create function private.dm_desde_turno(p_en timestamptz, p_desde time, p_hasta time)
returns timestamptz language sql stable set search_path = '' as $$
  select case when l::time < p_desde then (l::date + p_desde) at time zone 'America/Argentina/Buenos_Aires'
    when l::time >= p_hasta then (l::date + 1 + p_desde) at time zone 'America/Argentina/Buenos_Aires' else p_en end
  from (select p_en at time zone 'America/Argentina/Buenos_Aires' l) x;
$$;

/** Los números de los chats que empezaron entre dos fechas (hora argentina, las dos incluidas). */
create function public.dm_metricas(p_desde date, p_hasta date, p_setter uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.dm_config;
  v_desde timestamptz := p_desde::timestamp at time zone 'America/Argentina/Buenos_Aires';
  v_hasta timestamptz := (p_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';
  r jsonb;
begin
  perform private.dm_exigir(true);
  select * into cfg from public.dm_config;
  with casos as (
    select c.*, (c.empezo_en at time zone 'America/Argentina/Buenos_Aires')::date as dia,
      exists (select 1 from public.dm_mensajes m where m.conversacion_id = c.id and m.de in ('setter', 'instagram') and m.estado <> 'fallo' and m.en > c.primer_lead_en) as atendido,
      exists (select 1 from public.dm_mensajes m where m.conversacion_id = c.id and m.de = 'lead' and m.en > c.primer_humano_en) as siguio
    from public.dm_conversaciones c where c.empezo_en >= v_desde and c.empezo_en < v_hasta and (p_setter is null or c.setter_id = p_setter)
  ), marcado as (
    -- Cada tanda de mensajes del lead abre una espera; la cierra lo primero que escribe una persona del equipo.
    select m.conversacion_id, m.en, m.de, m.autor, m.autor_nombre,
      lag(m.de) over w as antes, count(*) filter (where m.de <> 'lead') over (partition by m.conversacion_id order by m.en, m.created_at rows between unbounded preceding and 1 preceding) as tanda
    from public.dm_mensajes m join public.dm_conversaciones c on c.id = m.conversacion_id
    where m.estado <> 'fallo' and m.en >= v_desde - interval '7 days' and m.en < v_hasta and (p_setter is null or c.setter_id = p_setter)
    window w as (partition by m.conversacion_id order by m.en, m.created_at)
  ), esperas as (
    select h.conversacion_id, h.en, h.autor, coalesce(h.autor_nombre, 'Desde Instagram') as quien,
      greatest(0, extract(epoch from h.en - private.dm_desde_turno((select min(l.en) from marcado l where l.conversacion_id = h.conversacion_id and l.de = 'lead' and l.tanda = h.tanda), cfg.hora_desde, cfg.hora_hasta)) / 60) as minutos
    from marcado h where h.de in ('setter', 'instagram') and h.antes = 'lead' and h.en >= v_desde
  ), primeras as (
    select distinct on (e.conversacion_id) e.* from esperas e join casos c on c.id = e.conversacion_id order by e.conversacion_id, e.en
  )
  select jsonb_build_object(
    'chats', (select count(*) from casos),
    'escribieron', (select count(*) from casos where primer_lead_en is not null),
    'atendidos', (select count(*) from casos where atendido),
    'siguieron', (select count(*) from casos where siguio),
    'saludados', (select count(*) from casos where primer_humano_en is not null and (primer_lead_en is null or primer_humano_en < primer_lead_en)),
    'saludados_contestaron', (select count(*) from casos where primer_humano_en is not null and primer_humano_en < primer_lead_en),
    'calificados', (select count(*) from casos where calificado_en is not null or etapa in ('calificado', 'link_enviado', 'agendado')),
    'links', (select count(*) from casos where link_enviado_en is not null or etapa in ('link_enviado', 'agendado')),
    'agendados', (select count(*) from casos where agendo_en is not null),
    'primera_mediana', (select percentile_cont(0.5) within group (order by minutos) from primeras),
    'primeras', (select count(*) from primeras),
    'primeras_en_meta', (select count(*) from primeras where minutos <= cfg.meta_minutos),
    'respuesta_mediana', (select percentile_cont(0.5) within group (order by minutos) from esperas),
    'meta_minutos', cfg.meta_minutos,
    'etapas', (select coalesce(jsonb_object_agg(etapa, n), '{}') from (select etapa, count(*) n from casos group by 1) x),
    'dias', (select coalesce(jsonb_agg(jsonb_build_object('dia', d::date, 'chats', (select count(*) from casos where dia = d::date), 'agendados', (select count(*) from casos where (agendo_en at time zone 'America/Argentina/Buenos_Aires')::date = d::date),
        'mediana', (select percentile_cont(0.5) within group (order by minutos) from esperas where (en at time zone 'America/Argentina/Buenos_Aires')::date = d::date)) order by d), '[]')
      from generate_series(p_desde::timestamp, p_hasta::timestamp, '1 day') d),
    'horas', (select jsonb_agg(coalesce(n, 0) order by h) from generate_series(0, 23) h left join
      (select extract(hour from en at time zone 'America/Argentina/Buenos_Aires')::integer hh, count(*) n from marcado where de = 'lead' and en >= v_desde group by 1) x on x.hh = h),
    'origenes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.chats desc), '[]') from (
      select coalesce(c.origen, 'directo') as origen, c.origen_palabra as palabra, c.origen_pieza as pieza_id, max(cp.title) as pieza, count(*) as chats, count(*) filter (where c.siguio) as siguieron,
        count(*) filter (where c.link_enviado_en is not null) as links, count(*) filter (where c.agendo_en is not null) as agendados
      from casos c left join public.content_pieces cp on cp.id = c.origen_pieza group by 1, 2, 3) x),
    'equipo', (select coalesce(jsonb_agg(to_jsonb(x) order by x.respuestas desc), '[]') from (
      select quien, count(*) as respuestas, count(distinct conversacion_id) as chats, percentile_cont(0.5) within group (order by minutos) as mediana from esperas group by 1) x),
    'automaticos', (select count(*) from marcado where de = 'manychat' and en >= v_desde),
    'a_mano', (select count(*) from marcado where de in ('setter', 'instagram') and en >= v_desde),
    'esperando', (select count(*) from public.dm_conversaciones where ultimo_de = 'lead' and not archivada and etapa <> 'descartado' and ultimo_lead_en > now() - interval '7 days' and (p_setter is null or setter_id = p_setter)),
    'por_vencer', (select count(*) from public.dm_conversaciones where ultimo_de = 'lead' and not archivada and etapa <> 'descartado' and ultimo_lead_en between now() - interval '24 hours' and now() - interval '18 hours' and (p_setter is null or setter_id = p_setter))
  ) into r;
  return r;
end;
$$;

/** Cómo se cumplió cada versión del script, según el análisis de los chats que empezaron entre dos fechas. */
create function public.dm_script_metricas(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.dm_exigir(true);
  return (
    with a as (
      select x.*, c.agendo_en is not null as agendo, c.link_enviado_en is not null as con_link from public.dm_analisis x join public.dm_conversaciones c on c.id = x.conversacion_id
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
        from public.dm_scripts s join (select script_id, count(*) chats, round(avg(puntaje)) puntaje, count(*) filter (where con_link) links, count(*) filter (where agendo) agendados from a where script_id is not null group by 1) v on v.script_id = s.id)
    ));
end;
$$;

-- ---------- Permisos ----------
alter table public.dm_config enable row level security;
alter table public.dm_conversaciones enable row level security;
alter table public.dm_mensajes enable row level security;
alter table public.dm_comentarios enable row level security;
alter table public.dm_automaticos enable row level security;
alter table public.dm_scripts enable row level security;
alter table public.dm_analisis enable row level security;
alter table public.dm_resumenes enable row level security;
alter table private.dm_webhook enable row level security;
alter table private.dm_eventos enable row level security;
revoke all on public.dm_config, public.dm_conversaciones, public.dm_mensajes, public.dm_comentarios, public.dm_automaticos, public.dm_scripts, public.dm_analisis, public.dm_resumenes from anon, authenticated;
grant select on public.dm_config, public.dm_conversaciones, public.dm_mensajes, public.dm_scripts, public.dm_analisis, public.dm_resumenes to authenticated;
create policy "dm_config: el equipo de chats lee" on public.dm_config for select to authenticated using ((select private.dm_acceso()));
create policy "dm_conversaciones: el equipo de chats lee" on public.dm_conversaciones for select to authenticated using ((select private.dm_acceso()));
create policy "dm_mensajes: el equipo de chats lee" on public.dm_mensajes for select to authenticated using ((select private.dm_acceso()));
create policy "dm_scripts: el equipo de chats lee" on public.dm_scripts for select to authenticated using ((select private.dm_acceso()));
create policy "dm_analisis: solo admin" on public.dm_analisis for select to authenticated using ((select private.is_superadmin()));
create policy "dm_resumenes: solo admin" on public.dm_resumenes for select to authenticated using ((select private.is_superadmin()));

revoke all on function public.dm_anotar(jsonb, jsonb), public.dm_cambio(text, jsonb), public.dm_evento_nuevo(text), public.dm_evento_soltar(text), public.dm_webhook_dato(), public.dm_webhook_guardar(text, text), public.dm_comentario(jsonb),
  public.dm_envio_tomar(uuid, text, uuid, text, jsonb, text), public.dm_envio_listo(uuid, text, text), public.dm_analisis_tomar(text, integer),
  public.dm_ventana(timestamptz), public.dm_visto(text, boolean), public.dm_ficha(text, jsonb), public.dm_automatico(text, boolean), public.dm_configurar(jsonb), public.dm_script_guardar(jsonb), public.dm_script_borrar(uuid),
  public.dm_metricas(date, date, uuid), public.dm_script_metricas(date, date) from public, anon, authenticated;
grant execute on function public.dm_anotar(jsonb, jsonb), public.dm_cambio(text, jsonb), public.dm_evento_nuevo(text), public.dm_evento_soltar(text), public.dm_webhook_dato(), public.dm_webhook_guardar(text, text), public.dm_comentario(jsonb),
  public.dm_envio_tomar(uuid, text, uuid, text, jsonb, text), public.dm_envio_listo(uuid, text, text), public.dm_analisis_tomar(text, integer), public.dm_ventana(timestamptz),
  public.dm_metricas(date, date, uuid), public.dm_script_metricas(date, date) to service_role;
grant execute on function public.dm_visto(text, boolean), public.dm_ficha(text, jsonb), public.dm_automatico(text, boolean), public.dm_configurar(jsonb), public.dm_script_guardar(jsonb), public.dm_script_borrar(uuid),
  public.dm_metricas(date, date, uuid), public.dm_script_metricas(date, date) to authenticated;
revoke all on private.dm_webhook, private.dm_eventos from anon, authenticated;

-- Las fotos y videos que manda el equipo. Privado: Zernio los baja con un link que vence.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('dm-adjuntos', 'dm-adjuntos', false, 26214400, array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav']) on conflict (id) do nothing;

alter publication supabase_realtime add table public.dm_conversaciones, public.dm_mensajes, public.dm_analisis, public.dm_config;
