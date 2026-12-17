-- =====================================================================
-- Token de Meta de cada alumno, guardado CIFRADO en el campus (función edge `meta-alumno`).
--
-- El alumno crea un usuario del sistema en su Business Manager, genera el token con su propia
-- app y lo pega en Configuración del Test Builder. La función comprueba que sirve (Graph /me),
-- lo cifra con AES-GCM (clave en el secret META_TOKEN_KEY de la función) y lo guarda acá.
--
-- Una fila por alumno. RLS activa y sin políticas: el navegador no la lee ni la escribe. El
-- campus pide el estado y las lecturas a la función, que nunca devuelve el token. Así el token
-- sirve desde la web y desde la app de escritorio, y queda listo para tareas programadas
-- (traer el tracker todos los días) sin que la compu del alumno esté prendida.
-- =====================================================================

create table if not exists public.tb_meta_tokens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token_enc text not null,
  meta_user_id text,
  meta_user_name text,
  ad_account text check (ad_account is null or ad_account ~ '^act_[0-9]{5,25}$'),
  account_name text,
  currency text,
  status text not null default 'ok' check (status in ('ok', 'error')),
  last_error text,
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.tb_meta_tokens is 'Token de Meta de cada alumno, cifrado. Sin acceso desde el navegador (solo la función meta-alumno con la service role).';

alter table public.tb_meta_tokens enable row level security;
revoke all on public.tb_meta_tokens from anon, authenticated;
