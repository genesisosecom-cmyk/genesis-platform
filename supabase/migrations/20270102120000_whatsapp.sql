-- =====================================================================
-- WhatsApp: los chats del número de la empresa adentro del admin, por Zernio. Mismo armado que Dm Instagram.
--
-- 1. Configuración: número, horario, meta de respuesta, links de agenda.
-- 2. Conversaciones y mensajes. Los escribe el servidor (webhook, importación y envíos);
--    el navegador los lee y cambia la ficha por funciones.
-- 3. Mandar: dentro de las 24 horas desde lo último que escribió el lead, texto libre;
--    pasado ese plazo, WhatsApp solo acepta una plantilla aprobada por Meta.
-- 4. Métricas.
--
-- Entran los mismos que en Dm Instagram: el superadmin y el setter habilitado (private.dm_acceso).
-- El lead se reconoce por el teléfono (los últimos diez dígitos, igual que las agendas). No crea leads.
-- Nada se prende acá: hasta que un admin conecte el número no entra ni sale nada.
-- Vuelta atrás: supabase/vuelta-atras/20270102120000_whatsapp.sql
-- =====================================================================

create function private.wa_exigir(p_admin boolean default false)
returns void language plpgsql stable set search_path = '' as $$
begin
  if (select auth.role()) = 'service_role' then return; end if;
  if not (case when p_admin then private.is_superadmin() else private.dm_acceso() end) then raise exception 'Tu usuario no puede hacer esto en WhatsApp.'; end if;
end;
$$;

-- ---------- 1. Configuración ----------
create table public.wa_config (
  id boolean primary key default true check (id),
  cuenta_id text,                                   -- el número en Zernio
  numero text,                                      -- como se muestra
  nombre text,
  estado text not null default 'sin_conectar' check (estado in ('sin_conectar', 'importando', 'conectada', 'pausada')),
  importado integer not null default 0,
  cursor_importacion text,
  sincronizado_en timestamptz,
  aviso text,                                       -- lo último que falló y tiene que ver una persona
  hora_desde time not null default '09:00',
  hora_hasta time not null default '21:00',
  meta_minutos integer not null default 60 check (meta_minutos between 1 and 1440),
  agenda_links text[] not null default array['widget/booking', 'calendly.com'],
  updated_at timestamptz not null default now(),
  check (hora_desde < hora_hasta)
);
insert into public.wa_config (id) values (true);
create table private.wa_webhook (id boolean primary key default true check (id), webhook_id text, secreto text not null);
create table private.wa_eventos (id text primary key, recibido_en timestamptz not null default now());

-- ---------- 2. Conversaciones y mensajes ----------
create table public.wa_conversaciones (
  id text primary key,                              -- id en Zernio
  cuenta_id text not null,
  persona_id text,                                  -- el id de WhatsApp de la persona (BSUID o teléfono)
  telefono text,                                    -- solo dígitos, con código de país. Puede faltar si usa nombre de usuario
  usuario text,                                     -- nombre de usuario de WhatsApp, si tiene
  nombre text not null default '',
  foto text,
  grupo boolean not null default false,
  bloqueado boolean not null default false,
  -- Se calculan solos con los mensajes
  empezo_en timestamptz,
  ultimo_en timestamptz,
  ultimo_texto text not null default '',
  ultimo_de text check (ultimo_de in ('lead', 'setter', 'whatsapp', 'automatico')),
  ultimo_lead_en timestamptz,                       -- de acá sale la ventana de 24 horas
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
  agenda_desde timestamptz,                         -- alguien lo sacó de "Agendó": solo cuenta una cita posterior
  setter_id uuid references public.sales_reps (id) on delete set null,
  notas text not null default '' check (length(notas) <= 4000),
  archivada boolean not null default false,
  lead_id uuid references public.leads (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wa_conversaciones_ultimo_idx on public.wa_conversaciones (archivada, ultimo_en desc);
create index wa_conversaciones_empezo_idx on public.wa_conversaciones (empezo_en);
create index wa_conversaciones_tel_idx on public.wa_conversaciones (right(telefono, 10));
create index wa_conversaciones_setter_idx on public.wa_conversaciones (setter_id);
create index wa_conversaciones_lead_idx on public.wa_conversaciones (lead_id);
create index if not exists leads_phone10_idx on public.leads (right(phone, 10));
create trigger wa_conversaciones_touch before update on public.wa_conversaciones for each row execute function private.touch_updated_at();

create function private.wa_conversacion_antes()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.etapa is distinct from old.etapa and (old.etapa = 'agendado' or new.etapa = 'descartado') then new.agenda_desde := now(); end if;
  return new;
end;
$$;
create trigger wa_conversaciones_agenda before update of etapa on public.wa_conversaciones for each row execute function private.wa_conversacion_antes();

create table public.wa_mensajes (
  id text primary key,                              -- id en WhatsApp; "local:<clave>" mientras se manda
  conversacion_id text not null references public.wa_conversaciones (id) on delete cascade,
  -- lead: la otra persona. setter: salió de este módulo. whatsapp: lo escribió alguien en el celular. automatico: respuesta programada.
  de text not null check (de in ('lead', 'setter', 'whatsapp', 'automatico')),
  autor uuid references public.sales_reps (id) on delete set null,
  autor_nombre text,
  texto text not null default '',
  adjuntos jsonb not null default '[]'::jsonb check (jsonb_typeof(adjuntos) = 'array'),      -- [{tipo, url, path, nombre, i}]
  botones jsonb not null default '[]'::jsonb check (jsonb_typeof(botones) = 'array'),
  plantilla text,                                   -- el nombre de la plantilla, si salió una
  responde_a text,
  reacciones jsonb not null default '[]'::jsonb check (jsonb_typeof(reacciones) = 'array'),  -- [{emoji, de}]
  en timestamptz not null,
  entregado_en timestamptz,
  leido_en timestamptz,
  editado boolean not null default false,
  borrado boolean not null default false,
  sin_contenido boolean not null default false,
  estado text not null default 'enviado' check (estado in ('enviando', 'enviado', 'fallo')),
  error text,
  clave uuid unique,                                -- Idempotency-Key: un reintento no manda dos veces
  created_at timestamptz not null default now()
);
create index wa_mensajes_chat_idx on public.wa_mensajes (conversacion_id, en);
create index wa_mensajes_en_idx on public.wa_mensajes (en);
create index wa_mensajes_autor_idx on public.wa_mensajes (autor);

/** Pone al día lo que sale de los mensajes: último, sin leer, etapa automática y lead. */
create function private.wa_recalcular(p_conv text)
returns void language plpgsql set search_path = '' as $$
declare
  c public.wa_conversaciones;
  u public.wa_mensajes;
  v_links text[];
  v_link timestamptz;
  v_contesto boolean;
  v_auto text;
  v_rango constant text[] := array['nuevo', 'conversando', 'calificado', 'link_enviado', 'agendado'];
begin
  select * into c from public.wa_conversaciones where id = p_conv for update;
  if not found then return; end if;
  select agenda_links into v_links from public.wa_config;
  select * into u from public.wa_mensajes where conversacion_id = p_conv and estado <> 'fallo' order by en desc, created_at desc limit 1;
  select min(en), min(en) filter (where de = 'lead'), max(en) filter (where de = 'lead'), min(en) filter (where de in ('setter', 'whatsapp'))
    into c.empezo_en, c.primer_lead_en, c.ultimo_lead_en, c.primer_humano_en
    from public.wa_mensajes where conversacion_id = p_conv and estado <> 'fallo';
  select count(*) into c.sin_leer from public.wa_mensajes where conversacion_id = p_conv and de = 'lead' and en > coalesce(c.visto_en, '-infinity');
  select min(m.en) into v_link from public.wa_mensajes m
    where m.conversacion_id = p_conv and m.de <> 'lead' and m.estado <> 'fallo'
      and exists (select 1 from unnest(v_links) l where trim(l) <> '' and position(lower(l) in lower(m.texto || m.botones::text)) > 0);
  v_contesto := exists (select 1 from public.wa_mensajes where conversacion_id = p_conv and de = 'lead' and en > c.primer_humano_en);
  -- Quién es en el CRM, por el teléfono: con o sin 54 y 9 adelante es el mismo número.
  if c.lead_id is null and length(c.telefono) >= 10 and not c.grupo then
    select l.id into c.lead_id from public.leads l where right(l.phone, 10) = right(c.telefono, 10) and length(l.phone) >= 10 order by l.created_at desc limit 1;
  end if;
  -- Agendó si tiene una cita hecha mientras hablaban (14 días), y no si una persona ya la descartó.
  if c.agendo_en is null and c.lead_id is not null then
    select min(g.created_at) into c.agendo_en from public.ghl_appointments g
      where g.lead_id = c.lead_id and lower(coalesce(g.status, '')) not in ('cancelled', 'canceled', 'invalid') and g.created_at > coalesce(c.agenda_desde, '-infinity')
        and exists (select 1 from public.wa_mensajes m where m.conversacion_id = p_conv and m.de = 'lead' and m.en between g.created_at - interval '14 days' and g.created_at + interval '1 hour');
  end if;
  c.link_enviado_en := coalesce(c.link_enviado_en, v_link);
  -- La etapa avanza sola y nunca retrocede. Si la puso una persona, solo la mueve una llamada agendada.
  v_auto := case when c.agendo_en is not null then 'agendado' when c.link_enviado_en is not null then 'link_enviado' when v_contesto then 'conversando' else 'nuevo' end;
  if (not c.etapa_manual and array_position(v_rango, v_auto) > array_position(v_rango, c.etapa)) or (v_auto = 'agendado' and c.etapa <> 'agendado') then c.etapa := v_auto; end if;
  update public.wa_conversaciones set
    empezo_en = c.empezo_en, primer_lead_en = c.primer_lead_en, ultimo_lead_en = c.ultimo_lead_en, primer_humano_en = c.primer_humano_en, sin_leer = c.sin_leer,
    ultimo_en = coalesce(u.en, ultimo_en), ultimo_de = coalesce(u.de, ultimo_de),
    ultimo_texto = case when u.id is null then ultimo_texto when u.borrado then 'Mensaje eliminado' when trim(u.texto) <> '' then left(u.texto, 200)
      when u.adjuntos <> '[]' then case u.adjuntos -> 0 ->> 'tipo' when 'image' then 'Foto' when 'video' then 'Video' when 'audio' then 'Audio' when 'sticker' then 'Sticker' else 'Archivo' end
      else 'Mensaje' end,
    lead_id = c.lead_id, agendo_en = c.agendo_en, link_enviado_en = c.link_enviado_en, etapa = c.etapa
  where id = p_conv;
end;
$$;

/** Guarda un chat y sus mensajes. Es la única entrada desde WhatsApp: repetir la misma llamada no duplica nada. */
create function public.wa_anotar(p_conv jsonb, p_msgs jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_id text := p_conv ->> 'id';
begin
  if coalesce(v_id, '') = '' then raise exception 'Falta el id de la conversación.'; end if;
  insert into public.wa_conversaciones as d (id, cuenta_id, persona_id, telefono, usuario, nombre, foto, grupo, bloqueado, visto_en, archivada)
  values (v_id, p_conv ->> 'cuenta_id', p_conv ->> 'persona_id', nullif(regexp_replace(coalesce(p_conv ->> 'telefono', ''), '\D', '', 'g'), ''), p_conv ->> 'usuario',
    coalesce(p_conv ->> 'nombre', ''), p_conv ->> 'foto', coalesce((p_conv ->> 'grupo')::boolean, false), coalesce((p_conv ->> 'bloqueado')::boolean, false),
    (p_conv ->> 'visto_en')::timestamptz, coalesce((p_conv ->> 'archivada')::boolean, false))
  on conflict (id) do update set
    persona_id = coalesce(excluded.persona_id, d.persona_id), telefono = coalesce(excluded.telefono, d.telefono), usuario = coalesce(excluded.usuario, d.usuario),
    nombre = case when excluded.nombre <> '' then excluded.nombre else d.nombre end, foto = coalesce(excluded.foto, d.foto),
    grupo = excluded.grupo or d.grupo, bloqueado = case when p_conv ? 'bloqueado' then excluded.bloqueado else d.bloqueado end,
    -- Escribió de nuevo: vuelve a la bandeja.
    archivada = d.archivada and not exists (select 1 from jsonb_array_elements(p_msgs) m where m ->> 'de' = 'lead' and (m ->> 'en')::timestamptz > coalesce(d.ultimo_en, '-infinity'));
  insert into public.wa_mensajes as m (id, conversacion_id, de, texto, adjuntos, botones, plantilla, responde_a, reacciones, en, entregado_en, leido_en, editado, borrado, sin_contenido)
  select x ->> 'id', v_id, x ->> 'de',
    coalesce(x ->> 'texto', ''), coalesce(x -> 'adjuntos', '[]'), coalesce(x -> 'botones', '[]'), x ->> 'plantilla', x ->> 'responde_a', coalesce(x -> 'reacciones', '[]'),
    (x ->> 'en')::timestamptz, (x ->> 'entregado_en')::timestamptz, (x ->> 'leido_en')::timestamptz,
    coalesce((x ->> 'editado')::boolean, false), coalesce((x ->> 'borrado')::boolean, false), coalesce((x ->> 'sin_contenido')::boolean, false)
  from jsonb_array_elements(p_msgs) x
  where coalesce(x ->> 'id', '') <> '' and x ->> 'de' in ('lead', 'setter', 'whatsapp', 'automatico')
  on conflict (id) do update set
    -- Lo que salió de este módulo sigue siendo de quien lo mandó; un archivo ya guardado no se pisa.
    texto = case when excluded.borrado then m.texto when excluded.texto <> '' then excluded.texto else m.texto end,
    adjuntos = case when excluded.adjuntos <> '[]' and not exists (select 1 from jsonb_array_elements(m.adjuntos) a where a ? 'path') then excluded.adjuntos else m.adjuntos end,
    reacciones = case when excluded.reacciones <> '[]' then excluded.reacciones else m.reacciones end,
    entregado_en = coalesce(m.entregado_en, excluded.entregado_en), leido_en = coalesce(m.leido_en, excluded.leido_en),
    editado = m.editado or excluded.editado, borrado = m.borrado or excluded.borrado;
  perform private.wa_recalcular(v_id);
end;
$$;

/** Cambios sueltos de un mensaje que ya está: entregado, visto, falló, reacción, edición o borrado. */
create function public.wa_cambio(p_msg text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.wa_mensajes;
begin
  select * into m from public.wa_mensajes where id = p_msg for update;
  if not found then return; end if;
  -- "Visto" y "entregado" valen para todo lo anterior.
  if p ? 'leido_en' then
    update public.wa_mensajes set leido_en = (p ->> 'leido_en')::timestamptz, entregado_en = coalesce(entregado_en, (p ->> 'leido_en')::timestamptz)
      where conversacion_id = m.conversacion_id and de <> 'lead' and leido_en is null and en <= m.en;
  end if;
  if p ? 'entregado_en' then
    update public.wa_mensajes set entregado_en = (p ->> 'entregado_en')::timestamptz where conversacion_id = m.conversacion_id and de <> 'lead' and entregado_en is null and en <= m.en;
  end if;
  update public.wa_mensajes set
    texto = coalesce(p ->> 'texto', texto), editado = editado or p ? 'texto', borrado = borrado or coalesce((p ->> 'borrado')::boolean, false),
    estado = case when p ? 'fallo' then 'fallo' else estado end, error = case when p ? 'fallo' then left(p ->> 'fallo', 300) else error end,
    reacciones = case when p ? 'reaccion_de' then
      coalesce((select jsonb_agg(r) from jsonb_array_elements(reacciones) r where r ->> 'de' <> p ->> 'reaccion_de'), '[]')
      || case when coalesce(p ->> 'emoji', '') <> '' then jsonb_build_array(jsonb_build_object('emoji', p ->> 'emoji', 'de', p ->> 'reaccion_de')) else '[]' end else reacciones end
  where id = p_msg;
  perform private.wa_recalcular(m.conversacion_id);
end;
$$;

/** WhatsApp borra los archivos que llegan: el servidor los baja al recibirlos y los deja acá. */
create function public.wa_adjunto_guardado(p_msg text, p_i integer, p_path text)
returns void language sql security definer set search_path = '' as $$
  update public.wa_mensajes set adjuntos = (select coalesce(jsonb_agg(case when (a ->> 'i')::integer = p_i then a || jsonb_build_object('path', p_path) else a end order by n), '[]')
    from jsonb_array_elements(adjuntos) with ordinality t(a, n)) where id = p_msg;
$$;

create function public.wa_evento_nuevo(p_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from private.wa_eventos where recibido_en < now() - interval '7 days';
  insert into private.wa_eventos (id) values (p_id) on conflict do nothing;
  return found;
end;
$$;
create function public.wa_evento_soltar(p_id text) returns void language sql security definer set search_path = '' as $$ delete from private.wa_eventos where id = p_id $$;
create function public.wa_webhook_dato() returns jsonb language sql stable security definer set search_path = '' as $$ select to_jsonb(w) - 'id' from private.wa_webhook w $$;
create function public.wa_webhook_guardar(p_webhook text, p_secreto text) returns void language sql security definer set search_path = '' as $$
  insert into private.wa_webhook (webhook_id, secreto) values (p_webhook, p_secreto) on conflict (id) do update set webhook_id = excluded.webhook_id, secreto = excluded.secreto;
$$;

-- ---------- 3. Mandar ----------
/** libre: 24 horas desde lo último que escribió. plantilla: pasado eso, solo una plantilla aprobada. */
create function public.wa_ventana(p_ultimo timestamptz)
returns text language sql stable set search_path = '' as $$
  select case when p_ultimo > now() - interval '24 hours' then 'libre' else 'plantilla' end;
$$;

/** Anota un mensaje antes de mandarlo. Con la misma clave devuelve el que ya estaba y `nuevo` en falso. */
create function public.wa_envio_tomar(p_usuario uuid, p_conv text, p_clave uuid, p_texto text, p_adjuntos jsonb default '[]', p_responde text default null, p_plantilla text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.wa_conversaciones;
  m public.wa_mensajes;
  r public.sales_reps;
  v_nombre text;
  v_nuevo boolean := true;
begin
  select * into c from public.wa_conversaciones where id = p_conv for update;
  if not found then raise exception 'Ese chat ya no está.'; end if;
  if c.grupo then raise exception 'Los grupos se contestan desde el celular.'; end if;
  if public.wa_ventana(c.ultimo_lead_en) = 'plantilla' and p_plantilla is null then
    raise exception 'Pasaron más de 24 horas desde lo último que escribió: WhatsApp solo deja mandar una plantilla aprobada.';
  end if;
  if trim(coalesce(p_texto, '')) = '' and p_adjuntos = '[]' then raise exception 'El mensaje está vacío.'; end if;
  if length(p_texto) > 4096 then raise exception 'WhatsApp acepta hasta 4.096 caracteres por mensaje.'; end if;
  select * into m from public.wa_mensajes where clave = p_clave;
  if found then
    if m.conversacion_id <> p_conv then raise exception 'Esa clave es de otro mensaje.'; end if;
    if m.estado = 'enviado' then v_nuevo := false; else update public.wa_mensajes set estado = 'enviando', error = null where id = m.id returning * into m; end if;
  else
    select * into r from public.sales_reps where profile_id = p_usuario;
    select coalesce(r.name, nullif(full_name, ''), email) into v_nombre from public.profiles where id = p_usuario;
    insert into public.wa_mensajes (id, conversacion_id, de, autor, autor_nombre, texto, adjuntos, plantilla, responde_a, en, estado, clave)
      values ('local:' || p_clave, p_conv, 'setter', r.id, v_nombre, coalesce(p_texto, ''), p_adjuntos, p_plantilla, p_responde, now(), 'enviando', p_clave) returning * into m;
    update public.wa_conversaciones set setter_id = coalesce(setter_id, r.id), visto_en = now() where id = p_conv;
  end if;
  perform private.wa_recalcular(p_conv);
  return jsonb_build_object('nuevo', v_nuevo, 'id', m.id, 'ventana', public.wa_ventana(c.ultimo_lead_en), 'cuenta_id', c.cuenta_id);
end;
$$;

create function public.wa_envio_listo(p_clave uuid, p_id text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.wa_mensajes;
begin
  select * into m from public.wa_mensajes where clave = p_clave for update;
  if not found then return; end if;
  if p_error is not null then
    update public.wa_mensajes set estado = 'fallo', error = left(p_error, 300) where clave = p_clave;
  else
    -- El aviso pudo llegar antes que la respuesta del envío: queda uno solo, con lo que ya se sabía de él.
    update public.wa_mensajes w set entregado_en = coalesce(w.entregado_en, o.entregado_en), leido_en = coalesce(w.leido_en, o.leido_en)
      from public.wa_mensajes o where w.clave = p_clave and o.id = p_id and o.clave is distinct from p_clave;
    delete from public.wa_mensajes where id = p_id and clave is distinct from p_clave;
    update public.wa_mensajes set id = coalesce(p_id, id), estado = 'enviado', error = null where clave = p_clave;
  end if;
  perform private.wa_recalcular(m.conversacion_id);
end;
$$;

-- ---------- Lo que cambia el equipo desde la pantalla ----------
create function public.wa_visto(p_conv text, p_visto boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_exigir();
  update public.wa_conversaciones set visto_en = case when p_visto then now() else ultimo_lead_en - interval '1 millisecond' end where id = p_conv;
  perform private.wa_recalcular(p_conv);
end;
$$;

create function public.wa_ficha(p_conv text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_etapa text := p ->> 'etapa';
begin
  perform private.wa_exigir();
  update public.wa_conversaciones set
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

/** Lo que la ficha muestra del lead. El setter no lee la tabla de leads: lo recibe por acá. */
create function public.wa_lead(p_conv text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.wa_conversaciones;
  l public.leads;
  ll public.lead_launches;
begin
  perform private.wa_exigir();
  select * into c from public.wa_conversaciones where id = p_conv;
  if c.lead_id is null then return null; end if;
  select * into l from public.leads where id = c.lead_id;
  select * into ll from public.lead_launches where lead_id = c.lead_id order by created_at desc limit 1;
  return jsonb_build_object('lead_id', l.id, 'id', ll.id, 'nombre', l.full_name, 'email', l.email, 'instagram', l.instagram, 'etapa', ll.stage, 'fuente', ll.source,
    'lanzamiento', (select name from public.launches where id = ll.launch_id));
end;
$$;

create function public.wa_configurar(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.wa_exigir(true);
  update public.wa_config set
    hora_desde = coalesce((p ->> 'hora_desde')::time, hora_desde), hora_hasta = coalesce((p ->> 'hora_hasta')::time, hora_hasta),
    meta_minutos = coalesce((p ->> 'meta_minutos')::integer, meta_minutos),
    agenda_links = case when p ? 'agenda_links' then array(select trim(x) from jsonb_array_elements_text(p -> 'agenda_links') x where length(trim(x)) > 3) else agenda_links end,
    updated_at = now()
  where id;   -- PostgREST frena los update sin where
  -- Con otros links, la etapa "Link enviado" se recalcula.
  if p ? 'agenda_links' then perform private.wa_recalcular(id) from public.wa_conversaciones where link_enviado_en is null and ultimo_en > now() - interval '30 days'; end if;
end;
$$;

-- ---------- 4. Métricas ----------
/** Los números de los chats que empezaron entre dos fechas (hora argentina, las dos incluidas). */
create function public.wa_metricas(p_desde date, p_hasta date, p_setter uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cfg public.wa_config;
  v_desde timestamptz := p_desde::timestamp at time zone 'America/Argentina/Buenos_Aires';
  v_hasta timestamptz := (p_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';
  r jsonb;
begin
  perform private.wa_exigir(true);
  select * into cfg from public.wa_config;
  with casos as (
    select c.*, (c.empezo_en at time zone 'America/Argentina/Buenos_Aires')::date as dia,
      exists (select 1 from public.wa_mensajes m where m.conversacion_id = c.id and m.de in ('setter', 'whatsapp') and m.estado <> 'fallo' and m.en > c.primer_lead_en) as atendido,
      exists (select 1 from public.wa_mensajes m where m.conversacion_id = c.id and m.de = 'lead' and m.en > c.primer_humano_en) as siguio
    from public.wa_conversaciones c where not c.grupo and c.empezo_en >= v_desde and c.empezo_en < v_hasta and (p_setter is null or c.setter_id = p_setter)
  ), marcado as (
    -- Cada tanda de mensajes del lead abre una espera; la cierra lo primero que escribe una persona del equipo.
    select m.conversacion_id, m.en, m.de, m.autor, m.autor_nombre,
      lag(m.de) over w as antes, count(*) filter (where m.de <> 'lead') over (partition by m.conversacion_id order by m.en, m.created_at rows between unbounded preceding and 1 preceding) as tanda
    from public.wa_mensajes m join public.wa_conversaciones c on c.id = m.conversacion_id
    where not c.grupo and m.estado <> 'fallo' and m.en >= v_desde - interval '7 days' and m.en < v_hasta and (p_setter is null or c.setter_id = p_setter)
    window w as (partition by m.conversacion_id order by m.en, m.created_at)
  ), esperas as (
    select h.conversacion_id, h.en, h.autor, coalesce(h.autor_nombre, 'Desde el celular') as quien,
      greatest(0, extract(epoch from h.en - private.dm_desde_turno((select min(l.en) from marcado l where l.conversacion_id = h.conversacion_id and l.de = 'lead' and l.tanda = h.tanda), cfg.hora_desde, cfg.hora_hasta)) / 60) as minutos
    from marcado h where h.de in ('setter', 'whatsapp') and h.antes = 'lead' and h.en >= v_desde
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
    'con_lead', (select count(*) from casos where lead_id is not null),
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
    'equipo', (select coalesce(jsonb_agg(to_jsonb(x) order by x.respuestas desc), '[]') from (
      select quien, count(*) as respuestas, count(distinct conversacion_id) as chats, percentile_cont(0.5) within group (order by minutos) as mediana from esperas group by 1) x),
    'plantillas', (select count(*) from public.wa_mensajes w join public.wa_conversaciones c on c.id = w.conversacion_id where w.plantilla is not null and w.estado <> 'fallo' and w.en >= v_desde and w.en < v_hasta and (p_setter is null or c.setter_id = p_setter)),
    'automaticos', (select count(*) from marcado where de = 'automatico' and en >= v_desde),
    'a_mano', (select count(*) from marcado where de in ('setter', 'whatsapp') and en >= v_desde),
    'esperando', (select count(*) from public.wa_conversaciones where not grupo and ultimo_de = 'lead' and not archivada and etapa <> 'descartado' and ultimo_lead_en > now() - interval '7 days' and (p_setter is null or setter_id = p_setter)),
    'por_vencer', (select count(*) from public.wa_conversaciones where not grupo and ultimo_de = 'lead' and not archivada and etapa <> 'descartado' and ultimo_lead_en between now() - interval '24 hours' and now() - interval '18 hours' and (p_setter is null or setter_id = p_setter))
  ) into r;
  return r;
end;
$$;

-- ---------- El reloj ----------
create function private.wa_hay_trabajo()
returns boolean language sql stable set search_path = '' as $$ select estado in ('importando', 'conectada') from public.wa_config $$;

-- ---------- Permisos ----------
alter table public.wa_config enable row level security;
alter table public.wa_conversaciones enable row level security;
alter table public.wa_mensajes enable row level security;
alter table private.wa_webhook enable row level security;
alter table private.wa_eventos enable row level security;
revoke all on public.wa_config, public.wa_conversaciones, public.wa_mensajes from anon, authenticated;
grant select on public.wa_config, public.wa_conversaciones, public.wa_mensajes to authenticated;
create policy "wa_config: el equipo de chats lee" on public.wa_config for select to authenticated using ((select private.dm_acceso()));
create policy "wa_conversaciones: el equipo de chats lee" on public.wa_conversaciones for select to authenticated using ((select private.dm_acceso()));
create policy "wa_mensajes: el equipo de chats lee" on public.wa_mensajes for select to authenticated using ((select private.dm_acceso()));
revoke all on function private.wa_exigir(boolean), private.wa_recalcular(text), private.wa_hay_trabajo(), private.wa_conversacion_antes() from public, anon, authenticated;
revoke all on function public.wa_anotar(jsonb, jsonb), public.wa_cambio(text, jsonb), public.wa_adjunto_guardado(text, integer, text), public.wa_evento_nuevo(text), public.wa_evento_soltar(text),
  public.wa_webhook_dato(), public.wa_webhook_guardar(text, text), public.wa_envio_tomar(uuid, text, uuid, text, jsonb, text, text), public.wa_envio_listo(uuid, text, text), public.wa_ventana(timestamptz),
  public.wa_visto(text, boolean), public.wa_ficha(text, jsonb), public.wa_lead(text), public.wa_configurar(jsonb), public.wa_metricas(date, date, uuid) from public, anon, authenticated;
grant execute on function public.wa_anotar(jsonb, jsonb), public.wa_cambio(text, jsonb), public.wa_adjunto_guardado(text, integer, text), public.wa_evento_nuevo(text), public.wa_evento_soltar(text),
  public.wa_webhook_dato(), public.wa_webhook_guardar(text, text), public.wa_envio_tomar(uuid, text, uuid, text, jsonb, text, text), public.wa_envio_listo(uuid, text, text), public.wa_ventana(timestamptz),
  public.wa_metricas(date, date, uuid) to service_role;
grant execute on function public.wa_visto(text, boolean), public.wa_ficha(text, jsonb), public.wa_lead(text), public.wa_configurar(jsonb), public.wa_metricas(date, date, uuid) to authenticated;
revoke all on private.wa_webhook, private.wa_eventos from anon, authenticated;
-- Los archivos: los que manda el equipo y los que llegan (WhatsApp los borra). Privado: se ven con un link que vence.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('wa-adjuntos', 'wa-adjuntos', false, 104857600, null) on conflict (id) do nothing;
alter publication supabase_realtime add table public.wa_conversaciones, public.wa_mensajes, public.wa_config;
