-- =====================================================================
-- Varias cuentas publicitarias de Meta en Métricas → Anuncios.
--
-- La función meta-ads lee las cuentas activas de esta tabla. La primera (sort más bajo) es la de
-- siempre: la que usa todo el panel (resumen, CPL, ROAS, comparar avatares). Las demás se eligen
-- en el selector de cuenta de la pestaña Anuncios.
-- Cada cuenta se muestra en su moneda, sin convertir (Arquitect en pesos, CP - 18 en dólares),
-- así que las cuentas no se suman entre sí.
-- Si la tabla está vacía se usa la del secreto META_AD_ACCOUNT_ID, como antes.
-- =====================================================================

create table public.meta_ad_accounts (
  account_id text primary key check (account_id ~ '^\d+$'),
  nombre text not null default '',
  moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
  activa boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);
comment on table public.meta_ad_accounts is 'Cuentas publicitarias de Meta del panel de Métricas. La de sort más bajo es la principal; cada una se muestra en su moneda.';

alter table public.meta_ad_accounts enable row level security;
create policy "meta_ad_accounts: solo admin" on public.meta_ad_accounts
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
revoke all on public.meta_ad_accounts from anon;

insert into public.meta_ad_accounts (account_id, nombre, moneda, sort) values
  ('743212988264436', 'CP - 18', 'USD', 0),
  ('1497308141619369', 'Arquitect', 'ARS', 1);
