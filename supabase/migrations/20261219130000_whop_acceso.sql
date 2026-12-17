-- Acceso automático al campus para los que compran el low ticket por Whop.
--
-- Cada checkout que arma la función `lp` lleva un código propio (claim) en la metadata y en el
-- link de vuelta (/activar?c=…). Cuando Whop avisa el pago, se guarda acá; el comprador vuelve al
-- campus con su código, elige su contraseña y entra con acceso solo a los módulos del low ticket.
-- Si la suscripción se corta (cancelada o vencida), la cuenta creada por Whop se desactiva; si
-- vuelve a pagar, se reactiva. A los alumnos que ya tenían cuenta nunca se les quita nada.
-- La escribe solo la Edge Function `lp` (service role). El admin la lee.

create table public.whop_access (
  claim text primary key check (length(claim) between 16 and 80),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  status text not null default 'pagado' check (status in ('pagado', 'activado', 'baja')),
  email text,
  whop_user_id text,
  membership_id text,
  payment_id text,
  plan text,
  landing text,
  profile_id uuid references public.profiles (id) on delete set null,
  -- true si la cuenta del campus la creó la compra: solo esas se desactivan con la baja.
  created_user boolean not null default false,
  activated_at timestamptz
);
create index whop_access_membership on public.whop_access (membership_id);
create index whop_access_email on public.whop_access (lower(email));
create index whop_access_created on public.whop_access (created_at desc);

alter table public.whop_access enable row level security;
create policy "whop_access: admin ve" on public.whop_access
  for select to authenticated using ((select private.is_superadmin()));
alter publication supabase_realtime add table public.whop_access;
