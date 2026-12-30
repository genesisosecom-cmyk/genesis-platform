-- =====================================================================
-- Leads de Instagram: cuentan desde el 29 de diciembre de 2026.
-- Quien escribió por última vez antes de esa fecha no es lead. Si vuelve a escribir, entra solo.
-- 1. La fecha de corte queda en dm_config.leads_desde (antes era el inicio del ciclo).
-- 2. Salen los que la carga metió y son previos, con copia en private.dm_leads_previos. Los que alguien ya trabajó quedan.
--    Quien ya era lead de antes conserva su ficha: solo sale su renglón de Orgánico. Los chats no se tocan.
-- Vuelta atrás: supabase/vuelta-atras/20261231130000_dm_leads_desde.sql
-- =====================================================================
set local lock_timeout = '5s';

alter table public.dm_config add column leads_desde timestamptz;      -- null = desde que empezó el ciclo
update public.dm_config set leads_desde = '2026-12-29 00:00-03' where id;

do $mig$
declare
  d text;
begin
  create function pg_temp.cambiar(s text, a text, b text) returns text language plpgsql as $f$
  begin
    if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'No encontré una sola vez: %', a; end if;
    return replace(s, a, b);
  end $f$;
  d := pg_get_functiondef('private.dm_a_lead(text, boolean, boolean)'::regprocedure);
  execute pg_temp.cambiar(d, 'private.dm_entro(p_conv, ciclo.starts_at)', 'private.dm_entro(p_conv, greatest(ciclo.starts_at, cfg.leads_desde))');
  d := pg_get_functiondef('private.dm_leads_faltan()'::regprocedure);
  execute pg_temp.cambiar(d, 'private.dm_entro(c.id, l.starts_at)', 'private.dm_entro(c.id, greatest(l.starts_at, cfg.leads_desde))');
  drop function pg_temp.cambiar(text, text, text);
end
$mig$;

create table private.dm_leads_previos (
  renglon_id uuid primary key,
  lead_id uuid not null,
  conversacion_id text not null,
  era_de_antes boolean not null,       -- ya era lead por otro lado: su ficha quedó
  lead jsonb not null,
  renglon jsonb not null,
  eventos jsonb not null,
  sacado_en timestamptz not null default now()
);
revoke all on private.dm_leads_previos from public, anon, authenticated;

insert into private.dm_leads_previos (renglon_id, lead_id, conversacion_id, era_de_antes, lead, renglon, eventos)
select ll.id, l.id, c.id,
  exists (select 1 from public.lead_launches y where y.lead_id = l.id and y.id <> ll.id), to_jsonb(l), to_jsonb(ll),
  coalesce((select jsonb_agg(to_jsonb(e)) from public.lead_events e where e.lead_id = l.id and e.launch_id = ll.launch_id and e.summary like 'Entró solo desde Instagram%'), '[]')
from public.lead_launches ll
join public.leads l on l.id = ll.lead_id
join public.dm_conversaciones c on c.id = ll.tracking ->> 'dm' and c.lead_id = l.id
cross join public.dm_config cfg
where ll.id = (private.dm_ll(l.id)).id
  -- nadie de los chats de esta persona escribió desde la fecha
  and not exists (select 1 from public.dm_conversaciones x where x.lead_id = l.id and private.dm_entro(x.id, cfg.leads_desde) is not null)
  -- y nadie del equipo lo trabajó
  and not exists (select 1 from public.dm_conversaciones x where x.lead_id = l.id and (x.es_lead is not null or x.etapa_manual or trim(x.notas) <> ''))
  and coalesce(trim(ll.sdr_notes), '') = ''
  and num_nonnulls(ll.subavatar, ll.pain, ll.quote, ll.sells_today, ll.sells_what, ll.repurchase_cycle, ll.capital, ll.wanted_when, ll.lane, ll.califica, ll.next_action, ll.no_cuenta_reason) = 0
  and not exists (select 1 from public.lead_events e where e.lead_id = l.id and e.launch_id = ll.launch_id and e.created_by is not null)
  and not exists (select 1 from public.sales_calls s where s.lead_launch_id = ll.id)
  and not exists (select 1 from public.sales_reports s where s.lead_launch_id = ll.id);

delete from public.leads l using private.dm_leads_previos p where p.lead_id = l.id and not p.era_de_antes
  and not exists (select 1 from public.lead_launches y where y.lead_id = l.id and y.id <> p.renglon_id);
delete from public.lead_events e using private.dm_leads_previos p where p.era_de_antes and e.id in (select (x ->> 'id')::uuid from jsonb_array_elements(p.eventos) x);
delete from public.lead_launches ll using private.dm_leads_previos p where ll.id = p.renglon_id;

-- Los que ya habían escrito y volvieron: entraron cuando volvieron.
with v as (
  select ll.id, ll.lead_id, ll.launch_id, private.dm_entro(ll.tracking ->> 'dm', cfg.leads_desde) en
  from public.lead_launches ll, public.dm_config cfg where ll.tracking ? 'dm' and ll.created_at < cfg.leads_desde and ll.id = (private.dm_ll(ll.lead_id)).id
), e as (
  update public.lead_events e set created_at = v.en from v where v.en is not null and e.lead_id = v.lead_id and e.launch_id = v.launch_id and e.summary like 'Entró solo desde Instagram%'
)
update public.lead_launches ll set created_at = v.en from v where v.en is not null and ll.id = v.id;
