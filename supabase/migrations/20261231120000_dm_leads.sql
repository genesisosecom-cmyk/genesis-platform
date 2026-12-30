-- =====================================================================
-- Los leads de Instagram se cargan solos en Leads, dentro de Orgánico.
--
-- Regla: es lead quien escribió por Dm, contestó una historia o tocó un botón desde que empezó el ciclo.
-- Quien solo comenta no entra. Una persona del equipo puede sumar o sacar a cualquiera desde la ficha del chat.
--
-- 1. Interruptor (viene apagado) y cuentas que no son leads.
-- 2. La etapa del chat y la del lead se siguen una a la otra, y las notas son una sola.
-- 3. Una persona es un solo lead: se la reconoce por usuario, mail o teléfono, y si resulta ser alguien
--    que ya estaba, se une. Lo que cambió una persona no se pisa.
-- 4. Lo automático nunca frena un mensaje ni una agenda: si falla, queda en el registro y se reintenta con el próximo mensaje.
-- Vuelta atrás: supabase/vuelta-atras/20261231120000_dm_leads.sql
-- =====================================================================

alter table public.dm_config
  add column leads_auto boolean not null default false,
  add column no_leads text[] not null default '{}';          -- usuarios del equipo, sin @
alter table public.dm_conversaciones
  add column es_lead boolean,                                -- null = según la regla. Lo que decide una persona gana
  add column agenda_desde timestamptz;                       -- alguien lo sacó de "Agendó": solo cuenta una cita posterior

-- ---------- Etapas: la del chat y la del lead ----------
create function private.dm_stage_de(p_etapa text)
returns text language sql immutable set search_path = '' as $$
  select case p_etapa when 'nuevo' then 'Palabra recibida' when 'conversando' then 'En conversación' when 'calificado' then 'Calificado'
    when 'link_enviado' then 'Calificado' when 'agendado' then 'Llamada agendada' when 'descartado' then 'No califica' end;
$$;
/** Las etapas del chat que no contradicen a la del lead. La primera es la que toma el chat si la suya no va. */
create function private.dm_etapas_de(p_stage text)
returns text[] language sql immutable set search_path = '' as $$
  select case when p_stage in ('Palabra recibida', 'Nuevo') then array['nuevo'] when p_stage = 'En conversación' then array['conversando']
    when p_stage in ('Calificado', 'Aplicó') then array['calificado', 'link_enviado']
    when p_stage in ('Llamada agendada', 'Cerró OS', 'Cerró Lite', 'No cerró') then array['agendado']
    when p_stage = 'Nutrición' then array['conversando', 'nuevo', 'calificado', 'link_enviado', 'agendado'] when p_stage = 'No califica' then array['descartado'] end;
$$;
/** El renglón del lead en Orgánico. Se queda en el ciclo en el que entró. */
create function private.dm_ll(p_lead uuid)
returns public.lead_launches language sql stable set search_path = '' as $$
  select ll.* from public.lead_launches ll join public.launches l on l.id = ll.launch_id join public.funnels f on f.id = l.funnel_id
  where ll.lead_id = p_lead and f.kind = 'evergreen' order by ll.created_at desc limit 1;
$$;
create function private.dm_ciclo()
returns public.launches language sql stable set search_path = '' as $$
  select l.* from public.launches l join public.funnels f on f.id = l.funnel_id where l.is_current and f.active and f.kind = 'evergreen' order by f.sort limit 1;
$$;
/** Cuándo escribió por primera vez en el ciclo. Que lo mencionen en una historia no es escribir. */
create function private.dm_entro(p_conv text, p_desde timestamptz)
returns timestamptz language sql stable set search_path = '' as $$
  select min(en) from public.dm_mensajes where conversacion_id = p_conv and de = 'lead' and en >= coalesce(p_desde, '-infinity') and coalesce(historia ->> 'tipo', '') <> 'mencion';
$$;
create function private.dm_fuera(c public.dm_conversaciones, cfg public.dm_config)
returns boolean language sql immutable set search_path = '' as $$
  select case when c.es_lead is not null then not c.es_lead
    else coalesce(private.norm_instagram(c.usuario) = private.norm_instagram(cfg.usuario), false) or coalesce(private.norm_instagram(c.usuario) = any (cfg.no_leads), false) end;
$$;

-- ---------- Una persona, un lead ----------
/** Junta en `p_a` un lead que solo tenía Instagram. Se mudan su etapa, historial, llamadas y chats. */
create function private.lead_unir(p_de uuid, p_a uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  d public.leads;
  a public.leads;
  x public.lead_launches;
  y public.lead_launches;
  v_antes text := coalesce(current_setting('dm.sync', true), '');
begin
  if p_de = p_a then return false; end if;
  perform 1 from public.leads where id in (p_de, p_a) order by id for update;
  select * into d from public.leads where id = p_de;
  select * into a from public.leads where id = p_a;
  -- Solo cuando no hay dudas: el que se muda no tiene otro contacto y el que queda no tiene otro Instagram.
  if d.id is null or a.id is null or d.email is not null or d.phone is not null or a.instagram is not null then return false; end if;
  perform set_config('dm.sync', '1', true);
  for x in select * from public.lead_launches where lead_id = p_de loop
    select * into y from public.lead_launches where lead_id = p_a and launch_id = x.launch_id for update;
    if y.id is null then
      update public.lead_launches set lead_id = p_a, updated_at = now() where id = x.id;
    else
      update public.sales_calls set lead_launch_id = y.id where lead_launch_id = x.id;
      update public.sales_reports set lead_launch_id = y.id where lead_launch_id = x.id;
      update public.wa_preventa set lead_launch_id = y.id where lead_launch_id = x.id;
      update public.lead_launches set
        entry_keyword = coalesce(y.entry_keyword, x.entry_keyword), entry_channel = coalesce(y.entry_channel, x.entry_channel), entry_content_id = coalesce(y.entry_content_id, x.entry_content_id),
        sdr_notes = case when coalesce(trim(x.sdr_notes), '') = '' or x.sdr_notes = y.sdr_notes then y.sdr_notes else concat_ws(E'\n', nullif(trim(y.sdr_notes), ''), x.sdr_notes) end,
        subavatar = coalesce(y.subavatar, x.subavatar), pain = coalesce(y.pain, x.pain), quote = coalesce(y.quote, x.quote), sells_today = coalesce(y.sells_today, x.sells_today),
        sells_what = coalesce(y.sells_what, x.sells_what), repurchase_cycle = coalesce(y.repurchase_cycle, x.repurchase_cycle), capital = coalesce(y.capital, x.capital),
        wanted_when = coalesce(y.wanted_when, x.wanted_when), lane = coalesce(y.lane, x.lane), califica = coalesce(y.califica, x.califica), updated_at = now()
      where id = y.id;
      delete from public.lead_launches where id = x.id;
    end if;
  end loop;
  update public.lead_events set lead_id = p_a where lead_id = p_de;
  update public.lead_pending_events set lead_id = p_a where lead_id = p_de;
  update public.wa_preventa set lead_id = p_a where lead_id = p_de;
  update public.ghl_appointments set lead_id = p_a where lead_id = p_de;
  update public.fathom_calls set lead_id = p_a where lead_id = p_de;
  update public.webinar_attendance set lead_id = p_a where lead_id = p_de;
  update public.dm_conversaciones set lead_id = p_a where lead_id = p_de;
  delete from public.leads where id = p_de;
  update public.leads set instagram = d.instagram, full_name = case when full_name = '' then d.full_name else full_name end, sdr_id = coalesce(sdr_id, d.sdr_id), updated_at = now() where id = p_a;
  insert into public.lead_events (lead_id, launch_id, kind, summary, created_by_name) values (p_a, (private.dm_ll(p_a)).launch_id, 'dm', 'Es la misma persona que escribió por Instagram (@' || d.instagram || '): quedaron en un solo lead', 'Instagram');
  perform set_config('dm.sync', v_antes, true);
  return true;
end;
$$;

/** Anota el mail y el teléfono de un lead. Si ya eran de otro, los une. Devuelve el lead que quedó. */
create function private.dm_contactar(p_lead uuid, p_email text, p_phone text, p_guardar_tel boolean)
returns uuid language plpgsql set search_path = '' as $$
declare
  l public.leads;
  o uuid;
begin
  if p_email is not null then
    select * into l from public.leads where id = p_lead;
    select id into o from public.leads where email = p_email;
    if o is null then
      if l.email is null then update public.leads set email = p_email, updated_at = now() where id = p_lead; end if;
    elsif o <> p_lead then
      if private.lead_unir(p_lead, o) then p_lead := o; else update public.leads set possible_duplicate = true where id = p_lead and not possible_duplicate; end if;
    end if;
  end if;
  if length(p_phone) between 10 and 15 then
    select * into l from public.leads where id = p_lead;
    -- Con o sin 54 y 9 adelante es el mismo número: se comparan los últimos diez, igual que las agendas.
    o := null;
    select id into o from public.leads where right(phone, 10) = right(p_phone, 10) and length(phone) >= 8 order by (id = p_lead) desc, created_at limit 1;
    if o is null then
      if l.phone is null and p_guardar_tel then update public.leads set phone = p_phone, updated_at = now() where id = p_lead; end if;
    elsif o <> p_lead then
      if private.lead_unir(p_lead, o) then p_lead := o; else update public.leads set possible_duplicate = true where id = p_lead and not possible_duplicate; end if;
    end if;
  end if;
  return p_lead;
end;
$$;

/** El mail y el teléfono que la persona escribió en el chat. Si escribió más de uno, no se adivina cuál es el suyo. */
create function private.dm_contacto_del_chat(p_conv text, out email text, out phone text, out guardar boolean)
language plpgsql stable set search_path = '' as $$
declare
  v text[];
begin
  select array_agg(distinct lower(e[1])) into v from public.dm_mensajes m, regexp_matches(m.texto, '([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})', 'g') e where m.conversacion_id = p_conv and m.de = 'lead' and not m.borrado;
  if cardinality(v) = 1 then email := v[1]; end if;
  select array_agg(distinct (case when e[1] like '+%' then '+' else '' end) || regexp_replace(e[1], '\D', '', 'g')) into v
    from public.dm_mensajes m, regexp_matches(m.texto, '(\+?\d[\d ().-]{8,20}\d)', 'g') e where m.conversacion_id = p_conv and m.de = 'lead' and not m.borrado and length(regexp_replace(e[1], '\D', '', 'g')) between 10 and 15;
  if cardinality(v) = 1 then
    phone := ltrim(v[1], '+');
    -- Para guardarlo tiene que venir con código de país: un número suelto puede ser un precio.
    guardar := v[1] like '+%' or v[1] ~ '^549\d{10}$';
  end if;
end;
$$;

-- ---------- Del chat a Leads ----------
/** Crea o actualiza el lead de un chat. `p_etapa` y `p_notas`: qué acaba de cambiar en la ficha del chat. */
create function private.dm_a_lead(p_conv text, p_etapa boolean default false, p_notas boolean default false)
returns uuid language plpgsql set search_path = '' as $$
declare
  c public.dm_conversaciones;
  cfg public.dm_config;
  ciclo public.launches;
  ll public.lead_launches;
  ct record;
  ig text;
  v_lead uuid;
  v_entro timestamptz;
  v_enlaza boolean := false;     -- el chat se junta recién ahora con un lead que ya estaba en el ciclo
  v_palabra text;
  v_pieza uuid;
  v_canal text;
  v_fuente text;
  v_nombre text;
  v_auto jsonb;
  v_antes jsonb;
  v_stage text;
  v_notas text;
  v_rango constant text[] := array['nuevo', 'conversando', 'calificado', 'link_enviado', 'agendado', 'descartado'];
begin
  select * into c from public.dm_conversaciones where id = p_conv;
  select * into cfg from public.dm_config;
  ig := private.norm_instagram(c.usuario);
  if ig is null then return null; end if;      -- el usuario llega un momento después del primer mensaje
  perform set_config('dm.sync', '1', true);
  if c.lead_id is not null then ll := private.dm_ll(c.lead_id); end if;

  if private.dm_fuera(c, cfg) then
    if ll.id is not null then update public.lead_launches set no_cuenta_reason = 'No es un lead', updated_at = now() where id = ll.id and no_cuenta_reason is null; end if;
    perform set_config('dm.sync', '', true);
    return null;
  end if;
  if ll.no_cuenta_reason = 'No es un lead' then update public.lead_launches set no_cuenta_reason = null, updated_at = now() where id = ll.id; end if;

  if ll.id is null then
    ciclo := private.dm_ciclo();
    v_entro := private.dm_entro(p_conv, ciclo.starts_at);
    if ciclo.id is null or not (c.es_lead is true or (cfg.leads_auto and v_entro is not null)) then
      perform set_config('dm.sync', '', true);
      return null;
    end if;
    v_entro := coalesce(v_entro, c.empezo_en, now());
    perform pg_advisory_xact_lock(hashtext('lead-ig:' || ig));
    v_lead := coalesce(c.lead_id, (select id from public.leads where instagram = ig));
    if v_lead is null then
      insert into public.leads (instagram, full_name, created_at) values (ig, coalesce(nullif(trim(c.nombre), ''), '@' || ig), v_entro) returning id into v_lead;
    end if;
  else
    v_lead := c.lead_id;
  end if;

  if exists (select 1 from public.leads where id = v_lead and (email is null or phone is null)) then
    select * into ct from private.dm_contacto_del_chat(p_conv);
    if ct.email is not null or ct.phone is not null then
      v_lead := private.dm_contactar(v_lead, ct.email, ct.phone, coalesce(ct.guardar, false));
      if ll.id is not null then ll := private.dm_ll(v_lead); end if;
    end if;
  end if;

  -- De dónde vino. El reel, solo si se sabe: por el comentario, o porque una sola pieza usa esa palabra.
  v_palabra := c.origen_palabra;
  if v_palabra is null then
    select upper(trim(cp.keyword)) into v_palabra from public.dm_mensajes m join public.content_pieces cp on trim(cp.keyword) <> '' and position(lower(trim(cp.keyword)) in lower(m.texto)) > 0
      where m.conversacion_id = p_conv and m.de = 'manychat' and m.botones <> '[]' order by m.en, length(cp.keyword) desc limit 1;
    if found then v_canal := 'instagram_comentario'; end if;
  end if;
  v_canal := coalesce(v_canal, case when c.origen = 'comentario' then 'instagram_comentario' else 'instagram_dm' end);
  v_pieza := c.origen_pieza;
  if v_pieza is null and v_palabra is not null then
    select (array_agg(cp.id))[1] into v_pieza from public.content_pieces cp where upper(trim(cp.keyword)) = v_palabra and cp.status <> 'descartado' and cp.publish_at <= coalesce(c.primer_lead_en, now()) having count(*) = 1;
  end if;
  v_fuente := 'Instagram · ' || case when v_canal = 'instagram_comentario' then 'comentó un reel' when c.origen = 'historia' then 'contestó una historia' when c.origen = 'seguidor' then 'le escribieron primero' else 'escribió directo' end;
  v_nombre := coalesce(nullif(trim(c.nombre), ''), '@' || ig);

  if ll.id is null then
    ll := private.dm_ll(v_lead);
    v_enlaza := ll.id is not null;
    if ll.id is null then
      insert into public.lead_launches (lead_id, launch_id, stage, source, sdr_notes, tracking, created_at)
        values (v_lead, ciclo.id, private.dm_stage_de(c.etapa), v_fuente, nullif(trim(c.notas), ''), jsonb_build_object('dm', p_conv), v_entro) returning * into ll;
      insert into public.lead_events (lead_id, launch_id, kind, summary, created_by_name, created_at) values (v_lead, ciclo.id, 'dm', 'Entró solo desde Instagram: ' || replace(v_fuente, 'Instagram · ', '') || coalesce(' · ' || v_palabra, ''), 'Instagram', v_entro);
    end if;
    update public.dm_conversaciones set lead_id = v_lead where id = p_conv;
  end if;

  -- Lo que se completó solo se puede mejorar solo. Lo que tocó una persona (también si lo borró) queda como lo dejó.
  v_antes := coalesce(ll.tracking -> 'auto', '{}');
  v_auto := jsonb_strip_nulls(jsonb_build_object('palabra', coalesce(v_palabra, v_antes ->> 'palabra'), 'pieza', coalesce(v_pieza::text, v_antes ->> 'pieza'), 'canal', v_canal, 'fuente', v_fuente, 'nombre', v_nombre));
  if v_auto <> v_antes then
    update public.leads set full_name = v_nombre, updated_at = now() where id = v_lead and full_name <> v_nombre and full_name in ('', '@' || ig, coalesce(v_antes ->> 'nombre', ''));
    update public.lead_launches set
      entry_keyword = case when entry_keyword is not distinct from v_antes ->> 'palabra' then v_auto ->> 'palabra' else entry_keyword end,
      entry_content_id = case when entry_content_id::text is not distinct from v_antes ->> 'pieza' then (v_auto ->> 'pieza')::uuid else entry_content_id end,
      entry_channel = case when entry_channel is not distinct from v_antes ->> 'canal' then v_canal else entry_channel end,
      source = case when source is null or source is not distinct from v_antes ->> 'fuente' then v_fuente else source end,
      tracking = tracking || jsonb_build_object('dm', p_conv, 'auto', v_auto), updated_at = now()
    where id = ll.id;
  end if;

  -- La etapa
  if v_enlaza and not c.etapa = any (private.dm_etapas_de(ll.stage)) and array_position(v_rango, c.etapa) < array_position(v_rango, (private.dm_etapas_de(ll.stage))[1]) then
    perform private.dm_etapa_del_lead(p_conv, ll.stage, false);     -- el lead venía más avanzado: manda él
  elsif (p_etapa and (ll.stage = 'Nutrición' or not c.etapa = any (private.dm_etapas_de(ll.stage)))) or (v_enlaza and not c.etapa = any (private.dm_etapas_de(ll.stage))) then
    if ll.stage like 'Cerró%' then raise exception 'Este lead ya cerró: la etapa se cambia desde Leads.'; end if;
    v_stage := private.dm_stage_de(c.etapa);
    update public.lead_launches set stage = v_stage, updated_at = now() where id = ll.id;
    perform private.log_event(v_lead, ll.launch_id, 'estado', 'Etapa: ' || ll.stage || ' → ' || v_stage || ' (desde el chat)');
  end if;

  -- Las notas son una sola: se ven y se editan en los dos lados.
  if p_notas then
    update public.lead_launches set sdr_notes = nullif(trim(c.notas), ''), updated_at = now() where id = ll.id;
  elsif v_enlaza and trim(c.notas) <> trim(coalesce(ll.sdr_notes, '')) then
    v_notas := concat_ws(E'\n', nullif(trim(ll.sdr_notes), ''), nullif(trim(c.notas), ''));
    if length(v_notas) <= 4000 then
      update public.lead_launches set sdr_notes = v_notas where id = ll.id;
      update public.dm_conversaciones set notas = v_notas where id = p_conv;
    end if;
  end if;
  perform set_config('dm.sync', '', true);
  return ll.id;
end;
$$;

/** El chat toma la etapa del lead, con las mismas fechas que si la hubieran puesto en su ficha. */
create function private.dm_etapa_del_lead(p_conv text, p_stage text, p_manual boolean)
returns void language sql set search_path = '' as $$
  update public.dm_conversaciones set
    etapa = (private.dm_etapas_de(p_stage))[1], etapa_manual = etapa_manual or p_manual,
    calificado_en = case (private.dm_etapas_de(p_stage))[1] when 'calificado' then coalesce(calificado_en, now()) when 'agendado' then coalesce(calificado_en, now()) else null end,
    agendo_en = case when (private.dm_etapas_de(p_stage))[1] = 'agendado' then coalesce(agendo_en, now()) end
  where id = p_conv;
$$;

create function private.dm_conversacion_antes()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.etapa is distinct from old.etapa and (old.etapa = 'agendado' or new.etapa = 'descartado') then new.agenda_desde := now(); end if;
  return new;
end;
$$;
create trigger dm_conversaciones_agenda before update of etapa on public.dm_conversaciones for each row execute function private.dm_conversacion_antes();

create function private.dm_conversacion_lead()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_etapa boolean := tg_op = 'UPDATE' and old.etapa is distinct from new.etapa;
  v_notas boolean := tg_op = 'UPDATE' and old.notas is distinct from new.notas;
begin
  if coalesce(current_setting('dm.sync', true), '') = '1' then return null; end if;
  begin
    perform private.dm_a_lead(new.id, v_etapa, v_notas);
  exception when others then
    -- Si lo cambió una persona, se le dice. Un mensaje que llega solo entra igual.
    if (select auth.uid()) is not null and (v_etapa or v_notas or (tg_op = 'UPDATE' and old.es_lead is distinct from new.es_lead)) then raise; end if;
    raise warning 'dm_a_lead: el chat % no pasó a Leads (%)', new.id, sqlstate;
  end;
  return null;
end;
$$;
create trigger dm_conversaciones_lead after insert or update on public.dm_conversaciones for each row execute function private.dm_conversacion_lead();

-- ---------- De Leads al chat ----------
create function private.dm_lead_conversacion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.dm_conversaciones;
begin
  if coalesce(current_setting('dm.sync', true), '') = '1' then return null; end if;
  if not exists (select 1 from public.dm_conversaciones where lead_id = new.lead_id) or (private.dm_ll(new.lead_id)).id is distinct from new.id then return null; end if;
  begin
    perform set_config('dm.sync', '1', true);
    for c in select * from public.dm_conversaciones where lead_id = new.lead_id for update loop
      if new.stage is distinct from old.stage then
        if not c.etapa = any (private.dm_etapas_de(new.stage)) then perform private.dm_etapa_del_lead(c.id, new.stage, (select auth.uid()) is not null);
        elsif (select auth.uid()) is not null then update public.dm_conversaciones set etapa_manual = true where id = c.id and not etapa_manual; end if;
      end if;
      if new.sdr_notes is distinct from old.sdr_notes and length(coalesce(new.sdr_notes, '')) <= 4000 then update public.dm_conversaciones set notas = coalesce(new.sdr_notes, '') where id = c.id; end if;
    end loop;
    perform set_config('dm.sync', '', true);
  exception when others then
    raise warning 'dm_lead_conversacion: el chat del lead % no se actualizó (%)', new.id, sqlstate;
  end;
  return null;
end;
$$;
create trigger lead_launches_dm after update on public.lead_launches for each row
  when (old.stage is distinct from new.stage or old.sdr_notes is distinct from new.sdr_notes) execute function private.dm_lead_conversacion();

-- ---------- Agendas ----------
/** Si en el formulario de la agenda puso su Instagram, la cita es de ese lead aunque el mail sea nuevo. */
create function private.dm_cita_antes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  ig text;
begin
  if jsonb_typeof(new.payload) is distinct from 'object' then return new; end if;
  begin
    select private.norm_instagram(e.value) into ig from jsonb_each_text(new.payload) e where e.key ilike '%instagram%' and trim(coalesce(e.value, '')) <> '' limit 1;
    if ig is null then return new; end if;
    select * into l from public.leads where instagram = ig;
    if l.id is null or l.id is not distinct from new.lead_id then return new; end if;
    if new.lead_id is null then
      new.lead_id := private.dm_contactar(l.id, private.norm_email(new.email), private.norm_phone(new.phone), true);
    else
      perform private.lead_unir(l.id, new.lead_id);
    end if;
  exception when others then
    raise warning 'dm_cita_antes: % (%)', new.appointment_id, sqlstate;
  end;
  return new;
end;
$$;
create trigger ghl_appointments_dm_antes before insert or update of payload, email, phone, lead_id on public.ghl_appointments for each row execute function private.dm_cita_antes();

/** Agendó: el chat y el lead pasan a esa etapa sin esperar el próximo mensaje. */
create function private.dm_cita()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v text;
begin
  if new.lead_id is null then return null; end if;
  begin
    for v in select id from public.dm_conversaciones where lead_id = new.lead_id loop perform private.dm_recalcular(v); end loop;
  exception when others then
    raise warning 'dm_cita: % (%)', new.appointment_id, sqlstate;
  end;
  return null;
end;
$$;
create trigger ghl_appointments_dm after insert or update of lead_id, status on public.ghl_appointments for each row execute function private.dm_cita();

do $mig$
declare
  d text;
begin
  -- Reemplaza `a` por `b`; falla (y no se aplica nada) si `a` no aparece exactamente una vez.
  create function pg_temp.cambiar(s text, a text, b text) returns text language plpgsql as $f$
  begin
    if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'No encontré una sola vez: %', a; end if;
    return replace(s, a, b);
  end $f$;

  -- Una cita cuenta para el chat si venían hablando (14 días), y no si una persona ya la descartó.
  d := pg_get_functiondef('private.dm_recalcular(text)'::regprocedure);
  d := pg_temp.cambiar(d, $q$g.status is distinct from 'cancelled' and g.created_at >= c.empezo_en;$q$,
    $q$lower(coalesce(g.status, '')) not in ('cancelled', 'canceled', 'invalid') and g.created_at > coalesce(c.agenda_desde, '-infinity')
        and exists (select 1 from public.dm_mensajes m where m.conversacion_id = p_conv and m.de = 'lead' and m.en between g.created_at - interval '14 days' and g.created_at + interval '1 hour');$q$);
  execute d;

  -- En el Inicio de Orgánico, una conversación de Instagram cuenta aunque no haya empezado por una palabra.
  d := pg_get_functiondef('public.funnel_overview(text, date, date)'::regprocedure);
  d := pg_temp.cambiar(d, $q$(select count(*) from leads where keyword is not null),$q$,
    $q$(select count(*) from leads l join public.lead_launches ll on ll.id = l.id where l.keyword is not null or ll.entry_channel in ('instagram_dm', 'instagram_comentario')),$q$);
  d := pg_temp.cambiar(d, $q$(select count(*) from leads where keyword is not null and calificado),$q$,
    $q$(select count(*) from leads l join public.lead_launches ll on ll.id = l.id where l.calificado and (l.keyword is not null or ll.entry_channel in ('instagram_dm', 'instagram_comentario'))),$q$);
  execute d;
  drop function pg_temp.cambiar(text, text, text);
end
$mig$;

-- ---------- Lo que usa la pantalla ----------
/** Los chats que tendrían que estar en Leads y todavía no están. */
create function private.dm_leads_faltan()
returns setof text language sql stable set search_path = '' as $$
  select c.id from public.dm_conversaciones c, public.dm_config cfg, private.dm_ciclo() l
  where l.id is not null and private.norm_instagram(c.usuario) is not null and not private.dm_fuera(c, cfg)
    and (c.es_lead is true or private.dm_entro(c.id, l.starts_at) is not null)
    and (c.lead_id is null or (private.dm_ll(c.lead_id)).id is null)
  order by c.empezo_en;
$$;

create function public.dm_leads_estado()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.dm_exigir(true);
  return (select jsonb_build_object('auto', cfg.leads_auto, 'no_leads', cfg.no_leads, 'faltan', (select count(*) from private.dm_leads_faltan()),
    'cargados', (select count(*) from public.dm_conversaciones c where c.lead_id is not null and (private.dm_ll(c.lead_id)).no_cuenta_reason is null and (private.dm_ll(c.lead_id)).id is not null),
    'sin_escribir', (select count(*) from public.dm_conversaciones c where c.primer_lead_en is null), 'ciclo', (private.dm_ciclo()).name) from public.dm_config cfg);
end;
$$;

/** Pasa a Leads una tanda de los que faltan. Se repite hasta que devuelve 0: así no se corta por tiempo. */
create function public.dm_leads_cargar(p_max integer default 60)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v text;
  n integer := 0;
begin
  perform private.dm_exigir(true);
  if not (select leads_auto from public.dm_config) then return 0; end if;
  for v in select x from private.dm_leads_faltan() x limit least(greatest(p_max, 1), 500) loop
    begin
      if private.dm_a_lead(v) is not null then n := n + 1; end if;
    exception when others then raise warning 'dm_leads_cargar: % (%)', v, sqlstate; end;
  end loop;
  return n;
end;
$$;

create function public.dm_leads_configurar(p_auto boolean, p_no_leads text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_antes text[];
  v_ahora text[];
  v text;
begin
  perform private.dm_exigir(true);
  select no_leads into v_antes from public.dm_config;
  select coalesce(array_agg(distinct u order by u), '{}') into v_ahora from (select private.norm_instagram(x) u from unnest(p_no_leads) x) t where u is not null;
  update public.dm_config set leads_auto = p_auto, no_leads = v_ahora, updated_at = now() where id;
  -- Los que entran o salen de la lista se acomodan en el momento.
  for v in select c.id from public.dm_conversaciones c where c.es_lead is null and (private.norm_instagram(c.usuario) = any (v_antes)) is distinct from (private.norm_instagram(c.usuario) = any (v_ahora)) loop perform private.dm_a_lead(v); end loop;
end;
$$;

/** Lo que la ficha del chat muestra del lead. El setter no lee la tabla de leads: lo recibe por acá. */
create function public.dm_lead(p_conv text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.dm_conversaciones;
  ll public.lead_launches;
  l public.leads;
begin
  perform private.dm_exigir();
  select * into c from public.dm_conversaciones where id = p_conv;
  if c.lead_id is null then return null; end if;
  ll := private.dm_ll(c.lead_id);
  if ll.id is null or ll.no_cuenta_reason is not null then return null; end if;
  select * into l from public.leads where id = c.lead_id;
  return jsonb_build_object('id', ll.id, 'etapa', ll.stage, 'email', l.email, 'telefono', l.phone, 'duplicado', l.possible_duplicate,
    'palabra', ll.entry_keyword, 'pieza', (select title from public.content_pieces where id = ll.entry_content_id), 'fuente', ll.source);
end;
$$;

/** Una persona suma el chat a Leads, o dice que no es un lead. */
create function public.dm_es_lead(p_conv text, p_es boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.dm_exigir();
  update public.dm_conversaciones set es_lead = p_es where id = p_conv;
  if not found then raise exception 'Ese chat ya no está.'; end if;
end;
$$;

/** El mail o el WhatsApp que consiguió el setter. Si ya eran de otro lead, quedan en uno solo. */
create function public.dm_contacto(p_conv text, p_email text, p_telefono text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lead uuid := (select lead_id from public.dm_conversaciones where id = p_conv);
  v_queda uuid;
  e text := private.norm_email(p_email);
  ph text := private.norm_phone(p_telefono);
begin
  perform private.dm_exigir();
  if (private.dm_ll(v_lead)).id is null then raise exception 'Primero sumalo a Leads.'; end if;
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'Ese mail no parece válido.'; end if;
  if ph is not null and length(ph) not between 10 and 15 then raise exception 'Poné el WhatsApp con código de país y de área.'; end if;
  v_queda := private.dm_contactar(v_lead, e, ph, true);
  -- Corregir uno que estaba mal, si el nuevo no es de nadie.
  update public.leads l set email = e, updated_at = now() where id = v_queda and e is not null and email is distinct from e and not exists (select 1 from public.leads x where x.email = e);
  update public.leads l set phone = ph, updated_at = now() where id = v_queda and ph is not null and phone is distinct from ph and not exists (select 1 from public.leads x where right(x.phone, 10) = right(ph, 10) and x.id <> l.id);
  perform private.dm_recalcular(p_conv);      -- con el mail puede aparecer su agenda
  return jsonb_build_object('unido', v_queda <> v_lead);
end;
$$;

-- ---------- Permisos ----------
revoke all on function private.dm_stage_de(text), private.dm_etapas_de(text), private.dm_ll(uuid), private.dm_ciclo(), private.dm_entro(text, timestamptz), private.dm_fuera(public.dm_conversaciones, public.dm_config), private.lead_unir(uuid, uuid),
  private.dm_contactar(uuid, text, text, boolean), private.dm_contacto_del_chat(text), private.dm_a_lead(text, boolean, boolean), private.dm_etapa_del_lead(text, text, boolean), private.dm_leads_faltan() from public, anon, authenticated;
revoke all on function public.dm_leads_estado(), public.dm_leads_cargar(integer), public.dm_leads_configurar(boolean, text[]), public.dm_lead(text), public.dm_es_lead(text, boolean), public.dm_contacto(text, text, text) from public, anon, authenticated;
grant execute on function public.dm_leads_estado(), public.dm_leads_cargar(integer), public.dm_leads_configurar(boolean, text[]), public.dm_lead(text), public.dm_es_lead(text, boolean), public.dm_contacto(text, text, text) to authenticated, service_role;
