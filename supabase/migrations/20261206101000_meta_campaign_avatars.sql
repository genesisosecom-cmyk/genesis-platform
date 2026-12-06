-- =====================================================================
-- Avatar de cada campaña de Meta (para repartir el gasto entre B2C · Lite y B2B · OS).
--
-- Por defecto la función meta-ads lo toma del final del nombre de la campaña:
--   «… | B2C» → lite   ·   «… | B2B» → os   ·   cualquier otra → sin avatar (se avisa).
-- Esta tabla es la corrección manual: si una campaña está acá, gana lo de acá.
--   avatar 'comun' = gasto compartido (reminder, remarketing, campañas que van a las dos landings).
-- El avatar usa la misma clave que lead_launches.landing, así gasto y registros se cortan igual.
-- =====================================================================

create table public.meta_campaign_avatars (
  campaign_id text primary key,
  avatar text not null check (avatar in ('lite', 'os', 'comun')),
  campaign_name text not null default '',
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.meta_campaign_avatars is 'Avatar asignado a mano a una campaña de Meta. Sin fila: se toma del nombre («| B2C» → lite, «| B2B» → os).';

alter table public.meta_campaign_avatars enable row level security;
create policy "meta_campaign_avatars: solo admin" on public.meta_campaign_avatars
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
revoke all on public.meta_campaign_avatars from anon;
