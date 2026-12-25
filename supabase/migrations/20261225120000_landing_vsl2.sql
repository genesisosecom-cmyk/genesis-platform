-- La landing /lp/vsl2 (VSL con la galaxia y el cerebro) entra a la medición del low ticket.
-- Sin esto, sus visitas, llegadas a la oferta y clics se rechazan y no aparecen en el admin.
alter table public.lp_events drop constraint if exists lp_events_landing_check;
alter table public.lp_events add constraint lp_events_landing_check
  check (landing in ('digital', 'producto', 'vsl', 'vsl2'));
