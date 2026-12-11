-- Clase del 15/12 (test titulares-15-12): cambios en las landings.
--   · 09/12 17:25 (ART): Lite queda solo con a1, que ganó el test. a2 y a3 salen (última visita 17:24).
--     Se marcan retiradas: sus visitas y registros siguen contando en métricas y en la ficha.
--   · 11/12: titulares nuevos («con suscripciones») y las landings ya no muestran la bajada.
--     El titular anterior queda en titular_anterior y la bajada no se borra: queda con bajada_hasta.
-- No toca ciclos anteriores.

alter table public.landing_test_variants
  add column if not exists titular_anterior text,
  add column if not exists titular_desde timestamptz,
  add column if not exists bajada_hasta timestamptz;
comment on column public.landing_test_variants.titular_anterior is 'Titular que mostraba la versión antes de titular_desde.';
comment on column public.landing_test_variants.titular_desde is 'Desde cuándo la versión muestra el titular actual (antes: titular_anterior).';
comment on column public.landing_test_variants.bajada_hasta is 'Hasta cuándo la landing mostró la bajada. Null: la sigue mostrando.';

update public.landing_test_variants tv
set titular_anterior = tv.titular,
    titular = x.titular,
    titular_desde = '2026-12-11 00:00 America/Argentina/Buenos_Aires',
    bajada_hasta = '2026-12-11 00:00 America/Argentina/Buenos_Aires'
from (values
  ('a1', 'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos con suscripciones, sin perder plata en testeos a ciegas'),
  ('a2', 'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos con suscripciones y vivir del ecom sin depender de un winner'),
  ('a3', 'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos con suscripciones: el modelo que en Argentina nadie usa'),
  ('b1', 'Cómo escalar tu ecommerce de químicos a $100M por mes con suscripciones, sin depender de renovar creativos todas las semanas'),
  ('b2', 'Cómo escalar tu ecommerce de químicos a $100M por mes con suscripciones, sin que el CPA te coma el margen'),
  ('b3', 'Cómo escalar tu ecommerce de químicos a $100M por mes con suscripciones: el modelo que en Argentina nadie usa')
) as x(code, titular)
where tv.test_id = 'titulares-15-12' and tv.code = x.code and tv.titular is distinct from x.titular;

update public.landing_test_variants
set retired_at = '2026-12-09 17:25 America/Argentina/Buenos_Aires'
where test_id = 'titulares-15-12' and code in ('a2', 'a3');

update public.landing_variants set active = false
where launch_id = 'clase-15-12' and variant in ('a2', 'a3');

insert into public.landing_test_events (test_id, at, descripcion)
select 'titulares-15-12', e.at::timestamptz, e.descripcion
from (values
  ('2026-12-09 17:25 America/Argentina/Buenos_Aires', 'Lite queda solo con a1 (ganó el test). Salen a2 y a3; OS sigue con b1, b2 y b3'),
  ('2026-12-11 00:00 America/Argentina/Buenos_Aires', 'Titulares nuevos en las 6 versiones («con suscripciones») y se saca la bajada')
) e(at, descripcion)
where not exists (select 1 from public.landing_test_events x where x.test_id = 'titulares-15-12' and x.descripcion = e.descripcion);
