# Spec: Rentabilidad por estadía (módulo `rentabilidad`) — APROBADA (27/12)

Parte del mapa `docs/specs/mapa-administracion.md`.

## Objetivo
Responder **«¿cuánto nos dejó este grupo?»**. Por cada estadía: lo cobrado menos lo que se gastó en ella. Así Dirección ve qué planes, temporadas y tamaños de grupo dejan más, y si los precios alcanzan. Éxito: abrir una estadía y leer, por ejemplo, «Cobrado $2.760 · Costos $640 · Dejó $2.120 (77 %) · $707 por noche».

## Supuestos (corrígeme si alguno está mal)
1. **Cobrado:** los pagos de la reserva menos las devoluciones, en dólares.
2. **Costos directos de la estadía**, con lo que ya existe y una sola pieza nueva:
   - **Lo que se usó del inventario** con esa reserva (uso, pérdida y daño), por el costo por unidad del artículo. Es lo que Cocina descuenta al servir los platos del menú y lo que se pierde o se daña en la estadía.
   - **Los gastos anotados para esa estadía.** Al anotar un gasto aparece un campo opcional: «¿Es para una estadía?». Propone los grupos que están en casa o llegan pronto. Lo puede marcar quien anota el gasto, por ejemplo Robert con el mercado de un grupo, sin ver cifras de la reserva.
3. **Lo que no tiene costo cargado** (artículos sin costo por unidad) no suma, y la estadía lo dice: «3 artículos sin costo».
4. **Lo ven solo Dirección y Administración.**

## Pantallas
- **Reportes → «Rentabilidad»:**
  - el mes con sus estadías (finalizadas o en casa): cobrado, costos, lo que dejó y el % de cada una;
  - arriba, los totales del mes y el promedio por noche y por persona;
  - abajo, una comparación por plan (Esencial o Plena) y por temporada.
- **Ficha de la reserva** (solo Dirección y Administración): un bloque «Rentabilidad» con el detalle. Por ejemplo: «Pescado 2 kg · $24», «Mercado Gama (gasto) · $180».
- **Anotar gasto:** el campo opcional «¿Para qué estadía?».
- **Excel del mes:** una hoja nueva, «Rentabilidad», con una fila por estadía.

## Base de datos (migración 0048)
- `movimientos.reserva_id`: opcional, solo en gastos, con permiso de lectura por columna. `registrar_movimiento` lo acepta y comprueba que la reserva exista.
- Pruebas: quién puede marcar un gasto para una estadía; que la marca solo se pueda poner en gastos; y que quien no ve dinero no ve montos a través de esa unión.
- El cálculo se hace en el panel, con pruebas de casos fijos (`scripts/probar-rentabilidad.mjs`).

## Límites
- **Siempre:** PR, pruebas y vista previa.
- **Nunca:** mostrar montos de rentabilidad a roles sin acceso al dinero, ni cambiar cómo se anotan hoy los gastos (el campo nuevo es opcional).

## Criterios de aceptación
- [ ] Una estadía con $2.760 cobrados, $40 de inventario usado y un gasto de $180 marcado para ella muestra: costos $220, dejó $2.540 (92 %).
- [ ] Una devolución resta de lo cobrado.
- [ ] Un artículo sin costo no suma y sale el aviso.
- [ ] Los totales del mes cuadran con la suma de sus estadías.
- [ ] Recepción, Cocina y Operaciones no ven montos.

## Decisiones (27/12)
1. **Costos de la casa:** sí, se muestran las dos cifras: «Dejó» (solo los costos directos) y «Después de la casa». Los costos de la casa son la nómina y los gastos fijos pagados en el mes, sin los marcados para una estadía, repartidos entre las noches vendidas del mes. En el mes en curso la cifra todavía está incompleta.
2. **Dónde se ve:** en Reportes → «Rentabilidad» (una pantalla propia, también en Más) y en la ficha de cada reserva en casa o finalizada (solo Dirección y Administración).
3. **Marcar gastos:** sí, opcional, al anotar el gasto. Se ofrecen las estadías en casa, las que llegan en 7 días y las que salieron hace 7 días. Si un gasto marcado también entró al inventario, esa parte no se suma dos veces: cuenta cuando se usa.
4. Pruebas: `supabase/tests/rentabilidad.sql` y `node scripts/probar-rentabilidad.mjs`.
