-- ingest/agenda se valida con un token propio (como la pre-venta de GHL): GHL no manda
-- X-Genesis-Secret, así que el token va en la URL del webhook (?key=…) o en customData.token.
-- El token vive en private.webhook_tokens (no expuesto por la API) y no se guarda en el log.
create table if not exists private.webhook_tokens (
  name text primary key,
  token text not null,
  created_at timestamptz not null default now()
);
insert into private.webhook_tokens (name, token)
values ('ghl_agenda', encode(extensions.gen_random_bytes(18), 'hex'))
on conflict (name) do nothing;

create or replace function private.check_webhook_token(p_name text, p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.webhook_tokens where name = p_name and token = coalesce(p_token, ''));
$$;
