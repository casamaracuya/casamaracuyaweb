# Spec: Inventario por área

## Objetivo

Que cada área de la casa lleve sus propias cosas, que el panel avise cuando algo se está
acabando, que se sepa qué se perdió o se dañó y cuánto cuesta cada cosa al mes. Las compras
que se anotan en Gastos suman solas al inventario.

## Inventarios (cada uno por separado)

| Inventario | Lo lleva | Ejemplos |
|---|---|---|
| Cocina | Cocina (Victoria) | Harina, aceite, café, refrescos, licores · ollas, vajilla, cubiertos |
| Housekeeping | Housekeeping (Zai) | Sábanas, toallas, jabones, papel, champú · cloro, detergente, desinfectante |
| Áreas verdes y piscina | Áreas verdes (Gabriel) | Cloro de piscina, pH, alguicida, abono · herramientas, mangueras |
| Servicio | Servicio (Odely) | Vasos Yeti, servilletas, velas, decoración de mesa |
| Operaciones | Operaciones (Robert) | Kayaks, sillas, toldos, extensiones, bombillos, gasolina de planta |

La limpieza y la piscina **no** van con la cocina. Dirección, Administración y Operaciones ven
todos los inventarios; cada área ve y actualiza el suyo.

## Dos tipos de cosas

- **Se gasta** (consumible): tiene unidad (kg, litro, unidad, paquete), cantidad actual y un
  **mínimo**. Cuando baja del mínimo, aparece en la lista de compras de esa área y en su «Hoy».
- **Se cuenta** (equipo): tiene cuántas debería haber y cuántas hay. Si falta o se daña algo,
  se reporta con nota y foto, y se puede ligar a la estadía en que pasó.

## Historias

1. Como Cocina, abro «Inventario», veo mi despensa y lo que está por acabarse arriba.
2. Como Cocina, toco «Usé» en la harina, pongo 2 kg y baja la cantidad. Si hay huéspedes en la
   casa, ese uso queda ligado a su estadía (para saber cuánto cuesta cada estadía).
3. Como Housekeeping, después de una salida reporto «faltan 2 toallas blancas» o «sábana
   manchada»: baja la cantidad, queda la nota y la estadía, y Dirección lo ve en «Para revisar».
4. Como Robert, al anotar el gasto «Mercado Gama $210» en Gastos, abro «¿Qué compraste?» y
   marco harina 5 kg y aceite 3 L. Entran al inventario de Cocina con su costo.
5. Como cualquier área, hago un **conteo** (lo que hay de verdad) y el panel ajusta la cantidad
   y anota la diferencia.
6. Como Dirección, veo cuánto se gastó por inventario en el mes y qué cosas se perdieron o dañaron.

## Qué se construye

### Base de datos (migración 0039)

- `inventario_items`: `id, area (cocina | limpieza | mantenimiento | servicio | operaciones),
  nombre, tipo (consumible | equipo), unidad, cantidad numeric, minimo numeric null,
  costo_unidad numeric null (el último que se pagó, en dólares), activo, creado`.
- `inventario_movs`: `id, item_id → inventario_items, tipo (entrada | uso | perdida | dano |
  conteo), cantidad (con signo: entra +, sale −), cantidad_antes, nota, foto_path null,
  reserva_id → reservas null, movimiento_id → movimientos null (la compra en Gastos),
  costo_unidad null, creado_por, creado`.
- La cantidad de un item solo cambia por `registrar_inventario(p jsonb)`; nunca negativa.
- Permisos: cada área escribe en su inventario; Dirección, Administración y Operaciones en todos.
  Ver: igual que escribir, más Dirección/Admin/Operaciones ven todo.
- `registrar_movimiento` (0038) acepta `items: [{item_id, cantidad, costo_unidad}]` en un gasto
  y crea las entradas al inventario en la misma transacción.
- Bitácora en las dos tablas. Pruebas: `supabase/tests/inventario.sql`.

### Panel

- Apartado **Inventario** (barra de Cocina y Housekeeping; «Más» para los demás):
  - Selector de inventario (solo los que puede ver esa persona).
  - Arriba: «Por acabarse» y «Faltan o dañados (este mes)».
  - Lista: nombre, cantidad con su unidad, una barra fina frente al mínimo. Botones Usé / Llegó / Contar.
  - Para equipos: hay X de Y, y «Reportar faltante o daño».
- Formulario **Nuevo artículo** (área, tipo, unidad, cantidad inicial, mínimo).
- En **Anotar gasto**: sección opcional «¿Qué compraste?» para sumar artículos al inventario.
- La **lista de compras** de Cocina se arma sola con lo que está bajo el mínimo (más lo que se
  anote a mano, como hoy).
- «Hoy» de cada área: «3 cosas por acabarse». «Hoy» de Dirección: daños y faltantes en «Para revisar».
- Reportes: costo por inventario en el mes (entradas × costo) y pérdidas/daños.

## Comandos

```
Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build
Pruebas DB: psql -d t39 -f supabase/tests/inventario.sql → «PRUEBAS 0039: X pruebas, 0 fallas»
Runner: inventario:0039
```

## Límites

- **Siempre:** cantidades que no bajan de 0; cada cambio con quién y cuándo; vista previa antes de subir.
- **Preguntar antes:** la lista inicial de artículos de cada área (la carga cada área o la paso yo de una lista).
- **Nunca:** mezclar inventarios de áreas distintas; borrar historial.

## No en esta parte

- Códigos de barras o escáner.
- Recetas que descuentan ingredientes solas por menú.
- Proveedores y órdenes de compra.

## Criterios de éxito

- Cada área ve solo su inventario y puede usar, recibir, contar y reportar daños desde el teléfono.
- Al bajar del mínimo, el artículo sale en su lista de compras y en su «Hoy».
- Una compra en Gastos con artículos sube el inventario y deja el costo por unidad.
- Pruebas de la base de datos en 0 fallas, local y producción.

## Preguntas abiertas

1. ¿Servicio (vasos Yeti, mesa) lleva inventario propio, o lo junto con Cocina?
2. ¿La lista inicial de cada área la cargan ellos, o me pasan una lista (foto o Excel) y la subo yo?
