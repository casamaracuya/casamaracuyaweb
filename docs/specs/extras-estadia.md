# Spec: La cuenta de extras de cada estadía — POR APROBAR

## Objetivo
Las normas (puntos 09 y 12) dicen que la lavandería extra, las comidas y bebidas fuera del plan y los daños se cargan a la cuenta del huésped y se cobran al final. Hoy el panel no tiene dónde anotarlos, así que se olvidan o se calculan de memoria.

Éxito: durante la estadía el equipo anota cada extra en un toque. El huésped lo ve en Mi reserva. Al salir, Recepción cobra «Extras: $43» con su comprobante, y el dinero aparece en Ingresos y en la rentabilidad.

## Cómo funciona
1. **Lista de precios (la pone Dirección).** En **Tarifas › Extras** hay una lista con precios en dólares, por ejemplo:
   - Refresco: $2
   - Cerveza (si la casa la tuviera): $3
   - Snack: $5
   - Plato adicional: $15
   - Lavandería extra de batas: $15
   - Copa rota: $12

   Cada extra tiene su tipo: comida, bebida, lavandería, daño u otro.
2. **Anotar un extra.**
   - En la reserva (en casa), un bloque **Extras** con **+ Anotar extra**: se elige de la lista, se pone la cantidad y, si hace falta, una nota.
   - Si no está en la lista, se puede escribir uno nuevo con su precio. Eso solo lo pueden hacer Dirección y Administración.
   - Lo pueden anotar Recepción, Cocina, Servicio, Operaciones, Dirección y Administración.
   - Cocina, Servicio y Operaciones solo eligen de la lista: no escriben precios ni ven el total de la cuenta.
3. **Quitar un extra mal anotado.** Quien lo anotó lo puede quitar el mismo día. Después, solo Dirección o Administración, y con motivo. Nunca se borra: queda **anulado** en la bitácora.
4. **El huésped lo ve** en Mi reserva: «Tu cuenta de extras: 2 refrescos $4 · Lavandería de batas $15 · Total $19».
5. **Cobrar.**
   - En la reserva, **Cobrar extras** (Recepción, Dirección o Administración): método, monto, referencia y comprobante, igual que un pago.
   - Queda como un pago de tipo **Extras**. No cambia el total de la reserva ni su saldo, que siguen siendo los del alojamiento.
   - El bloque muestra «Pagado $19 · Falta $0».
6. **Avisos.**
   - En el **día de salida**, Recepción ve «Cobrar extras de Ana: $19» si falta algo.
   - Al marcar la salida con extras sin cobrar, el panel avisa, pero deja salir (por si se paga después por transferencia).
7. **En los números.** El cobro de extras suma en **Ingresos** y en la **rentabilidad** de esa estadía (como cobrado), y los daños aparecen aparte en el detalle.

## Base de datos (migración 0051)
- `extras_precios` (nombre, tipo, precio_usd, activo): Dirección y Administración la editan y todo el equipo la lee.
- `extras` (reserva_id, precio_id o nombre libre, tipo, cantidad, precio_usd, nota, creado_por, anulado, motivo).
- Funciones:
  - `anotar_extra(p)`: elige de la lista, o pone precio libre si es jefe;
  - `anular_extra(id, motivo)`;
  - `cobrar_extras(reserva, p)`: inserta en `pagos` con tipo «Extras» y no toca `reservas.pagado`.
- `portal_datos` agrega la cuenta de extras para el huésped.
- Pruebas:
  - quién anota y quién pone precios;
  - Cocina no ve totales;
  - anular el mismo día o con motivo;
  - el cobro no cambia el saldo de la reserva;
  - no se cobra más de lo que se debe;
  - el huésped ve su cuenta y no la de otro.

## Límites
- **Siempre:** PR, pruebas y vista previa.
- **Nunca:** cambiar el total ni el saldo del alojamiento, ni borrar extras.

## Preguntas abiertas
1. ¿Quiénes anotan extras? (Propuesta: Recepción, Cocina, Servicio, Operaciones, Dirección y Administración.)
2. ¿El huésped ve los extras en Mi reserva durante la estadía, o solo al final?
3. ¿Se cobran en dólares y bolívares, igual que los pagos?
