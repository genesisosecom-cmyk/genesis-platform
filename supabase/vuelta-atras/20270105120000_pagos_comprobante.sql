-- Deshace 20270105120000_pagos_comprobante.sql. Los comprobantes ya subidos quedan en el bucket y en payments.receipt_path.
drop trigger payments_con_comprobante on public.payments;
drop function private.pago_con_comprobante();
create or replace function private.can_read_receipt(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sales_calls where id::text = split_part(p_path, '/', 1) and private.can_see_call(id));
$$;
