-- =====================================================================
--  Casa Maracuyá · Pruebas del menú de la estadía (migración 0041)
--
--  Qué prueba: que solo Cocina y Dirección arman el recetario y el plan, que cada plato
--  cae en un día de la estadía y en su comida, que solo Dirección aprueba o devuelve,
--  que un cambio después de aprobado vuelve a pasar por Dirección, y que el estado
--  no se puede cambiar escribiendo directo en la tabla.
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
    insert into auth.users (id, email) select id, 'prueba0041-' || r || '@prueba.invalid' from usuarios where rol = r;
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
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000041', 'Huésped Menú', '+58 400 000 0041');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal) values
  ('00000000-0000-0000-0000-000000004101', '00000000-0000-0000-0000-000000000041', 'plena', 4, date '2099-05-01', date '2099-05-04', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004102', '00000000-0000-0000-0000-000000000041', 'esencial', 2, date '2099-06-01', date '2099-06-03', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004103', '00000000-0000-0000-0000-000000000041', 'plena', 2, date '2099-07-01', date '2099-07-03', 'cancelada', 'WhatsApp');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('ceviche', gen_random_uuid()), ('arepa', gen_random_uuid());
insert into recetas (id, nombre, comida, alergenos, ingredientes) values
  ((select v from ids where k = 'ceviche'), 'Ceviche de prueba', 'almuerzo', '{mariscos,pescado}', '[{"nombre":"Pescado","cantidad":500,"unidad":"g"}]'),
  ((select v from ids where k = 'arepa'), 'Arepa de prueba', 'desayuno', '{}', '[]');
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
\set R1 '''00000000-0000-0000-0000-000000004101'''
\set R2 '''00000000-0000-0000-0000-000000004102'''
\set R3 '''00000000-0000-0000-0000-000000004103'''

-- ---------- Recetario ----------
select pg_temp.probar('Cocina crea un plato', 'cocina', $q$select count(*) from (select guardar_receta('{"nombre":"Pabellón de prueba","comida":"almuerzo","alergenos":[],"ingredientes":[{"nombre":"Carne","cantidad":600,"unidad":"g"}]}')) x$q$, 'hay');
select pg_temp.probar('Recepción no crea platos', 'recepcion', $q$select count(*) from (select guardar_receta('{"nombre":"Otro","comida":"cena"}')) x$q$, 'error');
select pg_temp.probar('Alérgeno que no existe', 'cocina', $q$select count(*) from (select guardar_receta('{"nombre":"Raro","comida":"cena","alergenos":["sol"]}')) x$q$, 'error');
select pg_temp.probar('Ingrediente sin nombre', 'cocina', $q$select count(*) from (select guardar_receta('{"nombre":"Raro","comida":"cena","ingredientes":[{"nombre":"","cantidad":1}]}')) x$q$, 'error');
select pg_temp.probar('Nombre repetido en la misma comida', 'cocina', $q$select count(*) from (select guardar_receta('{"nombre":"Ceviche de prueba","comida":"almuerzo"}')) x$q$, 'error');
select pg_temp.probar('Nadie escribe recetas directo', 'cocina', $q$with x as (insert into recetas (nombre, comida) values ('Directo', 'cena') returning 1) select count(*) from x$q$, 'error');
select pg_temp.probar('Recepción ve el recetario', 'recepcion', $q$select count(*) from recetas$q$, 'hay');
select pg_temp.probar('Sin sesión no se ve', 'anon', $q$select count(*) from recetas$q$, 'cero');
select pg_temp.probar('Viene la carta de desayunos', 'cocina', $q$select count(*) from recetas where nombre = 'Omelette blanco de la costa'$q$, 'hay');

-- ---------- Reglas (Dirección) ----------
select pg_temp.probar('Cocina no cambia las comidas por día', 'cocina', $q$select count(*) from (select guardar_regla_menu('plena', 'llegada', '{almuerzo,cena}')) x$q$, 'error');
select pg_temp.probar('Dirección cambia las comidas por día', 'direccion', $q$select count(*) from (select guardar_regla_menu('plena', 'llegada', '{almuerzo,cena,postre}')) x$q$, 'funciona');
select pg_temp.probar('…y queda guardado', 'recepcion', $q$select count(*) from menu_reglas where plan = 'plena' and dia = 'llegada' and 'almuerzo' = any(comidas)$q$, 'hay');

-- ---------- Plan ----------
select pg_temp.probar('Cocina pone un plato', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-02', 'comida', 'almuerzo', 'receta_id', pg_temp.id('ceviche'), 'nota', 'sin cebolla para Ana'))) x$q$, :R1), 'funciona');
select pg_temp.probar('Fuera de la estadía', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-09', 'comida', 'almuerzo', 'receta_id', pg_temp.id('ceviche')))) x$q$, :R1), 'error');
select pg_temp.probar('Plato de otra comida', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-02', 'comida', 'cena', 'receta_id', pg_temp.id('arepa')))) x$q$, :R1), 'error');
select pg_temp.probar('Estadía cancelada', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-07-02', 'comida', 'desayuno', 'receta_id', pg_temp.id('arepa')))) x$q$, :R3), 'error');
select pg_temp.probar('Recepción no arma el menú', 'recepcion', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-03', 'comida', 'desayuno', 'receta_id', pg_temp.id('arepa')))) x$q$, :R1), 'error');
select pg_temp.probar('Nadie escribe el plan directo', 'cocina', format($q$with x as (insert into menu_plan (reserva_id, fecha, comida) values (%L, '2099-05-03', 'cena') returning 1) select count(*) from x$q$, :R1), 'error');
select pg_temp.probar('Recepción ve el plan', 'recepcion', format($q$select count(*) from menu_plan where reserva_id = %L$q$, :R1), 'hay');
select pg_temp.probar('Quitar un plato', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-03', 'comida', 'desayuno', 'receta_id', pg_temp.id('arepa'))), poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-03', 'comida', 'desayuno', 'receta_id', ''))) x$q$, :R1, :R1), 'funciona');
select pg_temp.probar('…ya no está', 'cocina', format($q$select count(*) from menu_plan where reserva_id = %L and fecha = '2099-05-03'$q$, :R1), 'cero');

-- ---------- Enviar, aprobar, devolver ----------
select pg_temp.probar('No se envía un menú vacío', 'cocina', format($q$select count(*) from (select enviar_menu(%L)) x$q$, :R2), 'error');
select pg_temp.probar('Cocina no aprueba', 'cocina', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R1), 'error');
select pg_temp.probar('Cocina envía a Dirección', 'cocina', format($q$select count(*) from (select enviar_menu(%L)) x$q$, :R1), 'funciona');
select pg_temp.probar('…queda por aprobar', 'recepcion', format($q$select count(*) from menus where reserva_id = %L and estado = 'por_aprobar'$q$, :R1), 'hay');
select pg_temp.probar('Recepción no aprueba', 'recepcion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R1), 'error');
select pg_temp.probar('Admin no aprueba', 'admin', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R1), 'error');
select pg_temp.probar('Devolver pide nota', 'direccion', format($q$select count(*) from (select devolver_menu(%L, '')) x$q$, :R1), 'error');
select pg_temp.probar('Dirección devuelve', 'direccion', format($q$select count(*) from (select devolver_menu(%L, 'Cambia el ceviche, Ana es alérgica')) x$q$, :R1), 'funciona');
select pg_temp.probar('…queda devuelto con la nota', 'cocina', format($q$select count(*) from menus where reserva_id = %L and estado = 'devuelto' and nota_direccion like 'Cambia%%'$q$, :R1), 'hay');
select pg_temp.probar('Aprobar uno devuelto no se puede', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R1), 'error');
select pg_temp.probar('Cocina reenvía', 'cocina', format($q$select count(*) from (select enviar_menu(%L)) x$q$, :R1), 'funciona');
select pg_temp.probar('Dirección aprueba', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R1), 'funciona');
select pg_temp.probar('…queda aprobado', 'recepcion', format($q$select count(*) from menus where reserva_id = %L and estado = 'aprobado' and aprobado_por is not null$q$, :R1), 'hay');
select pg_temp.probar('Cambiar un plato aprobado', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-05-03', 'comida', 'desayuno', 'receta_id', pg_temp.id('arepa')))) x$q$, :R1), 'funciona');
select pg_temp.probar('…vuelve a por aprobar', 'cocina', format($q$select count(*) from menus where reserva_id = %L and estado = 'por_aprobar' and aprobado_por is null$q$, :R1), 'hay');

-- ---------- El estado no se toca directo; las notas sí ----------
select pg_temp.probar('Cocina no se aprueba sola', 'cocina', format($q$with x as (update menus set estado = 'aprobado' where reserva_id = %L returning 1) select count(*) from x$q$, :R1), 'error');
select pg_temp.probar('Cocina escribe las notas', 'cocina', format($q$with x as (update menus set texto = 'Llevar hielo extra' where reserva_id = %L returning 1) select count(*) from x$q$, :R1), 'hay');
select pg_temp.probar('Recepción no escribe notas', 'recepcion', format($q$with x as (update menus set texto = 'X' where reserva_id = %L returning 1) select count(*) from x$q$, :R1), 'cero');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'menu_plan'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%L %L · %L → %L (esperado: %L)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0041: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
