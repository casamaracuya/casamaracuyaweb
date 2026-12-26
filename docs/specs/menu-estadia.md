# Spec: Menú de la estadía — Parte 1

## Objetivo
Hoy, en Cocina → Fichas, cada reserva tiene una caja de texto libre llamada «Menú de la estadía». La vamos a cambiar por:

1. **Recetario.** Cocina guarda cada plato una sola vez: nombre, descripción corta, comida (desayuno, almuerzo, cena, postre o snack), alérgenos e ingredientes para 4 personas.
2. **Plan por día.** Para cada reserva, cocina elige un plato del recetario para cada comida de cada día, según el plan:
   - Esencial: solo desayunos.
   - Plena: desayuno, almuerzo y cena; el postre es opcional.
3. **Avisos.** Si un plato choca con una alergia o con algo que «no le gusta» al huésped o a un acompañante, el panel lo marca en rojo con el nombre de la persona.
4. **Aprobación.** Cocina manda el plan a Dirección. Dirección lo aprueba o lo devuelve con una nota. Recepción lo ve, sin editar.
5. **PDF para el huésped.** Una hoja con el menú de su estadía, día por día, con el mismo diseño de las cotizaciones. Sin precios. Se descarga o se comparte por WhatsApp.

Éxito: cocina arma el menú de una estadía de 3 noches en menos de 5 minutos, eligiendo de una lista, y nadie tiene que acordarse de las alergias.

## Supuestos (corrígeme si alguno está mal)
1. **Comidas por día: las decide Dirección** en Recetario → «Comidas de cada día», por plan y por día (llegada, días completos, salida). Vienen así de arranque:
   - Esencial: llegada sin comidas; días completos y salida con desayuno.
   - Plena: llegada con cena y postre; días completos con todo; salida con desayuno.
2. **La cantidad de personas de la reserva incluye a los niños.** Las cantidades del recetario son para 4 y se escalan, pero eso se usa recién en la Parte 2 (compras).
3. **Lista fija de alérgenos:** mariscos, pescado, lácteos, gluten, huevo, maní y frutos secos, cerdo y picante. Como las alergias del huésped se escriben con texto libre, el aviso busca palabras parecidas («camarón» → mariscos, «leche» → lácteos). Además, las alergias siempre se muestran escritas arriba del plan, para que nada se escape.
4. **El texto libre que ya existe en los menús viejos no se borra.** Queda visible como «Notas del menú» debajo del plan.
5. **Quién hace qué:**
   - Recetario: lo editan Cocina y Dirección.
   - Plan: lo editan Cocina y Dirección.
   - Aprobación: solo Dirección.
   - Ver el plan: Recepción y Admin.
6. Si se cambia un plato después de aprobado, el plan vuelve solo a «por aprobar» y Dirección lo ve en su Hoy.
7. El PDF solo se puede descargar con el plan aprobado.

## Base de datos (migración 0041_menu_estadia.sql)
- **`recetas`:** id, nombre, descripcion, comida, alergenos text[], ingredientes jsonb [{nombre, cantidad, unidad}], activa, creada.
- **`menu_reglas`:** plan + día (llegada / medio / salida) → comidas. Las cambia solo Dirección.
- **`menu_plan`:** reserva_id + fecha + comida es la clave. Guarda receta_id y una nota opcional («sin cebolla para Ana»).
- **`menus`, la tabla que ya existe:** se le suman las columnas estado (borrador / por_aprobar / aprobado / devuelto), nota_direccion, aprobado_por y aprobado_en. El campo texto sigue siendo las notas.
- **Funciones:**
  - `guardar_receta`.
  - `poner_plato` (si estaba aprobado, vuelve a «por aprobar»).
  - `guardar_regla_menu` (solo Dirección).
  - `enviar_menu`.
  - `aprobar_menu` y `devolver_menu` (solo Dirección).
- **Acceso (RLS):** el equipo lee; Cocina y Dirección escriben; aprobar es solo de Dirección. Todo queda en la bitácora.
- **Pruebas** en `supabase/tests/menu.sql`, siguiendo el estilo de siempre (`pg_temp.probar`). Se suman a la línea de pruebas del runner.

## Pantallas
- **Cocina → «Recetario»**, pestaña nueva al lado de «Menú». La pestaña «Menú» (la carta impresa de la mesa) queda igual que antes: lista de platos agrupada por comida, con un buscador. Al tocar uno se abre su hoja: nombre, comida, alérgenos con botones y filas de ingredientes.
- **Cocina → Fichas, en cada reserva:**
  - Cuadrícula de días × comidas. Tocar una casilla abre un selector con los platos de esa comida; los que chocan con una alergia aparecen al final y marcados.
  - Arriba: estado y el botón «Enviar a Dirección».
- **Hoy de Dirección:** el aviso «N menús por aprobar» lleva a la hoja de la reserva, con los botones «Aprobar» y «Devolver».
- **Hoja de la reserva (Recepción y Admin):** el menú en modo de solo lectura, más el botón «Menú en PDF».

## Comandos
- Build: `VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=x npm run build`
- Pruebas de la base: la base local (puerto 5499), con la cadena de migraciones hasta la 0041 y `PRUEBAS 0041`.
- Vista previa: Playwright con datos de prueba, en celular y PC.

## Límites
- **Siempre:** PR, pruebas de base en verde y vista previa antes de entregar.
- **Preguntar antes:** cualquier cambio a la ficha pública del huésped (es la Parte 3).
- **Nunca:**
  - precios en el PDF;
  - borrar los menús de texto que ya existen;
  - escribir los nombres reales del equipo en textos fijos.

## Fuera de esta parte
- Parte 2: compras automáticas y descuento del inventario.
- Parte 3: que el huésped elija desde su ficha.

## Criterios de aceptación
- [ ] Se puede crear, editar y desactivar un plato del recetario.
- [ ] Una reserva Plena de 3 noches muestra las casillas correctas según los supuestos 1 y 2.
- [ ] Un plato con «mariscos» en una reserva cuyo huésped tiene «alergia al camarón» aparece en rojo con su nombre.
- [ ] Cocina envía y Dirección aprueba o devuelve; Recepción ve el plan pero no puede editar ni aprobar (comprobado por pruebas de RLS).
- [ ] Al cambiar un plato después de aprobado, el plan vuelve a «por aprobar».
- [ ] El PDF ocupa una o dos hojas, sin precios, y solo sale con el plan aprobado.
- [ ] Los menús de texto viejos siguen visibles.

## Decisiones de Daniel
- Las comidas del día de llegada y de salida las decide Dirección (por eso existen las reglas editables).
- Van desayuno, almuerzo, cena y postre. Snacks y cava quedan fuera del plan diario.
- El recetario arranca con los platos de la carta de desayunos, sin ingredientes.

---

# Parte 2: compras e inventario (migración 0042_menu_compras.sql)

## Decisiones de Daniel
- Cuando el menú queda aprobado, lo que falta **va solo a Compras**.
- Lo usado sale del inventario cuando **Cocina toca «Servido»**, y puede corregir las cantidades.
- Cada ingrediente **se elige de la lista** del inventario de cocina. Si no está ahí, se escribe como «Otro».

## Cómo funciona
- **Recetario:** cada ingrediente se une a un artículo del inventario de cocina y queda en la unidad de ese artículo. Los «Otro» llevan su propio nombre y unidad.
- **Al aprobar** (`aprobar_menu` → `compras_menu`):
  - Se suman los ingredientes de los platos no servidos, por personas ÷ 4.
  - A los unidos al inventario se les resta lo que hay en el inventario; a los «Otro», lo que ya se marcó comprado para esa estadía.
  - Lo que falta entra a `compras` con `auto`, la estadía, el artículo, la cantidad y la unidad.
  - Al reaprobar se borran las compras automáticas pendientes y se recalculan; lo ya comprado no se toca.
- **Compras:** cada fila del menú muestra «Para Ana · 24–27 dic · del menú». La lista a mano sigue igual. Las filas automáticas solo las escribe el panel (permisos por columna).
- **Servido** (`servir_plato`):
  - Solo para comidas de hoy o anteriores.
  - Propone lo que lleva el plato para esa cantidad de personas, y cocina lo corrige.
  - Baja el inventario de cocina ligado a la estadía. Si hay menos, sale lo que hay; nunca queda negativo.
  - Una comida servida no se cambia ni se sirve dos veces.
- **Límite conocido:** si dos estadías cercanas usan lo mismo, cada una resta el inventario completo. La lista de cada una puede quedar corta, y cocina lo ajusta a mano.

## Criterios de aceptación
- [x] No se puede unir un ingrediente a otro inventario.
- [x] 6 personas con 0,5 kg para 4 = 0,75 kg; si hay 0,2 kg → «Pescado: 0,55 kg» en Compras.
- [x] Reaprobar no repite lo ya comprado.
- [x] Servido baja el inventario una sola vez, sin quedar negativo, ligado a la estadía.
- [x] Recepción no marca servido, y nadie escribe compras automáticas o «servido» directo en las tablas.
