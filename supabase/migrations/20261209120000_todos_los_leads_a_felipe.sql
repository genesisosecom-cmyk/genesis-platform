-- =====================================================================
-- Todos los leads pasan a Felipe Molina como SDR, con el evento en el historial de cada uno.
-- De ahora en más los leads nuevos van solo a él: es el único SDR activo (matias queda
-- en pausa, conserva su cuenta) y recibe todos los segmentos.
-- =====================================================================
do $$
declare
  fel uuid := (select id from public.sales_reps where name = 'Felipe Molina');
begin
  if fel is null then raise exception 'No encontré a Felipe Molina'; end if;

  update public.sales_reps set sdr_status = 'activo', sdr_segment = 'todos' where id = fel;
  update public.sales_reps set sdr_status = 'pausado' where id <> fel and sdr_status = 'activo';

  insert into public.lead_events (lead_id, launch_id, kind, summary, data, created_by_name)
  select l.id,
    (select ll.launch_id from public.lead_launches ll where ll.lead_id = l.id order by ll.created_at desc limit 1),
    'sdr',
    case when r.id is null then 'Asignado a Felipe Molina (todos los leads van a Felipe)'
         else 'Reasignado de ' || r.name || ' a Felipe Molina (todos los leads van a Felipe)' end,
    jsonb_build_object('sdr_id', fel, 'from_sdr_id', l.sdr_id), 'Admin'
  from public.leads l left join public.sales_reps r on r.id = l.sdr_id
  where l.sdr_id is distinct from fel;

  update public.leads set sdr_id = fel, updated_at = now() where sdr_id is distinct from fel;
end $$;
