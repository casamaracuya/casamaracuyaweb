-- =====================================================================
--  Casa Maracuyá · Pruebas: el huésped elige su menú (migración 0043)
--
--  Qué prueba: que el huésped solo ve y elige con el menú aprobado, dentro del plazo,
--  entre las opciones y repartiendo a toda su gente; que queda el plato con más votos y las
--  compras se recalculan; que no ve notas internas; y que cambiar las opciones borra lo elegido.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','cocina','recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0043-' || r || '@prueba.invalid' from usuarios where rol = r;
    update perfiles set roles = array[r]::rol_equipo[] where id = (select id from usuarios where rol = r);
  end loop;
end $$;

-- p_espera: 'cero' (no ve / no cambia nada), 'hay' (sí ve o cambia), 'error' (debe ser rechazado), 'funciona' (no debe dar error).
create function pg_temp.probar(p_prueba text, p_quien text, p_sql text, p_espera text) returns void
language plpgsql as $f$
declare v bigint; obt text;
begin
  if p_quien = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', (select id from usuarios where rol = p_quien), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  end if;
  begin
    execute p_sql into v;
    obt := coalesce(v, 0)::text;
  exception when others then
    obt := 'error: ' || left(sqlerrm, 90);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into resultados (prueba, quien, espera, obtuvo, ok) values (p_prueba, p_quien, p_espera, obt,
    case p_espera
      when 'cero' then obt = '0'
      when 'hay' then obt !~ '^error' and obt <> '0'
      when 'error' then obt ~ '^error'
      when 'funciona' then obt !~ '^error'
    end);
end $f$;

-- ---------- Datos de prueba ----------
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000043', 'Ana Eligetest', '+58 400 000 0043');
-- La estadía principal va en 2099 para no chocar con reservas reales (sin_doble_reserva).
-- La de «hoy» (para probar el plazo) va como finalizada, que no ocupa la casa, y se arma directo.
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal) values
  ('00000000-0000-0000-0000-000000004301', '00000000-0000-0000-0000-000000000043', 'plena', 4, date '2099-09-01', date '2099-09-04', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004302', '00000000-0000-0000-0000-000000000043', 'plena', 4, current_date - 1, current_date + 3, 'finalizada', 'WhatsApp');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('a', gen_random_uuid()), ('b', gen_random_uuid()), ('c', gen_random_uuid()), ('alm', gen_random_uuid());
insert into recetas (id, nombre, comida, ingredientes) values
  ((select v from ids where k = 'a'), 'Arepa elige', 'desayuno', '[{"nombre":"Harina elige","cantidad":1,"unidad":"kg"}]'),
  ((select v from ids where k = 'b'), 'Empanada elige', 'desayuno', '[{"nombre":"Pollo elige","cantidad":0.4,"unidad":"kg"}]'),
  ((select v from ids where k = 'c'), 'Omelette elige', 'desayuno', '[]'),
  ((select v from ids where k = 'alm'), 'Almuerzo elige', 'almuerzo', '[]');
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
create temp table loc as select localizador as v from reservas where id = '00000000-0000-0000-0000-000000004301';
create temp table loc2 as select localizador as v from reservas where id = '00000000-0000-0000-0000-000000004302';
grant all on loc, loc2 to authenticated, anon;
insert into menu_plan (reserva_id, fecha, comida, receta_id, opciones) values
  ('00000000-0000-0000-0000-000000004302', current_date, 'desayuno', (select v from ids where k = 'a'), array[(select v from ids where k = 'a'), (select v from ids where k = 'b')]);
insert into menus (reserva_id, estado) values ('00000000-0000-0000-0000-000000004302', 'aprobado');
\set R '''00000000-0000-0000-0000-000000004301'''

-- ---------- Cocina deja comidas abiertas ----------
select pg_temp.probar('Una sola opción no', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'opciones', jsonb_build_array(pg_temp.id('a'))))) x$q$, :R), 'error');
select pg_temp.probar('Opciones de otra comida no', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'opciones', jsonb_build_array(pg_temp.id('a'), pg_temp.id('alm'))))) x$q$, :R), 'error');
select pg_temp.probar('Cocina deja el desayuno abierto', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'nota', 'nota secreta de cocina', 'opciones', jsonb_build_array(pg_temp.id('a'), pg_temp.id('b'), pg_temp.id('c'))))) x$q$, :R), 'funciona');
select pg_temp.probar('…mientras tanto va la primera', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-09-03' and receta_id::text = pg_temp.id('a')$q$, :R), 'hay');
select pg_temp.probar('Un almuerzo normal', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-02', 'comida', 'almuerzo', 'receta_id', pg_temp.id('alm')))) x$q$, :R), 'funciona');

-- ---------- Sin aprobar, el huésped no ve ni elige ----------
select pg_temp.probar('Sin aprobar no ve el menú', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s where j->'menu' <> 'null'::jsonb$q$, 'cero');
select pg_temp.probar('Sin aprobar no elige', 'anon', $q$select count(*) from (select portal_elegir((select v from loc), 'Eligetest', jsonb_build_object('fecha', '2099-09-03', 'comida', 'desayuno', 'elegido', jsonb_build_array(jsonb_build_object('receta_id', pg_temp.id('a'), 'cuantos', 4)))) j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Cocina envía', 'cocina', format($q$select count(*) from (select enviar_menu(%L)) x$q$, :R), 'funciona');
select pg_temp.probar('Dirección aprueba', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R), 'funciona');

-- ---------- Con el menú aprobado ----------
select pg_temp.probar('Ve sus 2 comidas', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s where jsonb_array_length(j->'menu') = 2$q$, 'hay');
select pg_temp.probar('…con las 3 opciones del desayuno', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s, jsonb_array_elements(j->'menu') m where jsonb_array_length(m->'opciones') = 3 and (m->>'abierta')::boolean$q$, 'hay');
select pg_temp.probar('La de hoy se ve…', 'anon', $q$select count(*) from (select portal_entrar((select v from loc2), 'Eligetest') j) s, jsonb_array_elements(j->'menu') m where m->>'fecha' = current_date::text$q$, 'hay');
select pg_temp.probar('…pero ya está cerrada', 'anon', $q$select count(*) from (select portal_entrar((select v from loc2), 'Eligetest') j) s, jsonb_array_elements(j->'menu') m where (m->>'abierta')::boolean$q$, 'cero');
select pg_temp.probar('No ve las notas de cocina', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s where (j->'menu')::text like '%secreta%'$q$, 'cero');
select pg_temp.probar('Apellido equivocado no elige', 'anon', $q$select count(*) from (select portal_elegir((select v from loc), 'Otro', jsonb_build_object('fecha', '2099-09-03', 'comida', 'desayuno', 'elegido', jsonb_build_array(jsonb_build_object('receta_id', pg_temp.id('a'), 'cuantos', 4)))) j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Si no suman las personas, no', 'anon', $q$select count(*) from (select portal_elegir((select v from loc), 'Eligetest', jsonb_build_object('fecha', '2099-09-03', 'comida', 'desayuno', 'elegido', jsonb_build_array(jsonb_build_object('receta_id', pg_temp.id('a'), 'cuantos', 3)))) j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Un plato que no está entre las opciones, no', 'anon', $q$select count(*) from (select portal_elegir((select v from loc), 'Eligetest', jsonb_build_object('fecha', '2099-09-03', 'comida', 'desayuno', 'elegido', jsonb_build_array(jsonb_build_object('receta_id', pg_temp.id('alm'), 'cuantos', 4)))) j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Fuera de plazo, no', 'anon', $q$select count(*) from (select portal_elegir((select v from loc2), 'Eligetest', jsonb_build_object('fecha', current_date, 'comida', 'desayuno', 'elegido', jsonb_build_array(jsonb_build_object('receta_id', pg_temp.id('a'), 'cuantos', 4)))) j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Elige: 1 arepa y 3 empanadas', 'anon', $q$select count(*) from (select portal_elegir((select v from loc), 'Eligetest', jsonb_build_object('fecha', '2099-09-03', 'comida', 'desayuno', 'elegido', jsonb_build_array(
  jsonb_build_object('receta_id', pg_temp.id('a'), 'cuantos', 1), jsonb_build_object('receta_id', pg_temp.id('b'), 'cuantos', 3), jsonb_build_object('receta_id', pg_temp.id('c'), 'cuantos', 0)))) j) s where (j->>'ok')::boolean$q$, 'hay');
select pg_temp.probar('…queda la de más votos', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-09-03' and receta_id::text = pg_temp.id('b') and jsonb_array_length(elegido) = 2$q$, :R), 'hay');
select pg_temp.probar('…el menú sigue aprobado', 'cocina', format($q$select count(*) from menus where reserva_id = %L and estado = 'aprobado'$q$, :R), 'hay');
select pg_temp.probar('…compras: pollo para 3 = 0,3 kg', 'cocina', format($q$select count(*) from compras where reserva_id = %L and auto and texto = 'Pollo elige: 0,3 kg'$q$, :R), 'hay');
select pg_temp.probar('…harina para 1 = 0,25 kg', 'cocina', format($q$select count(*) from compras where reserva_id = %L and auto and texto = 'Harina elige: 0,25 kg'$q$, :R), 'hay');
select pg_temp.probar('…lo ve al volver a entrar', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s, jsonb_array_elements(j->'menu') m where jsonb_typeof(m->'elegido') = 'array' and jsonb_array_length(m->'elegido') = 2$q$, 'hay');

-- ---------- Cocina cambia después ----------
select pg_temp.probar('Cocina cambia solo la nota', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'nota', 'otra nota', 'opciones', jsonb_build_array(pg_temp.id('a'), pg_temp.id('b'), pg_temp.id('c'))))) x$q$, :R), 'funciona');
select pg_temp.probar('…lo elegido se queda', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-09-03' and receta_id::text = pg_temp.id('b') and elegido is not null$q$, :R), 'hay');
select pg_temp.probar('Cocina cambia las opciones', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'opciones', jsonb_build_array(pg_temp.id('c'), pg_temp.id('a'))))) x$q$, :R), 'funciona');
select pg_temp.probar('…lo elegido se borra y va la primera', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-09-03' and receta_id::text = pg_temp.id('c') and elegido is null$q$, :R), 'hay');
select pg_temp.probar('…y vuelve a por aprobar', 'cocina', format($q$select count(*) from menus where reserva_id = %L and estado = 'por_aprobar'$q$, :R), 'hay');
select pg_temp.probar('…y el huésped deja de verlo', 'anon', $q$select count(*) from (select portal_entrar((select v from loc), 'Eligetest') j) s where j->'menu' <> 'null'::jsonb$q$, 'cero');
select pg_temp.probar('Un plato normal quita las opciones', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-09-03', 'comida', 'desayuno', 'receta_id', pg_temp.id('a')))) x$q$, :R), 'funciona');
select pg_temp.probar('…sin opciones', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-09-03' and opciones is null$q$, :R), 'hay');
select pg_temp.probar('El huésped no llama funciones internas', 'anon', format($q$select length(portal_menu(%L)::text)$q$, :R), 'error');
select pg_temp.probar('…ni recalcula compras', 'anon', format($q$select compras_menu(%L)$q$, :R), 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0043: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
