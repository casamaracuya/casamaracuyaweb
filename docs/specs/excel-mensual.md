# Excel del balance mensual

**Pedido de Dirección:** descargar la data de gastos y el balance de cada mes, como hacía en la aplicación anterior.

**Dónde:** en Reporte del mes (desde el Hoy de Dirección o desde Reportes), botón «Descargar en Excel», al lado del PDF. Sale el mes que esté elegido con las flechas.

**Hojas:**
- **Resumen:** ingresos, gastos, ganancia, aportes, nómina, por cobrar, préstamos, ocupación, gastos por categoría y los últimos 6 meses. Son los mismos números del PDF (`buildReport`).
- **Movimientos:** cada gasto, asignación, aporte, cambio, devolución y préstamo del mes. Trae fecha, tipo, categoría, concepto, cuenta de salida y de entrada, monto en su moneda, tasa, equivalente en $, quién lo anotó, si tiene factura y la verificación. Al final, el total de gastos.
- **Ingresos:** cada pago de reserva del mes, con huésped, código, método, monto en $ y en Bs., tasa y quién lo registró. Al final, el total.
- **Saldos hoy:** cada cuenta de la casa y cada caja del equipo, con su saldo actual.

**Técnico:** el .xlsx se arma en el navegador sin librerías nuevas (`src/admin/excel.js`: ZIP sin compresión con los XML de Excel). Se carga solo al tocar el botón. Se comprobó que abre en Excel/LibreOffice y que el total de la hoja de movimientos cuadra con el resumen.
