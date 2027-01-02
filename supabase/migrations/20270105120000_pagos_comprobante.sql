-- Clientes y pagos: desde ahora, un pago que se registra desde el panel lleva el comprobante, sí o sí.
-- Los pagos de las ventas del CRM (con sales_call_id) siguen con el comprobante opcional del closer.
-- Los pagos que ya estaban registrados no cambian: solo se frena registrar uno nuevo sin comprobante.

create function private.pago_con_comprobante()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.paid_at is not null and nullif(trim(coalesce(new.receipt_path, '')), '') is null and new.sales_call_id is null
     and (tg_op = 'INSERT' or old.paid_at is null) then
    raise exception 'Para registrar el pago hay que adjuntar el comprobante.';
  end if;
  return new;
end;
$$;
create trigger payments_con_comprobante before insert or update of paid_at, receipt_path on public.payments
  for each row execute function private.pago_con_comprobante();
revoke all on function private.pago_con_comprobante() from public, anon, authenticated;

-- Los comprobantes del panel van en el mismo bucket, bajo pagos/<cliente>/…: los admins los suben y los abren.
create or replace function private.can_read_receipt(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_superadmin()
    or exists (select 1 from public.sales_calls where id::text = split_part(p_path, '/', 1) and private.can_see_call(id));
$$;
