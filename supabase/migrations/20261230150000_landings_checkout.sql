-- Landings con el pago adentro: checkout-completa y checkout-corta (public/lp/pago.js).
-- Solo suma dos nombres a los que ya se aceptan. No toca datos.
alter table public.lp_events drop constraint if exists lp_events_landing_check;
alter table public.lp_events add constraint lp_events_landing_check
  check (landing in ('digital', 'producto', 'vsl', 'vsl2', 'vsl3', 'checkout-completa', 'checkout-corta'));
