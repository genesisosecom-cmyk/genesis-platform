-- El webhook de pre-venta viene de GHL, que no manda X-Genesis-Secret: se valida con un token
-- propio que GHL manda en el body (`token`). El token vive en private.webhook_tokens (no expuesto
-- por la API) y no se guarda en wa_preventa ni en ingest_log.
create table if not exists private.webhook_tokens (
  name text primary key,
  token text not null,
  created_at timestamptz not null default now()
);
insert into private.webhook_tokens (name, token)
values ('ghl_preventa', encode(extensions.gen_random_bytes(18), 'hex'))
on conflict (name) do nothing;

create or replace function private.check_webhook_token(p_name text, p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.webhook_tokens where name = p_name and token = coalesce(p_token, ''));
$$;

create or replace function public.ingest_preventa(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e text := private.norm_email(p ->> 'email');
  ph text := private.norm_phone(coalesce(p ->> 'telefono', p ->> 'phone'));
  cid text := nullif(trim(coalesce(p ->> 'contact_id', '')), '');
  v_nombre text := trim(concat_ws(' ', nullif(trim(coalesce(p ->> 'nombre', p ->> 'first_name', '')), ''), nullif(trim(coalesce(p ->> 'apellido', p ->> 'last_name', '')), '')));
  launch text := coalesce(nullif(trim(coalesce(p ->> 'launch_id', '')), ''), private.current_launch('webinar'));
  k text := coalesce(cid, ph, e);
  lid uuid;
  ll uuid;
  rid uuid;
  repetido boolean;
begin
  if not private.check_webhook_token('ghl_preventa', p ->> 'token') then
    return jsonb_build_object('ok', false, 'error', 'Token inválido');
  end if;
  if k is null then
    return jsonb_build_object('ok', false, 'error', 'Falta contact_id, telefono o email');
  end if;
  if launch is not null and not exists (select 1 from public.launches where id = launch) then
    launch := private.current_launch('webinar');
  end if;

  lid := private.find_lead(e, ph, null);
  if lid is not null and launch is not null then
    select id into ll from public.lead_launches where lead_id = lid and launch_id = launch;
  end if;

  select id into rid from public.wa_preventa where launch_id is not distinct from launch and contact_key = k;
  repetido := rid is not null;

  if repetido then
    update public.wa_preventa set
      veces = veces + 1,
      last_at = now(),
      updated_at = now(),
      dia = coalesce(nullif(trim(coalesce(p ->> 'dia', '')), ''), dia),
      respuestas = coalesce(nullif(trim(coalesce(p ->> 'tags', '')), ''), respuestas),
      nombre = case when nombre = '' then v_nombre else nombre end,
      telefono = coalesce(telefono, ph),
      email = coalesce(email, e),
      lead_id = coalesce(lead_id, lid),
      lead_launch_id = coalesce(lead_launch_id, ll),
      payload = p - 'token'
    where id = rid;
  else
    insert into public.wa_preventa (launch_id, contact_key, ghl_contact_id, lead_id, lead_launch_id, nombre, telefono, email, dia, respuestas, payload)
    values (launch, k, cid, lid, ll, v_nombre, ph, e, trim(coalesce(p ->> 'dia', '')), trim(coalesce(p ->> 'tags', '')), p - 'token')
    returning id into rid;
  end if;

  if lid is not null then
    perform private.log_event(lid, launch, 'preventa_wa',
      'Pidió un sistema por WhatsApp API' || coalesce(' (' || nullif(trim(coalesce(p ->> 'dia', '')), '') || ')', ''),
      jsonb_build_object('wa_preventa_id', rid));
  end if;

  return jsonb_build_object('ok', true, 'id', rid, 'repetido', repetido);
end;
$$;
revoke execute on function public.ingest_preventa(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_preventa(jsonb) to service_role;
