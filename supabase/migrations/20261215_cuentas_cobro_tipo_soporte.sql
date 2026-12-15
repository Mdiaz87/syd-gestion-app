-- Tipo de soporte que el ingeniero sube al radicar la cuenta de cobro
-- (pedido de Miguel, 15-dic-2026). Viaja a SYD Gestión con la legalización
-- (legalizar-pago -> tipoCuentaPago): allá Contabilidad decide si el soporte
-- de la solicitud basta para legalizar o si hace falta la factura después.
-- Las cuentas viejas quedan sin tipo (null).
alter table cuentas_cobro add column if not exists tipo_soporte text
  check (tipo_soporte in ('CUENTA DE COBRO', 'FACTURA', 'COTIZACION', 'ORDEN DE COMPRA', 'ANTICIPO', 'REEMBOLSO CAJA MENOR'));
