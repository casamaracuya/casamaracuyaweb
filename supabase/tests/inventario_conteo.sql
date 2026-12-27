-- =====================================================================
--  Casa Maracuyá · Pruebas de las mejoras del inventario, parte 1 (migración 0050)
--
--  Qué prueba: el conteo del mes (ajusta solo lo que difiere, deja el informe con su valor y
--  solo lo hace quien lleva ese inventario), el costo promedio al recibir, la unidad de compra
--  y la ubicación, y que lo de antes (usar, recibir) sigue igual.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina','limpieza','recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0050-' || r || '@prueba.invalid' from usuarios where rol = r;
    update perfiles set roles = array[r]::rol_equipo[] where id = (select id from usuarios where rol = r);
  end loop;
end $$;

-- ---------- Ejecuta una consulta como otro usuario y anota el resultado ----------
-- p_sql debe devolver un número (cuántas filas ve o cambia).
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
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('harina', gen_random_uuid()), ('queso', gen_random_uuid()), ('aceite', gen_random_uuid()), ('cloro', gen_random_uuid());
insert into inventario_items (id, area, nombre, tipo, unidad, cantidad, costo_unidad) values
  ((select v from ids where k = 'harina'), 'cocina', 'Harina prueba50', 'consumible', 'kg', 10, 2),
  ((select v from ids where k = 'queso'), 'cocina', 'Queso prueba50', 'consumible', 'kg', 4, 8),
  ((select v from ids where k = 'aceite'), 'cocina', 'Aceite prueba50', 'consumible', 'litro', 3, null),
  ((select v from ids where k = 'cloro'), 'limpieza', 'Cloro prueba50', 'consumible', 'litro', 5, 1.5);
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
create function pg_temp.hay(k text) returns numeric language sql as $$ select cantidad from inventario_items where id = (select v from ids where k = $1) $$;
grant execute on function pg_temp.hay(text) to authenticated, anon;
create function pg_temp.costo(k text) returns numeric language sql as $$ select costo_unidad from inventario_items where id = (select v from ids where k = $1) $$;
grant execute on function pg_temp.costo(text) to authenticated, anon;

-- ---------- Conteo del mes ----------
-- Harina: hay 9 (falta 1 kg × $2) · Queso: hay 4 (igual) · Aceite: hay 2 (sin costo).
select pg_temp.probar('Cocina cuenta su inventario', 'cocina', format($q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'cocina', 'items', jsonb_build_array(
  jsonb_build_object('item_id', %L, 'cantidad', 9), jsonb_build_object('item_id', %L, 'cantidad', 4), jsonb_build_object('item_id', %L, 'cantidad', 2))))) x$q$, pg_temp.id('harina'), pg_temp.id('queso'), pg_temp.id('aceite')), 'funciona');
select pg_temp.probar('…harina queda en 9', 'direccion', $q$select case when pg_temp.hay('harina') = 9 then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…el informe: 3 contados, 2 con diferencia, −$2', 'direccion', $q$select count(*) from inventario_conteos where area = 'cocina' and articulos = 3 and con_diferencia = 2 and valor_usd = -2$q$, 'hay');
select pg_temp.probar('…solo las diferencias quedan como ajuste (2)', 'direccion', $q$select case when count(*) = 2 then 1 else 0 end from inventario_movs where conteo_id = (select id from inventario_conteos where area = 'cocina' order by creado desc limit 1)$q$, 'hay');
select pg_temp.probar('…el queso, igual, no deja movimiento', 'direccion', format($q$select count(*) from inventario_movs where item_id = %L$q$, pg_temp.id('queso')), 'cero');
select pg_temp.probar('Cocina no cuenta Limpieza', 'cocina', format($q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'limpieza', 'items', jsonb_build_array(jsonb_build_object('item_id', %L, 'cantidad', 1))))) x$q$, pg_temp.id('cloro')), 'error');
select pg_temp.probar('No se mezcla un artículo de otra área en el conteo', 'direccion', format($q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'cocina', 'items', jsonb_build_array(jsonb_build_object('item_id', %L, 'cantidad', 1))))) x$q$, pg_temp.id('cloro')), 'error');
select pg_temp.probar('Recepción no cuenta', 'recepcion', format($q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'cocina', 'items', jsonb_build_array(jsonb_build_object('item_id', %L, 'cantidad', 1))))) x$q$, pg_temp.id('harina')), 'error');
select pg_temp.probar('Un conteo vacío, no', 'cocina', $q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'cocina', 'items', '[]'::jsonb))) x$q$, 'error');
select pg_temp.probar('Cantidad negativa, no', 'cocina', format($q$select count(*) from (select contar_inventario(jsonb_build_object('area', 'cocina', 'items', jsonb_build_array(jsonb_build_object('item_id', %L, 'cantidad', -1))))) x$q$, pg_temp.id('harina')), 'error');
select pg_temp.probar('Limpieza no ve los conteos de Cocina', 'limpieza', $q$select count(*) from inventario_conteos where area = 'cocina'$q$, 'cero');
select pg_temp.probar('Operaciones sí los ve', 'operaciones', $q$select count(*) from inventario_conteos where area = 'cocina'$q$, 'hay');
select pg_temp.probar('Nadie escribe conteos directo', 'direccion', $q$with x as (insert into inventario_conteos (area) values ('cocina') returning 1) select count(*) from x$q$, 'error');

-- ---------- Costo promedio ----------
-- Queso: 4 kg a $8; llegan 4 kg a $10 → (32 + 40) ÷ 8 = $9.
select pg_temp.probar('Llegan 4 kg de queso a $10', 'cocina', format($q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id', %L, 'tipo', 'entrada', 'cantidad', 4, 'costo_unidad', 10))) x$q$, pg_temp.id('queso')), 'funciona');
select pg_temp.probar('…el costo queda en $9 (promedio), no en $10', 'direccion', $q$select case when pg_temp.costo('queso') = 9 then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…y hay 8 kg', 'direccion', $q$select case when pg_temp.hay('queso') = 8 then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…la entrada guarda lo que costó esa vez ($10)', 'direccion', format($q$select count(*) from inventario_movs where item_id = %L and tipo = 'entrada' and costo_unidad = 10$q$, pg_temp.id('queso')), 'hay');
select pg_temp.probar('Sin costo anterior, toma el nuevo', 'cocina', format($q$select case when x = 2 then 1 else 0 end from (select registrar_inventario(jsonb_build_object('item_id', %L, 'tipo', 'entrada', 'cantidad', 1, 'costo_unidad', 6)) x) s$q$, pg_temp.id('aceite')), 'funciona');
select pg_temp.probar('…aceite a $6', 'direccion', $q$select case when pg_temp.costo('aceite') = 6 then 1 else 0 end$q$, 'hay');
select pg_temp.probar('Usar no cambia el costo', 'cocina', format($q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id', %L, 'tipo', 'uso', 'cantidad', 2))) x$q$, pg_temp.id('queso')), 'funciona');
select pg_temp.probar('…sigue en $9', 'direccion', $q$select case when pg_temp.costo('queso') = 9 then 1 else 0 end$q$, 'hay');

-- ---------- Unidad de compra y ubicación ----------
select pg_temp.probar('La harina se compra por bulto de 20 kg, en la Despensa', 'cocina', format($q$select count(*) from (select editar_item(jsonb_build_object('id', %L, 'unidad_compra', 'Bulto', 'factor_compra', 20, 'ubicacion', 'Despensa'))) x$q$, pg_temp.id('harina')), 'funciona');
select pg_temp.probar('…queda guardado', 'direccion', format($q$select count(*) from inventario_items where id = %L and unidad_compra = 'Bulto' and factor_compra = 20 and ubicacion = 'Despensa'$q$, pg_temp.id('harina')), 'hay');
select pg_temp.probar('Unidad de compra sin cuántas trae, no', 'cocina', format($q$select count(*) from (select editar_item(jsonb_build_object('id', %L, 'unidad_compra', 'Caja'))) x$q$, pg_temp.id('queso')), 'error');
select pg_temp.probar('Quitar la unidad de compra borra también cuántas trae', 'cocina', format($q$select count(*) from (select editar_item(jsonb_build_object('id', %L, 'unidad_compra', ''))) x$q$, pg_temp.id('harina')), 'funciona');
select pg_temp.probar('…sin bulto ni factor', 'direccion', format($q$select count(*) from inventario_items where id = %L and (unidad_compra is not null or factor_compra is not null)$q$, pg_temp.id('harina')), 'cero');
select pg_temp.probar('Crear un artículo con ubicación y unidad de compra', 'cocina', $q$select count(*) from (select crear_item(jsonb_build_object('area', 'cocina', 'nombre', 'Arroz prueba50', 'unidad', 'kg', 'ubicacion', 'Despensa', 'unidad_compra', 'Saco', 'factor_compra', 10))) x$q$, 'funciona');
select pg_temp.probar('Factor cero, no', 'cocina', format($q$select count(*) from (select editar_item(jsonb_build_object('id', %L, 'unidad_compra', 'Caja', 'factor_compra', 0))) x$q$, pg_temp.id('queso')), 'error');
select pg_temp.probar('Limpieza no edita artículos de Cocina', 'limpieza', format($q$select count(*) from (select editar_item(jsonb_build_object('id', %L, 'ubicacion', 'Cava'))) x$q$, pg_temp.id('queso')), 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0050: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
