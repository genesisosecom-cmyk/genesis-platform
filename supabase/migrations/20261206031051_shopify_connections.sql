-- =====================================================================
-- Conexión de la tienda Shopify del alumno (función edge `shopify`).
--
-- El alumno crea una app en su propio Dev Dashboard de Shopify, la instala en su tienda y
-- pega acá el dominio .myshopify.com, el Client ID y el Client secret. La función pide un
-- token con el «client credentials grant» (dura 24 h) y lo renueva sola cuando vence.
--
-- Una fila por alumno. Guarda el secret y el token CIFRADOS (AES-GCM, clave en el secret
-- SHOPIFY_ENCRYPTION_KEY de la función). Solo la usa la función con la service role:
-- RLS activa y sin políticas, así que el navegador no la lee ni la escribe; el estado de la
-- conexión se pide a la función, que nunca devuelve credenciales.
-- =====================================================================

create table public.shopify_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  shop_domain text not null unique check (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  client_id text not null,
  client_secret_enc text not null,
  access_token_enc text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  shop_name text,
  currency text,
  timezone text,
  status text not null default 'ok' check (status in ('ok', 'error')),
  last_error text,
  -- Exportación masiva (bulk operation) en curso: { id, started_at }.
  pending_op jsonb,
  -- Últimos 60 días ya resumidos (ventas por día, productos, últimos pedidos) y cuándo se armó.
  dashboard jsonb,
  dashboard_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.shopify_connections is 'Tienda Shopify conectada por cada alumno. Credenciales cifradas; sin acceso desde el navegador (solo la función shopify).';

alter table public.shopify_connections enable row level security;
revoke all on public.shopify_connections from anon, authenticated;
