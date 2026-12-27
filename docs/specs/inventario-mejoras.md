# Spec: Mejoras del inventario — APROBADA (27/12) · Parte 1 hecha

Mejora de `docs/specs/inventario.md` (migración 0039). Nada de lo que hoy existe cambia de lugar: usar, recibir, contar uno por uno, pérdidas y daños siguen igual.

## Objetivo
Que el inventario diga la verdad y cueste poco llevarlo:
- saber cada mes si algo se pierde;
- que no se dañe comida por vencida;
- comprar en la unidad del proveedor;
- que el valor de las cosas sea el real;
- que reponer no dependa de acordarse.

Éxito: al final de cada mes, cada área cuenta en 10 minutos y Dirección ve «Diferencias de diciembre: −$38 (Cocina −$31, Limpieza −$7)». Además, nada se vence sin aviso y Robert tiene en Compras lo que hay que reponer.

## Se entrega en dos partes

### Parte 1 · Conteo, costo y unidades (migración 0050)

**1. Conteo del mes.**
- En Inventario, botón **Contar todo**: la lista completa del área, en orden de ubicación, con la cantidad que dice el panel al lado. Se escribe lo que hay de verdad; lo que no se toca queda igual.
- Al guardar, cada diferencia queda como un ajuste por conteo y se calcula su valor en dólares (diferencia × costo por unidad).
- Resultado: «Conteo de Cocina, 31 dic: 42 artículos, 5 con diferencia, −$31». Va al Hoy de Dirección y queda en **Inventario › Conteos** con el detalle.
- Los dos últimos días del mes y los tres primeros del siguiente, mientras el área no haya contado, su Hoy dice «Toca contar el inventario del mes» (un aviso en vez de una tarea: no necesita un proceso programado).

**2. Costo promedio.** Al recibir con costo, el costo por unidad pasa a ser el promedio ponderado: (lo que había × su costo + lo que entra × su costo) ÷ total. Así un precio que subió no revalúa de golpe todo lo que ya había. Lo usan la rentabilidad y el conteo.

**3. Unidad de compra.** Cada artículo puede tener cómo se compra: «Bulto de 20 kg», «Caja de 12». En **¿Qué compraste?** se elige comprar por kg o por bulto, y el panel convierte: 2 bultos = 40 kg, y el costo por kg sale solo.

**4. Ubicación** (opcional): Cava, Nevera, Despensa, Depósito… Ordena la lista y el conteo para recorrer el lugar en orden.

### Parte 2 · Vencimientos y reponer (migración 0051)

**5. Vencimientos (PEPS de verdad).**
- Un artículo se puede marcar **perecedero**. Al recibirlo se pide la fecha de vencimiento, y lo recibido queda como un lote con su cantidad y su fecha.
- Lo que se usa o se pierde sale primero del lote que vence antes.
- La ficha del artículo dice «3 kg · 1 kg vence el 2 ene».
- Hoy de Cocina (o del área): «Queso: 1 kg vence mañana» y «Yogur: vencido».
- Lo vencido se saca con **Pérdida → Se venció**, que queda en la rentabilidad.

**6. Reponer por mínimo.**
- Cuando un consumible baja de su mínimo, aparece solo en Compras, en un grupo «Para reponer · Limpieza», «Para reponer · Cocina»…
- Cantidad: lo que falta para llegar a su **ideal de compra** (campo nuevo; si no tiene, el doble del mínimo).
- Si se repone o se marca comprado, sale de la lista.
- No duplica lo que ya pide un menú: si la compra del menú ya cubre el mínimo, no se repite.

## Quién hace qué
Igual que hoy: cada área su inventario; Dirección, Administración y Operaciones, todo. Los valores en dólares del conteo los ven solo Dirección y Administración.

## Pruebas
- Base de datos:
  - un conteo con diferencias deja los ajustes y el valor correcto;
  - el costo promedio con dos entradas a precios distintos;
  - 2 bultos de 20 kg suman 40 kg;
  - los lotes salen por orden de vencimiento;
  - el aviso de vencido;
  - el mínimo crea la compra «para reponer» una sola vez y se quita al reponer;
  - quién puede qué.
- Panel: vista previa en celular y en PC de cada pantalla.

## Límites
- **Siempre:** PR, pruebas y vista previa.
- **Nunca:** borrar movimientos de inventario, ni cambiar lo que ya hacen las pantallas de hoy.
- **No incluye:** códigos de barras, varios depósitos ni órdenes de compra a proveedores.

## Criterios de aceptación
- [ ] El conteo del mes de un área se hace en una sola pantalla y deja el informe con su valor.
- [ ] Recibir 5 kg a $10 con 5 kg a $8 en inventario deja el costo en $9.
- [ ] 2 bultos de 20 kg entran como 40 kg, con el costo por kg calculado.
- [ ] Un perecedero gasta primero el lote que vence antes, y avisa 2 días antes de vencer.
- [ ] El cloro bajo el mínimo aparece una vez en «Para reponer · Limpieza» y sale al reponerlo.

## Decisiones (27/12)
1. Las diferencias del conteo se ajustan de una vez; Dirección y Administración ven el informe con su valor (en el Hoy durante una semana y en Inventario › Conteos).
2. Vencimientos en todas las áreas, solo en los artículos marcados como perecederos.
3. El aviso de vencimiento llega 2 días antes.

## Ajuste (27/12): cada área en su lugar y más cómodo
- El inventario de **Cocina** pasa a **Cocina › Despensa** (junto a Fichas, Menú, Recetario y Compras). **Inventario** queda para Housekeeping, Áreas verdes y piscina, Servicio y Operaciones. Cocina deja de tener la pestaña Inventario abajo. Los avisos llevan a donde está cada área.
- **Buscar** un artículo arriba de la lista.
- Botones rápidos **− / +** en lo que se gasta: restan o suman 1 sin abrir el artículo.
- Textos y ejemplos de cada área (piscina: cloro, herramientas; Housekeeping: jabón, toallas; Servicio: servilletas, copas…).
- **Descargar en Excel:** una hoja de resumen con el valor de cada área y una hoja por área (artículo, ubicación, tipo, cantidad, mínimo, costo, valor y estado). Cada quien baja solo las áreas que lleva.
