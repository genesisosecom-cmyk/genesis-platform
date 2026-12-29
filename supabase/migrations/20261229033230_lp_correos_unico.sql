-- Mails de una compra: uno solo por persona aunque lleguen varios avisos de Whop al mismo tiempo. Los que fallaron no
-- cuentan, así se pueden volver a mandar.
create unique index lp_correos_compra on public.lp_correos (claim, email) where origen = 'compra' and estado <> 'error';
