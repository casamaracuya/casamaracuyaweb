# Spec: Cambiar fechas, reactivar, devolución y canceladas en Ingresos

Estado: aprobado · 10 dic 2026

## Objetivo

Hoy, si un huésped que ya pagó no puede venir, lo único que permite el panel es **cancelar**, y su dinero queda contando como ingreso sin que se vea de dónde viene. No hay forma de moverle las fechas ni de anotar que se le devolvió la plata.

Para quién: Dirección y Recepción, que atienden los cambios por WhatsApp.

Se construye:

1. **Cambiar fechas** de una reserva confirmada: mismo huésped, mismo dinero pagado, fechas nuevas.
2. **Reactivar** una reserva cancelada con fechas nuevas: el pago vuelve a ser de una reserva activa.
3. **Devolver dinero** (todo o una parte) a una reserva cancelada: lo devuelto deja de contar en Ingresos.
4. **Ingresos** muestra aparte el dinero de reservas canceladas («no reembolsable»), y resta lo devuelto.

## Reglas

- Las fechas nuevas se eligen con el calendario de noches ocupadas, sin contar la propia reserva. La base de datos rechaza un choque (restricción `sin_doble_reserva` y bloqueos).
- Política de cambios (pendiente de la reunión con Dirección): **avisa, no bloquea**.
  - «Faltan menos de 15 días para la llegada» (lo que dicen hoy las normas de la web; la cotización dice 2 semanas).
  - «Este sería el 3.er cambio» (máximo 2).
  - Quien hace el cambio ve el aviso y puede seguir; queda anotado que se pasó la regla.
- Precio: se calcula el total de las fechas nuevas con las tarifas actuales y se muestra al lado del total anterior. Quien cambia elige **mantener el total anterior** o **usar el nuevo**. El panel muestra cuánto falta o cuánto sobra.
- Al cambiar fechas, las tareas pendientes de esa reserva (cocina, limpieza, bienvenida…) se mueven el mismo número de días. Las hechas no se tocan.
- Cada cambio guarda: fechas anteriores, fechas nuevas, quién, cuándo, motivo (obligatorio) y si rompió la regla. Se ve en la ficha de la reserva («Cambios de fecha: 1 de 2»).
- Reactivar = cambiar fechas de una cancelada; vuelve a «Confirmada» y crea de nuevo las tareas de llegada.
- Devolución: solo Dirección, solo reservas canceladas, monto mayor a 0 y no mayor a lo pagado menos lo ya devuelto. Método y nota. Se guarda como movimiento propio (no se borra el pago original).
- Borrar prueba (ya hecho en 0033) sigue siendo solo para pruebas.

## Quién puede

| Acción | Dirección | Recepción | Administración | Otros |
|---|---|---|---|---|
| Cambiar fechas / reactivar | sí | sí | no | no |
| Devolver dinero | sí | no | no | no |
| Ver canceladas y devoluciones en Ingresos | como hoy ven Ingresos | | | |

## Técnico

- Migración **0034_cambiar_fechas.sql**:
  - tabla `cambios_fecha` (reserva, llegada/salida antes y después, total antes/después, motivo, fuera_de_regla, quién, cuándo). Solo lectura para el equipo con permiso; se escribe con la función.
  - función `cambiar_fechas(p_reserva, p_llegada, p_salida, p_total, p_motivo)` → devuelve `{ cambios, fuera_de_regla }`. Valida rol, estado (`confirmada` o `cancelada`), fechas (salida > llegada, llegada ≥ hoy), bloqueos; actualiza la reserva, mueve tareas pendientes, reactiva si estaba cancelada (crea tareas de llegada como `cambiar_estado`).
  - tabla `devoluciones` (reserva, monto, método, nota, quién, cuándo) y función `registrar_devolucion(...)`.
  - triggers de bitácora en las dos tablas nuevas.
- Panel (`src/admin`): botón y hoja «Cambiar fechas» en la ficha de la reserva, usando `RangoFechas`; sección «Devolver dinero» en canceladas; Ingresos con dos líneas nuevas.
- `src/lib/api.js`: cargar `cambios_fecha` y `devoluciones`; `cambiarFechas`, `registrarDevolucion`.

## Pruebas

- `supabase/tests/cambiar_fechas.sql` (PRUEBAS 0034), con el mismo formato que las demás: permisos por rol, choque de fechas, bloqueo, regla de 15 días y de 2 cambios (avisa sin bloquear), tareas movidas, reactivar, devolución mayor a lo pagado rechazada, devolución solo de Dirección.
- Se corre local antes y después de la migración (debe fallar antes y pasar después) y en producción con el runner (`cambiar_fechas:0034`).
- Vista previa con Playwright en celular y computadora antes de subir.

## Límites

- Siempre: rama nueva y PR; pruebas en la migración; vista previa antes de subir; nada de precios en la web.
- Preguntar antes: cambiar las normas publicadas (queda para después de la reunión).
- Nunca: editar migraciones ya aplicadas; borrar pagos al devolver; escribir nombres del equipo en textos.

## Criterios de éxito

- Una reserva confirmada del 18 al 21 se mueve al 8–11 de enero en menos de 1 minuto; el calendario muestra libre el 18–21 y ocupado el 8–11; lo pagado sigue igual.
- Una cancelada con $300 pagados se reactiva con fechas nuevas y vuelve a verse en el calendario.
- Una cancelada con $300 y $300 devueltos ya no suma en «cobrado» de ese mes; con $0 devueltos aparece en la línea «de canceladas (no reembolsable)».
- PRUEBAS 0034: 0 fallas, y las pruebas existentes siguen en 0 fallas.

## Decisiones (10 dic 2026)

1. Cambian fechas y reactivan: **Dirección y Recepción**.
2. Precio por defecto: **el ya pactado**; el de tarifas actuales se muestra al lado y se puede elegir.
3. Reactivar una cancelada: aviso si pasaron **más de 6 meses** desde el último pago (no bloquea).
4. Después del cambio, el panel prepara un **mensaje de WhatsApp** con las fechas nuevas (es/en).
