# Spec: Cuentas por pagar y proveedores (módulo `cuentas-por-pagar`)

Parte del mapa `docs/specs/mapa-administracion.md`.

## Objetivo
Que Dirección sepa en todo momento **qué debe, a quién y cuándo vence**, y que pagar una factura deje el gasto anotado solo, con su factura, sin escribir dos veces. Éxito: en el Hoy de Dirección aparece «Vence el jueves: Gas Falcón, $85», y al tocar «Pagar» queda el gasto en su categoría, sale de la cuenta elegida y la factura queda pagada.

## Supuestos (corrígeme si alguno está mal)
1. **Proveedores:** nombre, RIF (opcional por ahora), teléfono, correo, qué vende (la categoría de gasto que usa por defecto) y notas. Se pueden desactivar, pero no borrar, si tienen facturas.
2. **Factura por pagar:**
   - proveedor, número de factura, fecha de la factura, fecha de vencimiento;
   - moneda ($ o Bs.), monto, categoría y concepto;
   - foto de la factura (opcional al anotarla; la foto obligatoria se pide al pagar, como en todo gasto).
3. **Pagar:**
   - se elige de qué cuenta o caja sale y la fecha;
   - el panel crea el gasto con la misma categoría y concepto, y la factura queda «pagada» y ligada a ese gasto;
   - se aceptan **pagos parciales (abonos)**: la factura queda «abonada» hasta completar.
4. **Quién:**
   - Dirección y Administración ven todo, anotan facturas y pagan;
   - quien tenga caja (por ejemplo, Robert) puede **anotar** una factura que le entregaron, pero no pagarla con cuentas de la casa. Si la paga con su propia caja, es un gasto normal ligado a esa factura.
5. **Avisos en el Hoy de Dirección:** vencidas (en rojo), las que vencen en los próximos 7 días, y el total por pagar.
6. **Anular una factura** (si llegó mal) deja constancia en la bitácora; no se borra.
7. **El flujo de caja** (próximo módulo) va a restar estas facturas en su fecha de vencimiento.

## Base de datos (migración 0046_cuentas_por_pagar.sql)
- **`proveedores`:** id, nombre, rif, telefono, email, categoria (→ categorias_gasto), notas, activo, creado.
- **`cuentas_pagar`:** id, proveedor_id, numero, fecha, vence, moneda (USD/VES), monto, categoria, concepto, foto_path, estado (pendiente / abonada / pagada / anulada), creada_por, creada.
- **`movimientos`:** se suma la columna `cuenta_pagar_id` (→ cuentas_pagar). Lo pagado se calcula sumando los gastos ligados.
- **Funciones:**
  - `guardar_proveedor(p)`;
  - `anotar_cuenta(p)`;
  - `pagar_cuenta(id, caja, monto, fecha, tasa, foto)`: crea el gasto con las mismas validaciones que `registrar_movimiento`, no deja pagar de más y actualiza el estado;
  - `anular_cuenta(id, motivo)`.
- **Acceso (RLS):**
  - proveedores: lo leen Dirección, Administración y quienes tienen caja;
  - cuentas: Dirección y Administración ven todas; quien tiene caja ve solo las que anotó;
  - todo se escribe por funciones y pasa por la bitácora.
- **Pruebas** en `supabase/tests/cuentas_pagar.sql`:
  - quién ve y quién escribe;
  - no pagar de más;
  - abono parcial → abonada, completa → pagada;
  - el gasto queda en la categoría correcta y descuenta de la caja;
  - una anulada no se paga;
  - Robert anota pero no paga con cuentas de la casa.

## Pantallas
- **Gastos → «Por pagar»** (nueva sección, junto a Presupuesto):
  - total por pagar, vencidas en rojo y por vencer;
  - cada factura con proveedor, monto, vencimiento y estado; al tocarla, se abre con «Pagar» o «Abonar».
- **Anotar factura:** proveedor (elegir o crear al vuelo), número, fechas, monto, moneda, categoría, concepto y foto. La lectura con IA de la foto, que ya existe para gastos, llena lo que pueda.
- **Proveedores** (en Más): la lista y la ficha de cada uno, con su historial de facturas, el total pagado en el año y lo que se le debe.
- **Hoy de Dirección:** el bloque «Por pagar», con vencidas, por vencer y el total.
- **Excel del mes:** una hoja nueva, «Por pagar», con las facturas pendientes al cierre del mes.

## Límites
- **Siempre:** PR, pruebas en verde y vista previa antes de entregar.
- **Preguntar antes:** cualquier cambio en cómo se calcula un gasto existente.
- **Nunca:** pagar de más ni dos veces; borrar facturas.

## Criterios de aceptación
- [ ] Se anota una factura de Gas Falcón por $85 que vence el jueves → aparece en el Hoy de Dirección como «por vencer».
- [ ] Al abonar $40 queda «abonada · faltan $45»; al pagar $45 queda «pagada», con 2 gastos en Servicios ligados.
- [ ] No se puede pagar más de lo que falta.
- [ ] Robert anota una factura y no puede pagarla con una cuenta de la casa (comprobado con pruebas).
- [ ] La ficha del proveedor muestra su historial y lo que se le debe.

## Decisiones de Daniel (27/12/2026)
- Los proveedores se van creando a medida que aparecen (también al anotar una factura).
- Las facturas se pagan completas o por partes, según lo que cuadren con cada proveedor.
- Las facturas las manejan Dirección y Administración. Quien solo tiene caja no ve ni anota facturas por pagar (cambia el supuesto 4).
