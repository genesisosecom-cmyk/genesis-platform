-- =====================================================================
-- Cotización de cada cuenta publicitaria, para la vista «Todas las CP» de Métricas.
--
-- Con todas las cuentas juntas, el panel muestra todo en dólares: el gasto y los presupuestos de
-- una cuenta en otra moneda se dividen por `cotizacion` (unidades de su moneda por 1 USD).
-- Cada cuenta por separado se sigue mostrando en su moneda, sin convertir.
-- Para pesos es el dólar USDC: la actualiza la función meta-ads (mediana de CriptoYa). Para USD es siempre 1.
-- =====================================================================

alter table public.meta_ad_accounts
  add column cotizacion numeric not null default 1 check (cotizacion > 0);
alter table public.meta_ad_accounts
  add constraint meta_ad_accounts_usd_cotizacion check (moneda <> 'USD' or cotizacion = 1);
comment on column public.meta_ad_accounts.cotizacion is 'Unidades de la moneda de la cuenta por 1 USD (para sumar todas las cuentas en dólares). USD = 1.';

-- Dólar USDC del 10/12/2026 (mediana de CriptoYa). La función meta-ads lo actualiza sola, como mucho una vez por hora.
update public.meta_ad_accounts set cotizacion = 1767, updated_at = now() where account_id = '1497308141619369';
