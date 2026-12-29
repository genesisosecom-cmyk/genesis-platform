-- Compras avisadas a Meta (API de conversiones). Una fila por pago: la clave primaria asegura un solo aviso.
-- lp_checkouts.navegador guarda, hasta que se avisa la compra, lo que Meta pide de un evento web.
alter table public.lp_checkouts add column navegador jsonb;
comment on column public.lp_checkouts.navegador is 'fbp, fbc, navegador, IP y página al tocar pagar. Se borra al avisar la compra, o a los 7 días.';

create table public.lp_meta_compras (
  payment_id text primary key,
  claim text not null,
  at timestamptz not null,
  estado text not null default 'enviando' check (estado in ('enviando', 'enviado', 'error', 'vencido')),
  intentos integer not null default 1,
  tocado_at timestamptz not null default now(),
  detalle text
);
create index lp_meta_compras_estado on public.lp_meta_compras (estado) where estado in ('enviando', 'error');
alter table public.lp_meta_compras enable row level security;
create policy "lp_meta_compras: admin ve" on public.lp_meta_compras for select to authenticated using ((select private.is_superadmin()));
