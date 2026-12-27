# Spec: Compras cuando dos estadías se cruzan — APROBADA (27/12)

Mejora de `docs/specs/menu-estadia.md` (Parte 2, migraciones 0042 y 0043).

## El problema hoy
Cuando Dirección aprueba un menú, el panel calcula qué falta comprar para **esa estadía sola**. Toma lo que pide el menú y le resta **todo** lo que hay en el inventario, como si fuera solo para ese grupo.

Ejemplo: hay 2 kg de pescado. Ana sale el 10 y Luis llega el 10, y cada grupo necesita 2 kg. Al aprobar cada menú, el panel ve los mismos 2 kg y no pide nada para ninguno de los dos. Se compran 0 kg cuando faltaban 2.

Hay dos detalles más:
- Si una estadía se cancela, lo que faltaba comprar para ella se queda en la lista.
- La lista no dice para qué grupo es cada cosa.

## Lo que cambia
1. **El inventario se reparte por orden de llegada.** Cada vez que cambia un menú aprobado (Dirección lo aprueba o el huésped elige su plato), se recalculan las compras de **todas** las estadías activas con menú aprobado. Van en orden de llegada, y cada una toma lo que queda en el inventario después de las anteriores. En el ejemplo, los 2 kg son para Ana y Luis queda con «Pescado: 2 kg» por comprar.
2. **Lo que ya se sirvió ya salió del inventario,** así que no se cuenta dos veces. Igual que hoy, lo que ya se marcó como comprado no se toca.
3. **Estadía cancelada o que ya no está activa:** sus compras automáticas pendientes se quitan de la lista. Lo marcado como comprado se queda.
4. **La lista se agrupa por estadía,** con un título por grupo: «Para Ana · 8–11 ene», «Para Luis · 10–13 ene». Lo que se escribe a mano va en «Otras compras».

## Lo que no cambia
- Quién aprueba, quién marca «comprado» y cómo se escribe una compra a mano.
- Los ingredientes que no están unidos al inventario se siguen calculando por estadía, como hoy.

## Base de datos (migración 0049)
- `compras_todas()` recalcula todo en orden de llegada. `aprobar_menu` y `portal_elegir` la llaman en lugar de `compras_menu`.
- Pruebas (`supabase/tests/compras_cruzadas.sql`):
  - dos estadías seguidas y 2 kg de pescado: la primera no compra y la segunda compra 2 kg;
  - lo servido no se cuenta dos veces;
  - lo comprado no se toca;
  - una estadía cancelada pierde sus compras pendientes;
  - con inventario de sobra, ninguna compra;
  - las pruebas del menú de antes siguen pasando.

## Criterios de aceptación
- [ ] En el ejemplo del pescado, la lista pide 2 kg, y para Luis.
- [ ] Aprobar el menú de la segunda estadía antes que el de la primera da el mismo resultado.
- [ ] La lista de Compras muestra cada cosa bajo su estadía.

## Decisión
1. Decidido: las estadías **apartadas** (sin pagar) no entran en el reparto ni se les compra hasta que se confirmen.
