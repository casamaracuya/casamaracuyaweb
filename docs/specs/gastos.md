# Spec: Gastos, cajas del equipo y el «Hoy» de Dirección

## Objetivo

Que Dirección abra el panel y en diez segundos sepa cómo va la casa: cuánto entró,
cuánto salió, cuánto se ganó, quién tiene dinero de la casa en la mano y qué falta
por cobrar. Para eso el panel tiene que llevar los gastos con la misma disciplina
que ya lleva los pagos: cada movimiento con su comprobante.

Se toma como modelo la app de gastos que armó Edwar (cuentas y bolsillos, asignaciones
por empleado, gasto rápido, cambio de divisas, gráficos), pero solo el lado de la casa.
El bolsillo personal de Dirección no entra al panel.

### Quién lo usa

| Rol | Qué hace |
|---|---|
| Dirección | Ve todo. Asigna dinero, registra inyecciones, gastos y cambios. |
| Administración | Igual que Dirección (lleva la contabilidad y la caja chica). |
| Resto del equipo con caja (Operaciones, Cocina…) | Ve solo su caja. Registra sus gastos con la foto de la factura y devuelve lo que sobra. |

### Historias

1. Como Dirección, abro «Hoy» y veo la ganancia del mes, el dinero en manos del equipo,
   las próximas llegadas con lo que falta por cobrar y en qué se fue el dinero, sin
   solicitudes ni seguimientos.
2. Como Dirección o Administración, le asigno $200 a Robert en su caja de dólares;
   queda registrado con el comprobante de la transferencia.
3. Como Robert, compro gasolina: abro «Anotar gasto», pongo el monto, elijo la categoría
   y la caja, tomo la foto de la factura y guardo. Sin foto no se puede guardar.
4. La IA lee la factura y compara con lo escrito; si no cuadra (monto, moneda o fecha),
   deja un aviso, pero el gasto se guarda igual y cuenta de una vez.
5. Como Dirección, cuando la casa necesita dinero, registro una inyección de mi bolsillo
   con su comprobante. No cuenta como ganancia: se ve aparte como «Aportes de Dirección».
6. Cambio $100 a bolívares: la caja de dólares baja $100, la de bolívares sube lo que
   dio el cambio, y queda guardada la tasa usada.
7. Robert devuelve lo que le sobró: su caja baja y la caja de la casa sube.

### Reglas de dinero

- **Ingresos** = pagos de reservas (ya existen) menos devoluciones. Entran solos a la cuenta de la casa con el mismo método.
- **Gastos** = solo los movimientos tipo *gasto*. Asignar, devolver y cambiar mueven dinero
  entre cajas; no son gasto.
- **Ganancia del mes** = ingresos del mes − gastos del mes.
- **Aportes de Dirección** (inyecciones) se muestran aparte; no suman a la ganancia.
- Un gasto en bolívares se pasa a dólares con la tasa BCV del día del gasto (tabla `tasas`).
  El monto original y la tasa quedan guardados; los reportes nunca recalculan con la tasa de hoy.
- El saldo de una caja = suma de sus entradas − suma de sus salidas. Puede quedar negativa
  (si alguien adelanta de su bolsillo), pero se marca en rojo.
- Todo movimiento lleva comprobante: foto o PDF. Las asignaciones e inyecciones también.

## Qué se construye (primera parte)

### 1. Base de datos (migración 0038)

- `cajas`: `id, nombre, moneda (USD | VES), tipo (casa | empleado), dueno uuid null → perfiles, metodo text null, activa, creada`.
  `metodo` conecta las cuentas de la casa con los pagos de reservas: un pago por Zelle suma a la caja con `metodo = 'Zelle'`.
  Cajas de la casa al empezar: «Zelle», «Binance», «Banco en bolívares», «Efectivo».
  Cada empleado con caja tiene una por moneda que use.
- `movimientos`: `id, tipo (gasto | asignacion | devolucion | inyeccion | cambio | ajuste),
  fecha, caja_origen null, caja_destino null, monto (en la moneda de la caja),
  monto_destino null (solo cambio), tasa null, monto_usd, categoria, subcategoria null,
  concepto, comprobante_path not null, verificacion text, creado_por, creado`.
- `categorias_gasto`: `clave, nombre, emoji, orden, padre null` (permite subcategorías).
  Arranque: Comida y mercado, Limpieza, Mantenimiento, Transporte y gasolina,
  Servicios (luz, agua, internet, gas), Sueldos, Compras para la casa, Comisiones bancarias, Otros.
- Bucket de Storage `facturas` (privado).
- RLS: Dirección y Administración leen y escriben todo. El resto lee sus cajas y los
  movimientos que tocan sus cajas, y solo puede insertar *gasto* y *devolucion* desde su caja.
  Nadie edita ni borra un movimiento: se corrige con un *ajuste* (queda en la bitácora).
- Función `registrar_movimiento(p jsonb)` (`security definer`): valida tipo, cajas, dueño,
  comprobante y monto; calcula `monto_usd` con la tasa; anota en la bitácora.
- Vista o función `saldos_cajas()` para no sumar en el navegador.

### 2. Nuevo apartado «Gastos» (Dirección y Administración en la barra; el equipo en «Más»)

- Arriba: dinero total de la casa (dólares y su equivalente en bolívares) y saldo por caja.
- «Dinero en manos del equipo»: tabla por empleado con dólares, bolívares y total;
  botones Asignar y Gasto (como en la app de Edwar).
- Movimientos del mes con filtro por caja, categoría y persona; cada uno abre su comprobante.
- Botón flotante **Anotar gasto**: teclado grande, dólares o bolívares, concepto,
  categoría con botones, de qué caja sale, foto obligatoria, aviso de la IA.
- Formularios Asignar, Inyección, Cambio de divisas y Devolver, con «Volver» entre ellos.

### 3. «Hoy» de Dirección, nuevo

Sin «Necesita atención» de solicitudes, seguimientos ni acceso al portal (eso queda en Recepción).

1. Saludo y fecha, con una foto de la casa de fondo.
2. Tarjeta principal: **Ganancia de diciembre** con ingresos y gastos debajo, y la
   comparación con el mes pasado.
3. Tres cifras: ocupación del mes, por cobrar (saldos de reservas confirmadas), aportes de Dirección.
4. **Próximas llegadas** (las 3 siguientes): nombre, fechas, personas y si falta saldo.
5. **En qué se fue el dinero**: barras por categoría del mes.
6. **Dinero en manos del equipo**: cada persona con su saldo.
7. Solo avisos que importan: semáforo en rojo, cobros por aprobar, daños.

## Comandos

```
Build:   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build
Pruebas DB (local): psql -d t38 -f supabase/tests/gastos.sql   → «PRUEBAS 0038: X pruebas, 0 fallas»
Vista previa: node /tmp/claude-0/serve2.mjs dist 4321 + Playwright con datos de prueba
```

## Estructura

```
supabase/migrations/0038_gastos.sql   tablas, RLS, funciones
supabase/tests/gastos.sql             pruebas (runner: gastos:0038)
src/lib/api.js                        cargar cajas/movimientos/categorías, registrarMovimiento
src/admin/gastos.jsx                  apartado Gastos + formularios
src/admin/views.jsx                   Hoy de Dirección
src/admin/util.js                     VIEWS.gastos, roles, cálculo de ganancia
```

## Pruebas

- Base de datos: quién puede insertar qué tipo, que un empleado no vea cajas ajenas,
  que sin comprobante falle, conversión de bolívares con la tasa del día, que asignar
  no cambie la ganancia, que nadie pueda editar ni borrar.
- Interfaz: vista previa en celular y PC del «Hoy» y de Anotar gasto, con datos de prueba.

## Límites

- **Siempre:** comprobante obligatorio; montos guardados con su moneda y tasa original;
  cambios por PR; vista previa antes de subir.
- **Preguntar antes:** categorías definitivas; qué empleados tienen caja.
- **Nunca:** el bolsillo personal de Dirección; borrar movimientos; escribir el nombre
  de Dirección en ningún texto.

## Después (no en esta parte)

- Nómina con préstamos y adelantos descontados del pago; gastos fijos mensuales.
- Inventario de casa y cocina, ligado a las compras.
- Traer los movimientos de la app de Edwar, si hace falta.

## Criterios de éxito

- Dirección ve en «Hoy» ganancia, ingresos, gastos, por cobrar, aportes y dinero del equipo,
  y los números cuadran con Ingresos y Gastos.
- Un empleado registra un gasto con foto desde el teléfono en menos de 30 segundos.
- No hay forma de guardar un movimiento sin comprobante.
- Las pruebas de la base de datos pasan en 0 fallas en local y en producción.

## Decisiones (22 dic 2026)

- Categorías: las 9 de arranque; Dirección y Administración pueden agregar más y subcategorías.
- Cajas: por ahora la de Robert (Operaciones); se pueden agregar más desde el panel.
- Todo empieza en 0: las cuentas se crean desde el panel y solo suman pagos de reservas desde ese día.
- Gastos en bolívares: se guardan y se muestran en bolívares. Solo para sumar la ganancia del mes
  se guarda también su equivalente en dólares del día (tasa BCV del dólar).
- Quien tiene caja ve los nombres de las cuentas de la casa (para devolver lo que sobra), no sus saldos ni movimientos.

## Preguntas abiertas (ya respondidas arriba)

1. ¿Las categorías de arriba sirven o Dirección tiene las suyas?
2. ¿Quiénes del equipo tienen caja? (en la app de Edwar: Encargado, chofer, cocinero…)
3. Bolívares a dólares en gastos: ¿tasa BCV del **dólar** (lo normal para contabilidad)
   o la del euro, como se cobra a los huéspedes? Propuesta: dólar.
4. ¿Cuáles son las cajas reales de la casa (Zelle, Binance, Zinli, banco, efectivo)?

## Diagrama

Esquema de tablas y llaves: `docs/specs/esquema-gastos.html`.
