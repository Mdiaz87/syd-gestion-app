-- Comprobante de la transferencia en cada cuenta de cobro pagada (pedido de
-- Miguel, 2026-12-04: Rafael/Aqqua no tenía cómo ver el soporte del pago).
-- [{nombre, url, subido_por, fecha}] — archivos en Drive, como los soportes.
alter table cuentas_cobro add column if not exists comprobantes_pago jsonb not null default '[]';
