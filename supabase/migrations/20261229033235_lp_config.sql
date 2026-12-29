-- Ajustes de la función lp que no son secretos (prender los mails, remitente, a dónde llegan las respuestas).
-- Las claves siguen en los secrets de Edge Functions. Solo los lee la función, con service role.
create table private.lp_config (
  clave text primary key,
  valor text not null,
  at timestamptz not null default now()
);
alter table private.lp_config enable row level security;
revoke all on private.lp_config from public, anon, authenticated;

create function public.lp_config()
returns jsonb
language sql stable security definer
set search_path = ''
as $$ select coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb) from private.lp_config; $$;
revoke execute on function public.lp_config() from public, anon, authenticated;
grant execute on function public.lp_config() to service_role;
