-- Vuelta atrás de los leads de Instagram. Para frenarlo sin borrar nada alcanza con apagar "Cargar los leads solos" en Ajustes de Dm Instagram.
-- Saca los leads que entraron solos y nadie trabajó: sin llamadas, sin mail ni teléfono y sin cambios de una persona. Los demás quedan.
drop trigger if exists dm_conversaciones_lead on public.dm_conversaciones;
drop trigger if exists dm_conversaciones_agenda on public.dm_conversaciones;
drop trigger if exists lead_launches_dm on public.lead_launches;
drop trigger if exists ghl_appointments_dm_antes on public.ghl_appointments;
drop trigger if exists ghl_appointments_dm on public.ghl_appointments;
delete from public.leads l where l.instagram is not null and l.email is null and l.phone is null and l.sdr_id is null
  and exists (select 1 from public.lead_launches ll where ll.lead_id = l.id and ll.tracking ? 'dm')
  and not exists (select 1 from public.lead_launches ll join public.sales_calls s on s.lead_launch_id = ll.id where ll.lead_id = l.id)
  and not exists (select 1 from public.lead_events e where e.lead_id = l.id and e.created_by is not null);
do $mig$
declare
  d text;
begin
  d := pg_get_functiondef('private.dm_recalcular(text)'::regprocedure);
  d := regexp_replace(d, 'lower\(coalesce\(g\.status, ''''\)\) not in .*?interval ''1 hour''\);', 'g.status is distinct from ''cancelled'' and g.created_at >= c.empezo_en;');
  execute d;
  d := pg_get_functiondef('public.funnel_overview(text, date, date)'::regprocedure);
  d := replace(d, $q$(select count(*) from leads l join public.lead_launches ll on ll.id = l.id where l.keyword is not null or ll.entry_channel in ('instagram_dm', 'instagram_comentario')),$q$, $q$(select count(*) from leads where keyword is not null),$q$);
  d := replace(d, $q$(select count(*) from leads l join public.lead_launches ll on ll.id = l.id where l.calificado and (l.keyword is not null or ll.entry_channel in ('instagram_dm', 'instagram_comentario'))),$q$, $q$(select count(*) from leads where keyword is not null and calificado),$q$);
  execute d;
end
$mig$;
drop function public.dm_leads_estado(), public.dm_leads_cargar(integer), public.dm_leads_configurar(boolean, text[]), public.dm_lead(text), public.dm_es_lead(text, boolean), public.dm_contacto(text, text, text);
drop function private.dm_cita(), private.dm_cita_antes(), private.dm_lead_conversacion(), private.dm_conversacion_lead(), private.dm_conversacion_antes(), private.dm_leads_faltan(), private.dm_a_lead(text, boolean, boolean), private.dm_etapa_del_lead(text, text, boolean),
  private.dm_contacto_del_chat(text), private.dm_contactar(uuid, text, text, boolean), private.lead_unir(uuid, uuid), private.dm_fuera(public.dm_conversaciones, public.dm_config), private.dm_entro(text, timestamptz), private.dm_ciclo(), private.dm_ll(uuid), private.dm_etapas_de(text), private.dm_stage_de(text);
alter table public.dm_conversaciones drop column es_lead, drop column agenda_desde;
alter table public.dm_config drop column leads_auto, drop column no_leads;
