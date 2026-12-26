# Spec: Reporte del mes en PDF

Un PDF de una o dos hojas para Dirección (y Administración) con lo que pasó en el mes, para leer o
mandar por WhatsApp. Se abre desde el «Hoy» de Dirección (debajo de la ganancia) y desde Reportes.

- Hoja 1: ganancia del mes (con el mes anterior), ingresos, gastos y ocupación; los últimos seis meses;
  gastos por categoría con su porcentaje.
- Hoja 2 (si hace falta): estadías del mes con lo que falta por cobrar; por cobrar, nómina pagada,
  préstamos y aportes de Dirección; faltantes y daños del inventario.
- Montos en dólares (los gastos en bolívares cuentan con su equivalente del día). Flechas para ver meses anteriores.
- Mismo estilo y motor de las cotizaciones (docs.jsx: usePaged, Sheets, printDoc). Uso interno: lleva ganancias y nómina.
- Sin cambios en la base de datos: usa lo que el panel ya carga.
