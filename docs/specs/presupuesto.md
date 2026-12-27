# Spec: Presupuesto mensual (módulo `presupuesto`)

Parte del mapa `docs/specs/mapa-administracion.md` (aprobado por Daniel el 27/12/2026).

## Objetivo
Que Dirección diga cuánto quiere gastar al mes en cada categoría y vea, sin pedirle nada a nadie, si va dentro o se está pasando. Éxito: en el Hoy de Dirección, de un vistazo, qué categoría se pasó, cuál va por encima del 80 % y cuánto queda para el resto del mes.

## Supuestos (corrígeme si alguno está mal)
1. **Un monto mensual en dólares por categoría principal** (Comida, Limpieza, Servicios…). Las subcategorías suman a su categoría madre. Los gastos en Bs. cuentan por su equivalente en $, igual que hoy en el balance.
2. **El mismo presupuesto vale para todos los meses**, salvo que Dirección cambie uno solo; por ejemplo, diciembre más alto por temporada. Cambiarlo hacia adelante no reescribe los meses ya cerrados.
3. **Sueldos y gastos fijos también pueden tener presupuesto**, porque cuentan como gasto.
4. **Una categoría sin presupuesto** se muestra igual, con lo gastado, pero sin barra de límite.
5. **Lo ven y lo editan solo Dirección y Administración.** El resto del equipo no ve montos.
6. **Avisos:**
   - al llegar al 80 % → amarillo en el Hoy de Dirección;
   - al pasar del 100 % → rojo, con cuánto se pasó;
   - un aviso por categoría, no por cada gasto.
7. **Al anotar un gasto que hace pasar la categoría,** el panel lo deja guardar, pero avisa «Con este gasto, Comida pasa el presupuesto del mes por $45». Avisa, no bloquea.

## Base de datos (migración 0045_presupuesto.sql)
- **`presupuestos`:** `categoria` (clave de una categoría madre), `mes` (date, primer día; `null` = vale para todos los meses), `monto_usd numeric > 0`, `actualizado`. Clave única: (categoria, coalesce(mes, …)).
- **Funciones** `guardar_presupuesto(categoria, monto, mes|null)` y `quitar_presupuesto(categoria, mes|null)`. Solo Dirección y Administración. Pasan por la bitácora.
- **Acceso (RLS):** leen y escriben solo Dirección y Administración.
- **Pruebas** en `supabase/tests/presupuesto_gastos.sql`:
  - otro rol no lo lee ni lo escribe;
  - categoría inexistente o monto ≤ 0, no;
  - el monto de un mes manda sobre el general;
  - quitar el de un mes vuelve al general;
  - el aviso al anotar un gasto cuenta las subcategorías y los Bs.

## Pantallas
- **Gastos → «Presupuesto»** (nueva sección, solo Dirección y Administración):
  - una fila por categoría madre, con lo gastado del mes, el presupuesto y la barra;
  - al tocar una fila se edita el monto: «todos los meses» o «solo este mes»;
  - flechas para ver otros meses.
- **Hoy de Dirección:** el bloque «Gastos por categoría» suma la barra contra el presupuesto, con un color si va a más del 80 % o se pasó, más una línea «Quedan $X para el resto del mes» con el total.
- **Anotar gasto:** el aviso del supuesto 7, debajo del monto, antes de guardar.
- **Reporte del mes (PDF y Excel):** la tabla de gastos por categoría suma las columnas «Presupuesto» y «Diferencia».

## Comandos
- Build: `VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build`
- Pruebas de la base: base local (puerto 5499) con la cadena de migraciones hasta la 0045, y `PRUEBAS 0045`.
- Vista previa: Playwright con datos de prueba, en celular y PC.

## Límites
- **Siempre:** PR, pruebas en verde y vista previa antes de entregar.
- **Preguntar antes:** bloquear gastos (por ahora solo se avisa).
- **Nunca:** mostrar montos a roles sin acceso al dinero; reescribir meses cerrados.

## Criterios de aceptación
- [ ] Dirección pone $800 en Comida; con $650 gastados, el Hoy muestra la barra al 81 % en amarillo.
- [ ] Con $860, sale en rojo: «se pasó por $60».
- [ ] Un presupuesto de diciembre de $1.200 manda sobre el general, y enero vuelve al general.
- [ ] Al anotar un gasto que hace pasar la categoría, sale el aviso con el monto, y el gasto se guarda.
- [ ] El PDF y el Excel del mes traen el presupuesto y la diferencia por categoría.
- [ ] Recepción, Cocina y los demás roles no ven nada del presupuesto (comprobado con pruebas de RLS).

## Decisiones de Daniel (27/12/2026)
- Los montos los pone Dirección. El panel **propone** uno por categoría: el promedio de lo gastado en los últimos 3 meses que tienen gastos, redondeado hacia arriba a $10. Se usa con un botón «Usar $X».
- Cuando alguien sin acceso al dinero (por ejemplo, Robert) anota un gasto que hace pasar una categoría, **también se le avisa, sin montos**: «Con este gasto, Comida pasa el presupuesto del mes. Dirección lo verá en su Hoy». La función `presupuesto_aviso` le devuelve solo el estado (ok / cerca / pasa); las cifras, solo a Dirección y Administración.
