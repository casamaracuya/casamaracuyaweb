# Spec: Reservar con abono, saldo pendiente y cobro en bolívares

Estado: borrador para aprobar · 22 dic 2026

## Objetivo

Hoy el panel solo confirma una reserva cuando lo pagado llega al 100 %. En la práctica el huésped reserva con el 70 % y paga el resto después, y a veces en varias transferencias. Dirección necesita registrar la reserva con lo que ya pagó, ver de un vistazo quién debe y cuánto, y que al huésped le llegue su comprobante y el recordatorio del saldo.

Para quién: Dirección y Recepción (cargan reservas y cobran); Administración (cuadra pagos).

## Qué se construye (Entrega 1)

1. **Reservar con abono.** La reserva se confirma con el primer pago, sea del monto que sea. El saldo queda pendiente sin límite hasta completar el 100 %. Se pueden ir agregando pagos cuando lleguen.
   - Se recomienda el 70 %: el panel lo muestra y avisa (sin bloquear) si el abono es menor.
   - Si faltan menos de 7 días para la llegada, el panel avisa que lo normal es cobrar el 100 % (no bloquea).
   - Si llega la fecha límite del saldo sin pagar, la reserva no se cancela sola: se pone en rojo y avisa a Dirección.
2. **Varios pagos a la vez** en Nueva reserva y en Registrar pago: cada pago con su método, monto, referencia y foto del comprobante. Sin límite.
3. **Casilla «% pagado»** al lado de Total, Pagado y Falta: por ejemplo «70 %», y debajo «Falta $760 · vence el 3 ene».
4. **Saldo y fecha límite.** El saldo vence **7 días antes de la llegada**.
   - 10 días antes, Recepción recibe la tarea «Cobrar saldo de $X» con el WhatsApp listo para el huésped.
   - Si a 7 días sigue pendiente, el aviso pasa a Dirección.
   - En Ingresos, una lista **Saldos pendientes**: quién, cuánto, para cuándo, ordenada por fecha.
5. **Calendario con el estado del pago.** Cada reserva se pinta según lo pagado:
   - **Pagada 100 %**: color de confirmada, con la marca «100 %».
   - **Con saldo**: otro color, con el porcentaje pagado (por ejemplo «70 %»).
   - **Saldo vencido**: borde rojo.
   - Leyenda debajo del calendario.
6. **Comprobante con cada pago.** Cada abono genera su comprobante con lo pagado y lo que falta; al completar el 100 % sale el comprobante final. Se envía por correo si hay correo, y siempre queda el botón **«Enviar por WhatsApp»** con el mensaje listo (texto + enlace a Mi reserva).
7. **Teléfono con código de país.** Selector con bandera y código (+58 por defecto, +57, +1, +34…). Se escribe el número normal y el panel lo guarda completo. Detecta si pegan el número ya con «+».
8. **El correo deja de ser obligatorio** en Nueva reserva. Sin correo, el comprobante se manda por WhatsApp.
9. **Bolívares a la tasa del euro.**
   - Vuelven los métodos **Pago móvil** y **Efectivo Bs**.
   - Dirección anota la **tasa del día (Bs. por euro, BCV)** en Tarifas; el panel la propone en cada pago en Bs y en la cotización.
   - Precio en Bs = monto en dólares × tasa del euro. El pago se guarda con el monto en Bs, la tasa usada y su equivalente en dólares.
   - La cotización muestra también el total y el 70 % en Bs con la tasa y la fecha.
10. **70 % en la cotización**, total y por persona: «Para reservar: $1.932 (70 %) · $322 por persona».
11. **Tarifas de temporada alta propias**: Esencial $740 + $90 por persona extra; Plena $980 + $130. Hoy la temporada alta usa el precio de fin de semana; pasa a tener su propia fila en Tarifas.
12. **El aviso nuevo** en cotización, normas de la web y Mi reserva:
    «Reserva con el 70 % y paga el resto hasta una semana antes de tu llegada. ¿Prefieres olvidarte del recordatorio? Paga el 100 % de una vez.»

## Después (no entra en esta entrega)

- Enviar los WhatsApp solos, sin tocar nada (requiere WhatsApp Business API: costo por mensaje y aprobación de Meta).
- Gastos por categoría y subcategoría, reportes e inventarios de casa y cocina.
- Traer los gastos que se registran en la otra aplicación.
- Tasa del euro automática (por ahora se anota a mano una vez al día).

## Técnico

- Migración nueva (0035): `registrar_pago` y el alta de reserva pagada aceptan uno o varios pagos y confirman con el primero; columna de fecha límite del saldo (llegada − 7); tarea de cobro de saldo; tasa del día en `tarifas` (clave `tasa-eur`); claves de tarifas `*-alta`.
- Panel: `cobros.jsx` (pagos múltiples, % pagado, avisos), `views.jsx` (calendario, saldos pendientes), `util.js` (temporada alta con precio propio), `docs.jsx` (70 %, Bs, aviso), selector de teléfono compartido en `src/lib/`.
- Web: aviso nuevo en normas y Mi reserva.

## Pruebas

- Suite SQL nueva (PRUEBAS 0035): confirmar con abono; varios pagos; saldo y fecha límite; tarea de cobro; pago en Bs con tasa; quién puede. Debe fallar antes de la migración y pasar después; las suites existentes siguen en 0 fallas.
- Vista previa en celular y computadora antes de subir.

## Límites

- Siempre: rama nueva, PR, pruebas, vista previa.
- Preguntar antes: cambiar la regla de cancelación por saldo vencido.
- Nunca: precios en la web; editar migraciones ya aplicadas.

## Criterios de éxito

- Una reserva de $2.760 con un pago de $2.000 se confirma, muestra «72 %», «Falta $760 · vence el …» y se ve en el calendario con el color de saldo pendiente.
- Se agregan 4 pagos con 4 referencias y 4 fotos en una sola reserva.
- Al completar el 100 % el calendario muestra «100 %» y sale el comprobante final.
- Un pago de Bs. 52.000 a tasa 520 queda como $100.
- Nueva reserva sin correo se guarda.

## Preguntas abiertas

1. ¿Hay un abono mínimo para confirmar, o cualquier monto (recomendado: cualquiera, con aviso si es menos del 70 %)?
2. La tasa del euro: ¿la anota Dirección o Administración?
