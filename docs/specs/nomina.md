# Spec: Nómina y gastos fijos

## Objetivo

Completar la parte de dinero del panel para que la ganancia del «Hoy» de Dirección sea real:
pagar los sueldos con sus descuentos de préstamos y adelantos, y no olvidar los pagos fijos
del mes. Todo pago sigue saliendo de una cuenta de la casa con comprobante (Gastos, 0038),
así que la ganancia lo cuenta solo.

Modelo: el apartado «Nómina» de la app de Edwar, solo para la casa.

## Decisiones (22 dic 2026)

- Sueldos fijados **en dólares**; al pagar se elige dólares o bolívares (a la tasa BCV del dólar del día).
- **Frecuencia por persona:** quincenal (15 y fin de mes), mensual (fin de mes) o semanal (viernes).
- **Solo Dirección y Administración** ven sueldos, préstamos y pagos.
- Se puede tener en nómina a **gente sin usuario** del panel (nombre y cargo).

## Historias

1. Como Administración, agrego a Robert: Operaciones, $250 al mes, quincenal. Agrego también a
   «Carmen, apoyo de limpieza», sin usuario.
2. Le presto $100 a Robert, a descontar $25 por pago. Le doy un adelanto de $40 que se descuenta
   completo en el próximo pago.
3. El 15 el panel me dice «Toca pagar la quincena: 4 personas · $560». Abro «Pagar» a Robert: ve
   sueldo del período $125 − préstamo $25 − adelanto $40 = **$60 a pagar**. Elijo la cuenta
   (Zelle o banco en Bs), subo el comprobante y listo: queda el gasto en «Sueldos», el préstamo
   baja a $75 y el adelanto queda saldado.
4. Si algún día pago distinto (bono, días menos), puedo ajustar el monto con un motivo.
5. Agrego los gastos fijos: Internet $40 el día 5, Luz ~Bs. 30.000 el día 20, Gas cada mes…
   Tres días antes, en «Hoy» de Dirección y Administración sale «Internet vence el 5». «Pagar»
   abre Anotar gasto con todo lleno; al guardarlo, ese mes queda pagado.

## Qué se construye

### Base de datos (migración 0040)

- `nomina_personas`: `id, perfil_id → perfiles null, nombre, cargo, sueldo_usd numeric,
  frecuencia (quincenal | mensual | semanal), activo, desde date`.
- `nomina_prestamos`: `id, persona_id, tipo (prestamo | adelanto), monto, cuota (préstamo: por pago;
  adelanto = monto), saldo, nota, comprobante_path, movimiento_id → movimientos, creado`.
  El préstamo o adelanto **sale de una cuenta de la casa** (movimiento tipo `asignacion`-like):
  se registra como movimiento nuevo tipo `prestamo` (no es gasto; no baja la ganancia).
- `nomina_pagos`: `id, persona_id, periodo_desde, periodo_hasta, sueldo, descuentos jsonb,
  ajuste, motivo, neto_usd, movimiento_id → movimientos, creado`. Uno por persona y período.
- `gastos_fijos`: `id, nombre, categoria → categorias_gasto, monto_aprox, moneda, dia_mes 1–28,
  caja_id → cajas null, activo`. `movimientos.gasto_fijo_id` y `movimientos.mes_fijo` (AAAA-MM)
  marcan qué mes quedó pagado.
- Movimientos (0038): nuevos tipos `prestamo` (de la casa a la persona, sin caja destino) y
  `cobro_prestamo` no hace falta: el descuento va en el pago.
- Funciones: `guardar_persona`, `dar_prestamo`, `pagar_nomina(p)` (calcula, registra el gasto
  «Sueldos» con su comprobante, baja saldos, todo en una transacción), `guardar_gasto_fijo`.
- Permisos: todo solo Dirección y Administración. Pruebas: `supabase/tests/nomina.sql`.

### Panel

- Apartado **Nómina** (Dirección y Administración, en «Más»):
  - Arriba: nómina del mes, préstamos por cobrar, próximo pago.
  - «Toca pagar» cuando hay períodos vencidos.
  - Lista de personas: sueldo, frecuencia, lo que deben, botones Pagar y Préstamo.
  - Historial de pagos.
- **Pagar**: período, sueldo, descuentos, ajuste con motivo, neto; cuenta y comprobante.
- **Préstamo o adelanto**: monto, cuota, cuenta y comprobante.
- En **Gastos**: sección «Pagos fijos del mes» con estado (pagado / vence el 5 / vencido) y Pagar.
- «Hoy» de Dirección y Administración: nómina por pagar y pagos fijos por vencer.

## Comandos

```
Build: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build
Pruebas DB: psql -d t40 -f supabase/tests/nomina.sql → «PRUEBAS 0040: X pruebas, 0 fallas»
Runner: nomina:0040
```

## Límites

- **Siempre:** cada pago con comprobante; descuentos que nunca pasan del saldo ni dejan el neto
  negativo; vista previa antes de subir.
- **Nunca:** que el equipo vea sueldos ajenos; borrar pagos (se corrige con un ajuste).

## No en esta parte

- Prestaciones, vacaciones, utilidades y cálculos de ley.
- Recibo de pago en PDF para el empleado (se puede sumar después).
- Pago automático por banco.

## Criterios de éxito

- Pagar una quincena con préstamo y adelanto deja el neto correcto, el gasto en «Sueldos» y los saldos al día.
- Un gasto fijo pagado deja de salir como pendiente ese mes y vuelve el siguiente.
- El equipo no ve nada de nómina. Pruebas en 0 fallas, local y producción.
