-- Quién abrió la app de escritorio, con qué versión y qué tiene conectado.
--
-- La app llama a app_ping con la sesión del alumno al entrar (y como mucho cada 30 minutos). Cada
-- cuenta escribe solo su fila, por sistema (Windows o Mac), y solo estados: nunca nombres, claves ni tokens.
-- La lee solo el equipo, desde las funciones negocio_* del admin.

create table public.app_instalaciones (
  user_id uuid not null references public.profiles (id) on delete cascade,
  sistema text not null check (sistema in ('win', 'mac', 'otro')),
  os text check (char_length(os) <= 40),
  version text check (char_length(version) <= 20),
  canal text not null default 'alumnos' check (canal in ('alumnos', 'prueba')),
  conexiones jsonb not null default '{}'::jsonb,
  primera_vez timestamptz not null default now(),
  ultima_vez timestamptz not null default now(),
  primary key (user_id, sistema)
);
alter table public.app_instalaciones enable row level security;
create policy "app_instalaciones: admin ve" on public.app_instalaciones
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.app_instalaciones from anon, authenticated;
grant select on public.app_instalaciones to authenticated;

create function public.app_ping(p_version text, p_os text, p_canal text default 'alumnos', p_conexiones jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_os text := left(regexp_replace(lower(coalesce(p_os, '')), '[^a-z0-9. _-]', '', 'g'), 40);
  v_version text := left(regexp_replace(coalesce(p_version, ''), '[^0-9A-Za-z.-]', '', 'g'), 20);
  v_con jsonb;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid and active) then return; end if;
  -- Solo estas claves y estos valores; el resto se descarta.
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into v_con
  from jsonb_each_text(case when jsonb_typeof(p_conexiones) = 'object' then p_conexiones else '{}'::jsonb end) e
  where (e.key = 'claude' and e.value in ('conectado', 'sin-sesion', 'sin-instalar'))
     or (e.key = 'meta' and e.value in ('conectado', 'falta-login', 'no-esta', 'sin-claudeai', 'error'))
     or (e.key = 'shopify' and e.value in ('creada', 'no'))
     or (e.key = 'fabrica' and e.value in ('lista', 'preparada', 'no'));
  insert into public.app_instalaciones as i (user_id, sistema, os, version, canal, conexiones)
  values (uid, case when v_os like 'win%' then 'win' when v_os like 'mac%' then 'mac' else 'otro' end,
          nullif(v_os, ''), nullif(v_version, ''), case when p_canal = 'prueba' then 'prueba' else 'alumnos' end, v_con)
  on conflict (user_id, sistema) do update set
    os = coalesce(excluded.os, i.os), version = coalesce(excluded.version, i.version), canal = excluded.canal,
    conexiones = i.conexiones || excluded.conexiones, ultima_vez = now();
end;
$$;
revoke execute on function public.app_ping(text, text, text, jsonb) from public, anon;
grant execute on function public.app_ping(text, text, text, jsonb) to authenticated;
