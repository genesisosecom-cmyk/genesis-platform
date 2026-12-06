-- =====================================================================
-- Corrección manual del segmento (B2C / B2B) de un lead.
-- La puede hacer el admin, el SDR del lead (o cualquier SDR si no tiene) y el closer del lead.
-- Queda segment_source = 'manual' (ni el registro ni la aplicación lo pisan después),
-- quién y cuándo, y un evento 'segmento' en el historial con de qué a qué.
-- p_segment = null vuelve al segmento automático (el que salga del registro).
-- =====================================================================

alter table public.lead_launches
  add column segment_updated_at timestamptz,
  add column segment_updated_by_name text;

create or replace function public.crm_set_segment(p_lead_launch uuid, p_segment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ll public.lead_launches;
  owner uuid;
  seg text := nullif(lower(trim(coalesce(p_segment, ''))), '');
  auto text;
begin
  select * into ll from public.lead_launches where id = p_lead_launch for update;
  if ll.id is null then raise exception 'Lead no encontrado'; end if;
  select sdr_id into owner from public.leads where id = ll.lead_id;
  if not (private.is_superadmin() or (owner is null and private.my_sdr_id() is not null)
          or private.is_lead_sdr(ll.lead_id) or private.is_lead_closer(ll.lead_id)) then
    raise exception 'Sin permisos sobre este lead';
  end if;
  if seg is not null and seg not in ('b2c', 'b2b') then
    raise exception 'Segmento inválido: %', p_segment;
  end if;

  if seg is null then
    -- Volver al automático: lo que dice el registro.
    auto := private.segmento_optin(ll.inversion_meta, ll.ahorro);
    update public.lead_launches
      set segment = auto, segment_source = case when auto is not null then 'optin' end,
          segment_updated_at = now(), segment_updated_by_name = private.actor_name()
      where id = p_lead_launch;
  else
    update public.lead_launches
      set segment = seg, segment_source = 'manual',
          segment_updated_at = now(), segment_updated_by_name = private.actor_name()
      where id = p_lead_launch;
  end if;

  perform private.log_event(ll.lead_id, ll.launch_id, 'segmento',
    'Segmento: ' || coalesce(upper(ll.segment), 'sin segmento') || ' → '
      || coalesce(upper(seg), 'automático (' || coalesce(upper(auto), 'sin segmento') || ')'),
    jsonb_build_object('de', ll.segment, 'de_fuente', ll.segment_source, 'a', coalesce(seg, auto), 'manual', seg is not null));
end;
$$;
revoke all on function public.crm_set_segment(uuid, text) from public, anon;
grant execute on function public.crm_set_segment(uuid, text) to authenticated;
