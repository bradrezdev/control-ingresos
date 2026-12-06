# Planificación financiera y presupuestos por tarjeta

El registro mensual se conserva. El Dashboard prioriza presupuestos personales y vencimientos previstos, sin confundirlos con crédito bancario, deuda total ni saldo de cuenta. La aplicación y los respaldos permanecen locales.

## Contratos
- **Tarjetas:** tope personal opcional, en centavos enteros no negativos (0 es válido). Débito: gasto del mes; crédito: consumos y cuotas MSI según vencimiento. No bloquea gastos. Tarjetas activas ordenadas por prioridad. Las archivadas conservan obligaciones e historial.
- **Quincenas:** vencimientos del 1 al 15 y del 16 al último día del mes; son estimaciones, no liquidaciones verificadas. Cada compra a crédito se cuenta en su vencimiento, sin volver a sumar el importe de la compra ni duplicar pagos fijos identificados.
- **Ingresos:** importe neto, frecuencia semanal con fecha de referencia, dos días al mes o un día mensual; ajustar al fin de mes y no crear movimientos reales. El balance compara ingresos previstos con obligaciones conocidas y distingue déficit de falta de configuración. Sin saldos iniciales no se presume liquidez.
- **Categorías:** hasta tres meses calendario completos de historial disponible; los meses sin gasto dentro de ese periodo cuentan como cero. Solo movimientos registrados; los MSI contribuyen por cuota. Cuatro filas visibles con desplazamiento vertical.
- **Navegación:** carrusel nativo y accesible en Dashboard y Tarjetas; una tarjeta completa por posición en Mi cartera. Sin cambios a la operación de Pagos fijos ni a los datos históricos. Campos nuevos opcionales y compatibles con IndexedDB y respaldos existentes.

## Verificación
Probar fechas de corte y pago (15/16, febrero bisiesto, cambio de año), redondeo MSI, presupuesto 0/ausente/excedido, calendario de 4 y 5 cobros, previsión sin doble cargo, respaldos, estados vacíos y navegación con scroll/teclado.

- **Simulación:** vista previa opcional dentro de Nueva transacción. Reutiliza el borrador y el motor de fechas y compromisos; no escribe registros hasta guardar explícitamente la transacción. Señala límites de la previsión (no conoce saldo bancario real).
- **Datos históricos:** sin registros formales de liquidación, las cifras no certifican adeudos ni pagos realizados. Para distinguir movimientos internos de gastos reales por transferencia, categorízalos como «Pago de tarjeta» o «Transferencia interna». La relación con un pago fijo usa medio, tarjeta, importe, fecha y descripción normalizada; no adivina equivalencias. No se convierten divisas: las previsiones usan la moneda configurada.

### Ajustes visuales y primer uso
- La descripción visual de la asesoría guía la jerarquía: «Mis finanzas», cifras protagonistas, carruseles diferenciados y superficies coherentes en las demás pantallas. El aviso de vencimiento precede al selector de mes.
- Ajustes muestra «Ingresos y moneda» sin exponer el límite mensual global. El dato histórico se conserva en los respaldos.
- El día de pago se fija en el calendario. Si es igual o anterior al día nominal de corte usa el mes siguiente; si el mes no tiene ese día, usa su último día. Antes de que el usuario lo configure, una tarjeta antigua conserva el cálculo por plazo.
- Un recorrido opcional dirige a ingresos, alta de tarjeta y alta de movimiento, sin alterar datos ni bloquear la app. Se puede repetir desde Ajustes.
