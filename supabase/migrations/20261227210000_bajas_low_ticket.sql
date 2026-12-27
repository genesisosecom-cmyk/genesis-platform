-- Low ticket: cuándo termina un acceso, y que una cuenta sin acceso no lea ni escriba nada del campus.
--
-- 1. Cuándo termina: la suscripción se canceló o venció; se devolvió entero el último cobro; se perdió su
--    contracargo; o pasó el período pago más unos días sin que entre otro cobro. Un reembolso parcial o un
--    contracargo abierto no cambian nada. Se decide mirando lo guardado, así que da igual en qué orden lleguen
--    los avisos o si se repiten.
-- 2. Cuenta desactivada: la base responde vacío aunque la sesión siga abierta. Los datos quedan guardados y
--    vuelven con el acceso.

-- ---------- 1. Fin del acceso ----------
alter table public.lp_sales add column reembolso_total boolean;
comment on column public.lp_sales.reembolso_total is
  'Lo que dice Whop (substatus). null: no se sabe, se compara el monto. Un pago en otra moneda puede devolver unos centavos más o menos que el total.';

alter table public.whop_access
  add column corte text check (corte in ('reembolso', 'contracargo', 'sin_pago')),
  add column corte_at timestamptz,
  add column modulos text[];
comment on column public.whop_access.corte is
  'Por qué terminó aunque Whop no haya avisado una baja: reembolso total, contracargo perdido, o período vencido sin otro cobro.';
comment on column public.whop_access.modulos is 'Módulos que esta compra le sumó a una cuenta que ya existía: se sacan si la compra termina.';

-- Aviso (o lectura) del estado de una suscripción. Un aviso más viejo que el último que se procesó no cambia nada.
create or replace function public.lp_membresia(p jsonb)
returns setof public.whop_access
language plpgsql security invoker set search_path = ''
as $$
declare
  v_estado text := p ->> 'status';
  v_at timestamptz := coalesce((p ->> 'at')::timestamptz, now());
  v_viva boolean := v_estado in ('active', 'trialing', 'past_due', 'completed');
  v_fin boolean := v_estado in ('canceled', 'expired');
begin
  return query
  update public.whop_access a set
    membership_status = v_estado,
    membership_at = v_at,
    cancel_at_period_end = coalesce((p ->> 'cancel_at_period_end')::boolean, a.cancel_at_period_end),
    renews_at = coalesce((p ->> 'renews_at')::timestamptz, a.renews_at),
    plan = coalesce(p ->> 'plan', a.plan),
    whop_user_id = coalesce(a.whop_user_id, p ->> 'whop_user_id'),
    -- 'sin_pago' lo pone la fecha: si Whop dice que sigue viva y el período nuevo no venció, se levanta.
    -- Un reembolso total o un contracargo perdido no se levantan con esto: hace falta otro cobro.
    corte = case when v_viva and a.corte = 'sin_pago' and (v_estado = 'completed' or (p ->> 'renews_at')::timestamptz > now()) then null else a.corte end,
    ended_at = case
      when v_fin then coalesce(a.ended_at, v_at)
      when v_viva and (a.corte is null or (a.corte = 'sin_pago' and (v_estado = 'completed' or (p ->> 'renews_at')::timestamptz > now()))) then null
      else a.ended_at end,
    status = case
      when v_fin then 'baja'
      when v_viva and a.status = 'baja' and (a.corte is null or (a.corte = 'sin_pago' and (v_estado = 'completed' or (p ->> 'renews_at')::timestamptz > now())))
        then case when a.profile_id is null then 'pagado' else 'activado' end
      else a.status end
  where a.membership_id = p ->> 'membership_id'
    and (a.membership_at is null or a.membership_at <= v_at)
  returning a.*;
end;
$$;

-- Mira el último cobro de una suscripción (o ese pago, si no tiene) y pone o saca el corte por reembolso o
-- contracargo. Devuelve los accesos que cambiaron.
create function public.lp_revisar_corte(p_membership text, p_payment text default null)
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
    select * into s from public.lp_sales x where x.membership_id = v_mem order by x.at desc, x.id desc limit 1;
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

-- Un cobro nuevo también levanta el corte por falta de pago. El de reembolso lo decide lp_revisar_corte.
create or replace function public.lp_registrar_acceso(p jsonb)
returns public.whop_access
language plpgsql security invoker set search_path = ''
as $$
declare
  v_claim text := p ->> 'claim';
  v_mem text := p ->> 'membership_id';
  v_pago text := p ->> 'payment_id';
  v_pagado timestamptz := (p ->> 'paid_at')::timestamptz;
  v_plan text := p ->> 'plan';
  v_vuelve boolean;
  r public.whop_access;
begin
  perform pg_advisory_xact_lock(hashtextextended(coalesce(v_mem, v_pago, v_claim), 42));
  if v_mem is not null then
    select * into r from public.whop_access where membership_id = v_mem order by created_at limit 1 for update;
  end if;
  if r.claim is null and v_pago is not null then
    select * into r from public.whop_access where payment_id = v_pago limit 1 for update;
  end if;
  if r.claim is null then
    select * into r from public.whop_access where claim = v_claim for update;
    if r.claim is not null and r.membership_id is distinct from v_mem and r.membership_id is not null then
      r := null;
      v_claim := 'whop_' || coalesce(v_pago, v_mem);
    end if;
  end if;

  if r.claim is null then
    insert into public.whop_access (claim, paid_at, status, email, whop_user_id, membership_id, payment_id, plan, landing)
    values (v_claim, v_pagado, 'pagado', p ->> 'email', p ->> 'whop_user_id', v_mem, v_pago, v_plan, p ->> 'landing')
    on conflict (claim) do nothing
    returning * into r;
    if r.claim is null then
      select * into r from public.whop_access where claim = v_claim;
    end if;
    return r;
  end if;

  -- Un cobro posterior a la baja devuelve el acceso. Uno viejo que llega tarde, no.
  v_vuelve := r.status = 'baja' and v_pagado is not null and (
    (r.corte is null and v_pagado > coalesce(r.membership_at, '-infinity'::timestamptz))
    or (r.corte = 'sin_pago' and v_pagado > coalesce(r.paid_at, '-infinity'::timestamptz)));
  update public.whop_access a set
    paid_at = greatest(a.paid_at, v_pagado),
    email = coalesce(a.email, p ->> 'email'),
    whop_user_id = coalesce(a.whop_user_id, p ->> 'whop_user_id'),
    membership_id = coalesce(a.membership_id, v_mem),
    payment_id = coalesce(a.payment_id, v_pago),
    landing = coalesce(a.landing, p ->> 'landing'),
    -- El plan manda el del último cobro (cambio de 49 a 78 sobre la misma suscripción).
    plan = case when v_plan is not null and (a.plan is null or a.paid_at is null or v_pagado >= a.paid_at) then v_plan else a.plan end,
    corte = case when v_vuelve then null else a.corte end,
    corte_at = case when v_vuelve then null else a.corte_at end,
    ended_at = case when v_vuelve then null else a.ended_at end,
    status = case when v_vuelve then case when a.profile_id is null then 'pagado' else 'activado' end else a.status end
  where a.claim = r.claim
  returning * into r;
  return r;
end;
$$;

-- Accesos vivos con el período pago terminado y sin otro cobro. Whop reintenta un rechazo durante 5 días: se dan 7.
-- Si ya había cancelado, alcanza con uno.
create function public.lp_vencidos(p_dias integer default 28)
returns setof public.whop_access
language sql stable security invoker set search_path = ''
as $$
  select a.* from public.whop_access a
  where a.status <> 'baja' and a.membership_id is not null and a.membership_status is distinct from 'completed'
    and coalesce(a.paid_at, a.renews_at) is not null
    and not exists (select 1 from public.lp_sales s where s.membership_id = a.membership_id and s.billing_reason = 'one_time')
    and now() > greatest(a.renews_at, a.paid_at + make_interval(days => p_dias)) + case when a.cancel_at_period_end then interval '1 day' else interval '7 days' end
  order by a.paid_at limit 50;
$$;

create function public.lp_cortar_sin_pago(p_claim text, p_paid_at timestamptz)
returns setof public.whop_access
language sql security invoker set search_path = ''
as $$
  update public.whop_access a set corte = 'sin_pago', corte_at = now(), ended_at = coalesce(a.ended_at, now()), status = 'baja'
  where a.claim = p_claim and a.status <> 'baja' and a.paid_at is not distinct from p_paid_at
  returning a.*;
$$;

revoke execute on function public.lp_revisar_corte(text, text), public.lp_vencidos(integer), public.lp_cortar_sin_pago(text, timestamptz) from public, anon, authenticated;
grant execute on function public.lp_revisar_corte(text, text), public.lp_vencidos(integer), public.lp_cortar_sin_pago(text, timestamptz) to service_role;

-- ---------- 2. Cuenta desactivada: nada del campus ----------
create function private.cuenta_activa()
returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active); $$;
revoke all on function private.cuenta_activa() from public, anon;
grant execute on function private.cuenta_activa() to authenticated;

create or replace function private.can_see_module(p_module_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active
      and (not coalesce(p.modules_restricted, false)
        or coalesce(private.is_superadmin(), false)
        or exists (select 1 from public.member_module_access m where m.user_id = p.id and m.module_id = p_module_id)));
$$;

-- Restrictivas: se suman a las que ya hay y no abren nada.
do $$
declare t text;
begin
  foreach t in array array['modules', 'module_sections', 'lessons', 'lesson_resources', 'lesson_progress', 'tools', 'onboarding_responses',
                           'ad_searches', 'tb_tests', 'tb_steps', 'tb_messages', 'tb_connections', 'tb_costs', 'tb_approvals', 'tb_tracker_days', 'tb_tracker_sets'] loop
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select private.cuenta_activa())) with check ((select private.cuenta_activa()))',
                   t || ': cuenta activa', t);
  end loop;
end $$;
create policy "toolbox: cuenta activa" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'toolbox' or (select private.cuenta_activa())) with check (bucket_id <> 'toolbox' or (select private.cuenta_activa()));

create or replace function public.touch_last_seen()
returns void language sql security definer set search_path = ''
as $$ update public.profiles set last_seen_at = now() where id = (select auth.uid()) and active; $$;

create or replace function public.my_onboarding_context()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'full_name', coalesce(nullif(c.full_name, ''), p.full_name),
    'email', p.email,
    'phone', c.phone,
    'program', c.program
  )
  from public.profiles p
  left join lateral (
    select * from public.clients c
    where c.profile_id = p.id or (c.profile_id is null and lower(c.email) = lower(p.email))
    order by (c.profile_id = p.id) desc nulls last, c.created_at desc
    limit 1
  ) c on true
  where p.id = (select auth.uid()) and p.active;
$$;

create or replace function public.save_onboarding(p_answers jsonb, p_step integer, p_complete boolean default false)
returns public.onboarding_responses
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  r public.onboarding_responses;
begin
  if me is null then raise exception 'No autenticado'; end if;
  if not private.cuenta_activa() then raise exception 'Tu acceso al campus no está activo.' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'Respuestas inválidas'; end if;
  if pg_column_size(p_answers) > 500000 then raise exception 'Las respuestas son demasiado largas'; end if;

  insert into public.onboarding_responses as o (user_id, answers, step, completed_at)
  values (me, coalesce(p_answers, '{}'::jsonb), greatest(coalesce(p_step, 0), 0), case when p_complete then now() end)
  on conflict (user_id) do update set
    answers = excluded.answers,
    step = excluded.step,
    updated_at = now(),
    completed_at = coalesce(o.completed_at, excluded.completed_at),
    reviewed = case when p_complete then false else o.reviewed end
  returning * into r;
  return r;
end;
$$;
