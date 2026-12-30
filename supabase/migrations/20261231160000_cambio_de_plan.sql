-- Low ticket: pasarse del plan de USD 49 al de USD 78 pagando la diferencia, sobre la misma suscripción de Whop.
--
-- El cobro de la diferencia (billing_reason 'variant_change') es otro cobro de la misma suscripción. Si Whop lo cobra y
-- no puede aplicar el cambio, lo devuelve entero: eso no puede dejar sin acceso a quien ya pagó su período. Un reembolso
-- total de ese cobro deja de contar como "último cobro" y manda el anterior. El resto de la regla queda igual.
create or replace function public.lp_revisar_corte(p_membership text, p_payment text default null)
returns setof public.whop_access
language plpgsql security invoker set search_path = ''
as $$
declare
  s public.lp_sales;
  v_mem text := p_membership;
  v_corte text;
begin
  if v_mem is null then select x.membership_id into v_mem from public.lp_sales x where x.whop_id = p_payment; end if;
  if v_mem is not null then
    select * into s from public.lp_sales x
    where x.membership_id = v_mem
      and not (x.billing_reason is not distinct from 'variant_change'
        and coalesce(x.reembolso_total, x.amount > 0 and x.refunded_amount >= x.amount * 0.97, false))
    order by x.at desc, x.id desc limit 1;
  else
    select * into s from public.lp_sales x where x.whop_id = p_payment;
  end if;
  if s.whop_id is null then return; end if;
  v_corte := case
    when s.dispute_status in ('lost', 'prevented') then 'contracargo'
    when coalesce(s.reembolso_total, s.amount > 0 and s.refunded_amount >= s.amount * 0.97) then 'reembolso'
  end;
  return query
  update public.whop_access a set
    corte = v_corte,
    corte_at = case when v_corte is null then null else coalesce(case when a.corte = v_corte then a.corte_at end, s.refunded_at, now()) end,
    ended_at = case
      when v_corte is not null then coalesce(a.ended_at, now())
      when a.membership_status in ('canceled', 'expired') and coalesce(a.membership_at, 'infinity'::timestamptz) >= s.at then a.ended_at
      else null end,
    status = case
      when v_corte is not null then 'baja'
      when a.membership_status in ('canceled', 'expired') and coalesce(a.membership_at, 'infinity'::timestamptz) >= s.at then a.status
      else case when a.profile_id is null then 'pagado' else 'activado' end end
  where (a.membership_id = v_mem or (v_mem is null and a.payment_id = p_payment))
    and (v_corte is not null or a.corte in ('reembolso', 'contracargo'))
    and (a.corte is distinct from v_corte or a.status <> 'baja')
  returning a.*;
end;
$$;
