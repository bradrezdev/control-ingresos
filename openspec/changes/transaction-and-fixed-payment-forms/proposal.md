# Guardado de movimientos y pagos fijos

- Un gasto directo se debe guardar en efectivo, por transferencia o con la tarjeta seleccionada, incluso si antes se eligió «A meses». Los campos que ya no corresponden al método o al tipo no pueden bloquearlo ni quedarse asociados al registro.
- La confirmación de guardado debe corresponder a una escritura real. Los errores de validación o almacenamiento se muestran sin descartar lo capturado.
- «Nuevo pago fijo» reutiliza el tratamiento visual de «Nueva transacción», conservando el día, el período y los requisitos de cada método. Las tarjetas archivadas no se ofrecen para un pago nuevo.
- Ambos montos se guardan en centavos precisos. La entrada acepta agrupaciones de millares válidas sin cambiar de escala y no guarda cantidades que no pueda interpretar de forma segura.

## Comprobación
En ambos formularios, guardar y recargar con efectivo, transferencia, débito y crédito. En Nueva transacción, elegir «A meses», capturar un plazo no válido y volver a Gasto antes de guardar. Al editar, comprobar que pasar a efectivo o transferencia retire la tarjeta y las cuotas anteriores; verificar que un error mantenga el formulario y un reintento correcto cree un solo registro.
