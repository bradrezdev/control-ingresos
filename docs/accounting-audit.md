# Auditoría de consistencia contable

La aplicación conserva compras, vencimientos y liquidez como conceptos distintos.
Los importes se almacenan en centavos enteros; no se convierten monedas de forma implícita.

## Defectos reproducidos y correcciones

| Hallazgo | Corrección |
| --- | --- |
| Un rango abierto mostraba movimientos pero totales cero. | La lista y el resumen reutilizan el mismo filtro de fechas, cuenta, búsqueda y moneda. |
| Cuotas calculadas con distintas reglas de redondeo. | Una regla común conserva la suma en centavos para plazos de 1 a 48 meses. |
| Una primera cuota antigua podía resolver al vencimiento anterior a la compra. | El primer vencimiento nunca precede al ciclo contractual de la compra; no se reescribe el dato original. |
| Deuda calculada multiplicando una cuota redondeada. | Suma exacta de las cuotas pendientes; incluye los planes comprados aún no iniciados. |
| Las compras a meses navegaban a una hoja inexistente. | Ficha con calendario, importe, saldo programado y acceso a tarjeta. |
| Un cargo recurrente financiado se contabilizaba completo. | Genera cuotas por cada recurrencia y omite el pronóstico si ya existe la compra real correspondiente. |
| Los cargos fijos podían empezar en un mes anterior al alta real. | Primer cargo local programado y anclaje de recurrencia no retroactivo. |
| Cambiar la moneda reinterpretaba saldos previos. | Conserva la moneda de tarjetas, fijos y transacciones, y filtra cada agregación. |
| Archivar una tarjeta podía ocultar vencimientos y compras pendientes. | Se archiva de la cartera, pero conserva las obligaciones. |
| Una deuda confirmada anterior al saldo inicial se omitía. | Reserva el importe pendiente y permite conciliarlo por vencimiento. |
| La simulación no consultaba el dinero realmente disponible. | Usa el saldo real y la proyección por quincena, además del presupuesto. |
| Depósitos reales y esperados se sumaban de manera diferente entre vistas. | Los depósitos registrados el día esperado sustituyen la previsión; otros ingresos se agregan por separado. |
| Respaldos aceptaban identificadores repetidos y centavos fraccionarios; algunos timestamps históricos no se normalizaban antes de validar. | Validación exacta, unicidad y normalización de fechas previa al import. |

## Invariantes de regresión

- La suma de las cuotas coincide con el costo de cada plan.
- Los pagos se agrupan por vencimiento, mientras que el historial de compras conserva la fecha original.
- El estado de cuenta confirmado reemplaza las estimaciones de ese vencimiento, no las suma.
- Un saldo de ciclo abierto incluye solo los cargos posteriores a su fecha de consulta.
- Pagos domiciliados registrados y previstos no se duplican; un importe desconocido se señala como pendiente.
- Un respaldo importado y exportado conserva los registros por identificador.
- Las simulaciones nunca crean movimientos.
- Los importes de monedas distintas no se suman sin conversión.

Las pruebas automatizadas están en `src/engine/__tests__/accountingAudit.test.ts` y las suites existentes. Las pruebas usan datos sintéticos.

## Alcance

Esto verifica la aritmética y los flujos de software. Una obligación prevista no confirma que se pagó; la conciliación bancaria requiere los estados de cuenta reales. Ante información incompleta, el saldo proyectado se presenta como suma de importes conocidos, no como garantía de solvencia.
