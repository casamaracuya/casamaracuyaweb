# Spec: Flujo de caja (módulo `flujo-caja`) — APROBADA (27/12)

Parte del mapa `docs/specs/mapa-administracion.md`.

## Objetivo
Responder **«¿cuánto dinero voy a tener?»** para los próximos 30, 60 y 90 días, y avisar con tiempo si viene una semana o un mes apretado. Éxito: Dirección abre el flujo y ve algo como «Hoy: $16.300 · en 30 días: $14.900 · en 90 días: $18.200», más una alerta si en algún momento el saldo baja de su colchón mínimo.

## Supuestos (corrígeme si alguno está mal)
1. **Se arma con lo que el panel ya sabe; no hay que anotar nada nuevo.**
   - **Saldo de hoy:** lo que hay en las cuentas de la casa y en las cajas del equipo. Lo que está en Bs. se pasa a $ con la tasa del día.
   - **Entra:** los saldos que faltan cobrar de las reservas confirmadas, en la fecha en que vencen (7 días antes de la llegada; si ya pasó, hoy).
   - **Sale:**
     - la **nómina**, en cada fecha de pago según la frecuencia de cada persona;
     - los **gastos fijos**, en su día del mes, por el monto aproximado;
     - las **facturas por pagar**, en su vencimiento;
     - los **gastos del día a día**: el presupuesto mensual de las categorías que no son sueldos ni gastos fijos, repartido en el mes. Si una categoría no tiene presupuesto, se usa el promedio de lo gastado en los últimos 3 meses.
2. **No se cuentan las reservas que todavía no pagan nada** (solicitudes). Si Dirección quiere verlas, hay un interruptor: «Incluir solicitudes como posibles».
3. **Colchón mínimo:** Dirección pone un monto (por ejemplo, $2.000). Si la proyección baja de ahí, se avisa con la fecha. Sin colchón, avisa solo si baja de cero.
4. **Todo en dólares.** Es una proyección, no contabilidad: se muestra como estimado.
5. **Lo ven solo Dirección y Administración.**

## Pantallas
- **Reportes → «Flujo de caja»** (o desde un botón en el Hoy de Dirección):
  - arriba, tres cifras: hoy, en 30 días y en 90 días, con la diferencia;
  - un gráfico de línea del saldo día por día, con la línea del colchón;
  - una tabla por semana: entra, sale y saldo al cierre. Al tocar una semana se ve el detalle: «Saldo de Ana, $760 · Nómina de Robert, $300 · Factura de Gas Falcón, $85…».
  - un control para ver 30, 60 o 90 días, el interruptor de solicitudes y el colchón.
- **Hoy de Dirección:** si la proyección baja del colchón en los próximos 30 días, sale un aviso: «El 15 de enero el saldo quedaría en $1.400, debajo de tu colchón de $2.000».
- **Excel del mes:** una hoja nueva, «Flujo 90 días», por semana.

## Base de datos
- Solo una cosa nueva: dónde guardar el **colchón mínimo**. Va en la tabla de ajustes que ya existe, o en una pequeña `ajustes_finanzas` (migración 0047) con una sola fila; solo Dirección y Administración la leen y la cambian.
- El cálculo es en el panel, con los datos que ya se cargan (reservas, nómina, fijos, facturas, presupuesto y saldos).
- **Pruebas:**
  - la del colchón, en la base de datos (quién lo lee y quién lo cambia);
  - el cálculo, con casos fijos: cada entrada y cada salida cae en su fecha, y el saldo de cada semana cuadra con la suma de sus movimientos.

## Límites
- **Siempre:** PR, pruebas y vista previa.
- **Nunca:** presentar la proyección como un saldo real; mostrarla a roles sin acceso al dinero.

## Criterios de aceptación
- [ ] Con un saldo de $5.000, un cobro de $760 el día 10, una nómina de $300 el 15 y una factura de $85 el 20, la tabla muestra cada uno en su semana y el saldo al cierre cuadra.
- [ ] Los gastos del día a día salen del presupuesto, o del promedio cuando no hay presupuesto, sin contar dos veces sueldos ni gastos fijos.
- [ ] Si baja del colchón, sale el aviso con la fecha, en el flujo y en el Hoy.
- [ ] El interruptor de solicitudes suma o quita las reservas sin pago.
- [ ] Recepción, Cocina y los demás roles no lo ven.

## Decisiones (27/12)
1. **Colchón mínimo:** opcional. Mientras Dirección no ponga uno, el aviso es solo si el saldo bajaría de cero. El panel propone uno: un mes de nómina y gastos fijos, redondeado a $100.
2. **Gastos del día a día:** con el presupuesto que puso Dirección. A cada categoría se le resta lo ya gastado en el mes y lo que ya se cuenta aparte (nómina, gastos fijos y facturas de esa categoría), para no contar dos veces. Las categorías sin presupuesto no se estiman y el flujo lo dice.
3. Pantalla propia «Flujo de caja» (en Más y con un botón en Reportes), migración 0047 `ajustes_finanzas`.
4. Pruebas: `supabase/tests/flujo_caja.sql` (colchón) y `node scripts/probar-flujo.mjs` (el cálculo).
