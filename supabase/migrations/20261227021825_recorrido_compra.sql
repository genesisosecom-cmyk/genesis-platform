-- Recorrido del comprador del low ticket: que nadie pague y quede sin entrar.
--
-- lp_checkouts: cada pago que se empezó, con su código de acceso. Sirve para ver quién llegó al pago y no compró.
-- whop_eventos: todo lo que avisa Whop (pagos, pagos rechazados, reembolsos, contracargos, membresías), tal cual
--               llegó. Se guarda primero y se procesa después: si algo falla, queda el error y Whop reintenta.
-- lp_correos:   los mails de acceso que se mandaron (para no repetir y para limitar pedidos). Sin el contenido.
-- lp_sales y whop_access suman lo que hacía falta para renovaciones, reembolsos, contracargos y cambios de plan.
-- Todo lo escribe solo la Edge Function `lp` (service role). El admin lo lee.

create table public.lp_checkouts (
  claim text primary key check (length(claim) between 16 and 80),
  at timestamptz not null default now(),
  landing text,
  titular text,
  plan text,
  session text,
  utm jsonb not null default '{}'::jsonb
);
create index lp_checkouts_at on public.lp_checkouts (at desc);
create index lp_checkouts_session on public.lp_checkouts (session);

create table public.whop_eventos (
  id text primary key,
  tipo text not null,
  at timestamptz not null default now(),
  recibido_at timestamptz not null default now(),
  -- true: es del low ticket. false: otro producto de la misma cuenta de Whop. null: todavía no se sabe.
  low_ticket boolean,
  objeto_id text,
  payment_id text,
  membership_id text,
  whop_user_id text,
  email text,
  plan text,
  amount numeric,
  currency text,
  estado text,
  motivo text,
  procesado_at timestamptz,
  error text,
  raw jsonb not null
);
create index whop_eventos_at on public.whop_eventos (at desc);
create index whop_eventos_tipo on public.whop_eventos (tipo, at desc);
create index whop_eventos_payment on public.whop_eventos (payment_id);
create index whop_eventos_membership on public.whop_eventos (membership_id);

create table public.lp_correos (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text not null,
  tipo text not null check (tipo in ('activar', 'sumada', 'clave')),
  claim text,
  estado text not null default 'enviando' check (estado in ('enviando', 'enviado', 'error')),
  detalle text,
  origen text
);
create index lp_correos_email on public.lp_correos (lower(email), at desc);
create index lp_correos_origen on public.lp_correos (origen, at desc);

alter table public.lp_checkouts enable row level security;
alter table public.whop_eventos enable row level security;
alter table public.lp_correos enable row level security;
create policy "lp_checkouts: admin ve" on public.lp_checkouts for select to authenticated using ((select private.is_superadmin()));
create policy "whop_eventos: admin ve" on public.whop_eventos for select to authenticated using ((select private.is_superadmin()));
create policy "lp_correos: admin ve" on public.lp_correos for select to authenticated using ((select private.is_superadmin()));

-- Ventas: qué cobro es (compra, renovación, cambio de plan) y qué pasó después (reembolso, contracargo).
alter table public.lp_sales
  add column membership_id text,
  add column billing_reason text,
  add column refunded_amount numeric not null default 0,
  add column refunded_at timestamptz,
  add column dispute_status text,
  add column disputed_at timestamptz;
create index lp_sales_membership on public.lp_sales (membership_id);
update public.lp_sales set
  membership_id = coalesce(raw #>> '{data,membership_id}', raw #>> '{data,membership,id}'),
  billing_reason = raw #>> '{data,billing_reason}';
comment on column public.lp_sales.billing_reason is
  'subscription_create = compra nueva; subscription_cycle = renovación; variant_change = cambio de plan. La renovación hereda la landing de la compra: para contar ventas nuevas hay que filtrar por acá.';

-- Accesos: estado real de la membresía en Whop y lo que tenía la cuenta antes de la compra.
alter table public.whop_access
  add column membership_status text,
  add column membership_at timestamptz,
  add column cancel_at_period_end boolean,
  add column renews_at timestamptz,
  add column ended_at timestamptz,
  add column previo jsonb;
comment on column public.whop_access.cancel_at_period_end is 'true: ya canceló y conserva el acceso hasta renews_at.';

-- ---------- Alta y actualización de un acceso, en un solo paso ----------
-- El aviso del pago y el de la membresía pueden llegar juntos y en cualquier orden: el segundo completa lo que
-- falta y no pisa lo que ya está. Un código que ya se usó en otra compra no se reutiliza.
create function public.lp_registrar_acceso(p jsonb)
returns public.whop_access
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_claim text := p ->> 'claim';
  v_mem text := p ->> 'membership_id';
  v_pago text := p ->> 'payment_id';
  v_pagado timestamptz := (p ->> 'paid_at')::timestamptz;
  v_plan text := p ->> 'plan';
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

  update public.whop_access a set
    paid_at = greatest(a.paid_at, v_pagado),
    email = coalesce(a.email, p ->> 'email'),
    whop_user_id = coalesce(a.whop_user_id, p ->> 'whop_user_id'),
    membership_id = coalesce(a.membership_id, v_mem),
    payment_id = coalesce(a.payment_id, v_pago),
    landing = coalesce(a.landing, p ->> 'landing'),
    -- El plan manda el del último cobro (cambio de 49 a 78 sobre la misma suscripción).
    plan = case when v_plan is not null and (a.plan is null or a.paid_at is null or v_pagado >= a.paid_at) then v_plan else a.plan end,
    ended_at = case when a.status = 'baja' and v_pagado > coalesce(a.membership_at, '-infinity'::timestamptz) then null else a.ended_at end,
    -- Un cobro posterior a la baja devuelve el acceso. Uno viejo que llega tarde, no.
    status = case
      when a.status = 'baja' and v_pagado is not null and v_pagado > coalesce(a.membership_at, '-infinity'::timestamptz)
        then case when a.profile_id is null then 'pagado' else 'activado' end
      else a.status end
  where a.claim = r.claim
  returning * into r;
  return r;
end;
$$;

-- ---------- Cambio de estado de una membresía ----------
-- Solo 'canceled' y 'expired' sacan el acceso. Un aviso más viejo que el último que se procesó no cambia nada.
create function public.lp_membresia(p jsonb)
returns setof public.whop_access
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_estado text := p ->> 'status';
  v_at timestamptz := coalesce((p ->> 'at')::timestamptz, now());
begin
  return query
  update public.whop_access a set
    membership_status = v_estado,
    membership_at = v_at,
    cancel_at_period_end = coalesce((p ->> 'cancel_at_period_end')::boolean, a.cancel_at_period_end),
    renews_at = coalesce((p ->> 'renews_at')::timestamptz, a.renews_at),
    ended_at = case
      when v_estado in ('canceled', 'expired') then coalesce(a.ended_at, v_at)
      when v_estado in ('active', 'trialing', 'past_due', 'completed') then null
      else a.ended_at end,
    plan = coalesce(p ->> 'plan', a.plan),
    whop_user_id = coalesce(a.whop_user_id, p ->> 'whop_user_id'),
    status = case
      when v_estado in ('canceled', 'expired') then 'baja'
      when v_estado in ('active', 'trialing', 'past_due', 'completed') and a.status = 'baja'
        then case when a.profile_id is null then 'pagado' else 'activado' end
      else a.status end
  where a.membership_id = p ->> 'membership_id'
    and (a.membership_at is null or a.membership_at <= v_at)
  returning a.*;
end;
$$;

-- Busca una cuenta por mail exacto, sin importar mayúsculas.
create function public.lp_perfil_por_mail(p_email text)
returns table (id uuid, email text, modules_restricted boolean, active boolean, role text, plan text)
language sql stable security invoker
set search_path = ''
as $$
  select p.id, p.email, p.modules_restricted, p.active, p.role, p.plan
  from public.profiles p where lower(p.email) = lower(trim(p_email))
  order by p.active desc, p.created_at limit 1;
$$;

revoke execute on function public.lp_registrar_acceso(jsonb), public.lp_membresia(jsonb), public.lp_perfil_por_mail(text) from public, anon, authenticated;
grant execute on function public.lp_registrar_acceso(jsonb), public.lp_membresia(jsonb), public.lp_perfil_por_mail(text) to service_role;

-- ---------- Clave interna para el repaso automático ----------
insert into private.webhook_tokens (name, token)
values ('lp_interno', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict do nothing;

create function public.lp_clave_ok(p_token text)
returns boolean
language sql stable security definer
set search_path = ''
as $$ select private.check_webhook_token('lp_interno', p_token); $$;
revoke execute on function public.lp_clave_ok(text) from public, anon, authenticated;
grant execute on function public.lp_clave_ok(text) to service_role;

-- El botón fijo de la landing se puede medir aparte, sin sumarlo a los clics de comprar.
alter table public.lp_events drop constraint if exists lp_events_event_check;
alter table public.lp_events add constraint lp_events_event_check check (event in ('visita', 'oferta', 'click', 'fijo'));

-- ---------- Pagos rechazados, listos para el admin ----------
-- Uno por intento avisado. recovered_at: cuándo entró después un cobro de la misma suscripción o del mismo mail.
create view public.lp_payment_failures with (security_invoker = on) as
select e.id, e.payment_id as whop_id, e.membership_id, e.whop_user_id, e.at, e.email, e.plan, e.amount, e.currency, e.motivo as reason,
  (select min(s.at) from public.lp_sales s
   where s.at >= e.at and (s.whop_id = e.payment_id or s.membership_id = e.membership_id or lower(s.email) = lower(e.email))) as recovered_at
from public.whop_eventos e
where e.tipo = 'payment.failed' and e.low_ticket is not false;
revoke all on public.lp_payment_failures from anon;
