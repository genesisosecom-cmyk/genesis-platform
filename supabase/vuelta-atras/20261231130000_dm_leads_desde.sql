-- Devuelve a Leads a los previos al 29/12 desde la copia, y saca la fecha de corte.
-- Quien mientras tanto volvió a entrar solo, queda como está.
select set_config('dm.sync', '1', true);
insert into public.leads select (jsonb_populate_record(null::public.leads, p.lead)).* from private.dm_leads_previos p
  where not p.era_de_antes and not exists (select 1 from public.leads l where l.id = p.lead_id or l.instagram = p.lead ->> 'instagram' or l.email = p.lead ->> 'email' or l.phone = p.lead ->> 'phone');
insert into public.lead_launches select (jsonb_populate_record(null::public.lead_launches, p.renglon)).* from private.dm_leads_previos p
  where exists (select 1 from public.leads l where l.id = p.lead_id) and (private.dm_ll(p.lead_id)).id is null;
insert into public.lead_events select (jsonb_populate_record(null::public.lead_events, x)).* from private.dm_leads_previos p, jsonb_array_elements(p.eventos) x
  where exists (select 1 from public.lead_launches ll where ll.id = p.renglon_id) on conflict do nothing;
update public.dm_conversaciones c set lead_id = p.lead_id from private.dm_leads_previos p where c.id = p.conversacion_id and c.lead_id is null and exists (select 1 from public.lead_launches ll where ll.id = p.renglon_id);
select set_config('dm.sync', '', true);
do $mig$
begin
  execute replace(pg_get_functiondef('private.dm_a_lead(text, boolean, boolean)'::regprocedure), 'greatest(ciclo.starts_at, cfg.leads_desde)', 'ciclo.starts_at');
  execute replace(pg_get_functiondef('private.dm_leads_faltan()'::regprocedure), 'greatest(l.starts_at, cfg.leads_desde)', 'l.starts_at');
end
$mig$;
alter table public.dm_config drop column leads_desde;
drop table private.dm_leads_previos;
