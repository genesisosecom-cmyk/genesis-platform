-- WhatsApp: agendar a la persona con un nombre, como en el celular.
-- El nombre agendado se ve en la lista, el chat y la búsqueda en lugar del número o del nombre de su perfil.
-- Lo ve todo el equipo. No toca los contactos del celular: la API de WhatsApp no lo permite.
alter table public.wa_conversaciones add column contacto text check (length(contacto) <= 80);

create or replace function public.wa_ficha(p_conv text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_etapa text := p ->> 'etapa';
begin
  perform private.wa_exigir();
  update public.wa_conversaciones set
    notas = coalesce(p ->> 'notas', notas),
    contacto = case when p ? 'contacto' then nullif(left(regexp_replace(trim(coalesce(p ->> 'contacto', '')), '\s+', ' ', 'g'), 80), '') else contacto end,
    setter_id = case when p ? 'setter_id' then (p ->> 'setter_id')::uuid else setter_id end,
    archivada = coalesce((p ->> 'archivada')::boolean, archivada),
    etapa = coalesce(v_etapa, etapa), etapa_manual = etapa_manual or v_etapa is not null,
    calificado_en = case when v_etapa in ('nuevo', 'conversando', 'descartado') then null when v_etapa in ('calificado', 'link_enviado', 'agendado') then coalesce(calificado_en, now()) else calificado_en end,
    agendo_en = case when v_etapa is null then agendo_en when v_etapa = 'agendado' then coalesce(agendo_en, now()) end
  where id = p_conv;
  if not found then raise exception 'Ese chat ya no está.'; end if;
end;
$$;
