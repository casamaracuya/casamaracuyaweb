-- =====================================================================
--  Casa Maracuyá · Pruebas del inventario por área (migración 0039)
--
--  Qué prueba: que cada área ve y lleva solo su inventario, que la cantidad nunca
--  baja de 0, que los daños piden nota, que el uso con huéspedes queda en su estadía,
--  y que una compra en Gastos suma al inventario con su costo.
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
    insert into auth.users (id, email) select id, 'prueba0039-' || r || '@prueba.invalid' from usuarios where rol = r;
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




insert into tasas (fecha, eur, usd, fuente) values (current_date, 1015.21, 948.46, 'prueba') on conflict (fecha) do update set usd = 948.46;
create temp table ids (k text primary key, v text);
grant all on ids to authenticated;
create function pg_temp.foto(r text) returns text language sql as $$ select (select id from usuarios where rol = r)::text || '/prueba.jpg' $$;
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
grant execute on function pg_temp.foto(text), pg_temp.id(text) to authenticated;

-- ---------- Artículos ----------
select pg_temp.probar('Cocina crea harina en su inventario', 'cocina', $q$with c as (select crear_item('{"area":"cocina","nombre":"Harina PAN","tipo":"consumible","unidad":"kg","cantidad":3,"minimo":4}') v) insert into ids select 'harina', v from c returning 1$q$, 'hay');
select pg_temp.probar('Cocina no crea en el de Housekeeping', 'cocina', $q$select count(*) from (select crear_item('{"area":"limpieza","nombre":"Cloro","tipo":"consumible"}')) x$q$, 'error');
select pg_temp.probar('Housekeeping crea toallas (equipo)', 'limpieza', $q$with c as (select crear_item('{"area":"limpieza","nombre":"Toallas blancas","tipo":"equipo","cantidad":20,"ideal":20}') v) insert into ids select 'toallas', v from c returning 1$q$, 'hay');
select pg_temp.probar('No se repite el nombre en el mismo inventario', 'cocina', $q$select count(*) from (select crear_item('{"area":"cocina","nombre":"harina pan","tipo":"consumible"}')) x$q$, 'error');
select pg_temp.probar('Operaciones crea en cualquier inventario', 'operaciones', $q$with c as (select crear_item('{"area":"mantenimiento","nombre":"Cloro de piscina","tipo":"consumible","unidad":"kg","minimo":5}') v) insert into ids select 'piscina', v from c returning 1$q$, 'hay');
select pg_temp.probar('Recepción no lleva inventario', 'recepcion', $q$select count(*) from (select crear_item('{"area":"cocina","nombre":"Café","tipo":"consumible"}')) x$q$, 'error');

-- ---------- Quién ve qué ----------
select pg_temp.probar('Cocina ve solo su inventario (1)', 'cocina', $q$select case when count(*) = 1 then 1 else 0 end from inventario_items$q$, 'hay');
select pg_temp.probar('Housekeeping no ve la cocina', 'limpieza', $q$select count(*) from inventario_items where area = 'cocina'$q$, 'cero');
select pg_temp.probar('Dirección ve todos (3)', 'direccion', $q$select case when count(*) = 3 then 1 else 0 end from inventario_items$q$, 'hay');
select pg_temp.probar('Recepción no ve nada', 'recepcion', $q$select count(*) from inventario_items$q$, 'cero');

-- ---------- Usé · Llegó · Contar · Daño ----------
select pg_temp.probar('Cocina usa 1 kg de harina', 'cocina', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('harina'),'tipo','uso','cantidad',1))) x$q$, 'hay');
select pg_temp.probar('…quedan 2 kg', 'direccion', $q$select count(*) from inventario_items where id = pg_temp.id('harina')::uuid and cantidad = 2$q$, 'hay');
select pg_temp.probar('No se puede usar más de lo que hay', 'cocina', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('harina'),'tipo','uso','cantidad',5))) x$q$, 'error');
select pg_temp.probar('Housekeeping no toca la harina', 'limpieza', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('harina'),'tipo','uso','cantidad',1))) x$q$, 'error');
select pg_temp.probar('Un daño sin nota no se guarda', 'limpieza', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('toallas'),'tipo','dano','cantidad',1))) x$q$, 'error');
select pg_temp.probar('Faltan 2 toallas, con nota', 'limpieza', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('toallas'),'tipo','perdida','cantidad',2,'nota','No aparecieron al recoger'))) x$q$, 'hay');
select pg_temp.probar('Un conteo pone lo que hay de verdad', 'limpieza', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('toallas'),'tipo','conteo','cantidad',17))) x$q$, 'hay');
select pg_temp.probar('…y anota la diferencia (−1)', 'direccion', $q$select count(*) from inventario_movs where item_id = pg_temp.id('toallas')::uuid and tipo = 'conteo' and cantidad = -1 and cantidad_antes = 18$q$, 'hay');
select pg_temp.probar('Nadie edita el historial', 'direccion', $q$with u as (update inventario_movs set cantidad = 0 returning 1) select count(*) from u$q$, 'error');
select pg_temp.probar('Nadie cambia la cantidad directo', 'admin', $q$with u as (update inventario_items set cantidad = 99 returning 1) select count(*) from u$q$, 'error');
select pg_temp.probar('Cocina cambia el mínimo de su harina', 'cocina', $q$select count(*) from (select editar_item(jsonb_build_object('id',pg_temp.id('harina'),'minimo',3))) x$q$, 'funciona');

-- ---------- Uso con huéspedes en la casa ----------
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000039', 'Prueba 0039', '+58 400 000 0039');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal)
  values ('00000000-0000-0000-0000-000000003939', '00000000-0000-0000-0000-000000000039', 'esencial', 4, date '2099-03-01', date '2099-03-03', 'casa', 'WhatsApp');
select pg_temp.probar('Uso con huéspedes en casa', 'cocina', $q$select count(*) from (select registrar_inventario(jsonb_build_object('item_id',pg_temp.id('harina'),'tipo','uso','cantidad',1))) x$q$, 'hay');
select pg_temp.probar('…queda ligado a su estadía', 'direccion', $q$select count(*) from inventario_movs where item_id = pg_temp.id('harina')::uuid and tipo = 'uso' and reserva_id = '00000000-0000-0000-0000-000000003939'$q$, 'hay');

-- ---------- Compra en Gastos que suma al inventario ----------
select pg_temp.probar('Dirección crea la cuenta y la caja', 'direccion', $q$with a as (select crear_caja('Zelle 39','USD','casa',null,null) v), b as (select crear_caja('','USD','empleado',(select id from usuarios where rol='operaciones'),null) v)
  insert into ids select 'zelle', v from a union all select 'rob', v from b returning 1$q$, 'hay');
select pg_temp.probar('Le asigna $100', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('rob'),'monto',100,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('Operaciones compra 5 kg de harina y 10 kg de cloro', 'operaciones', $q$select count(*) from (select registrar_compra(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',60,'categoria','comida','concepto','Mercado','comprobante_path',pg_temp.foto('operaciones'),
  'items', jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('harina'),'cantidad',5,'costo',10), jsonb_build_object('item_id',pg_temp.id('piscina'),'cantidad',10,'costo',50))))) x$q$, 'hay');
select pg_temp.probar('…la harina subió a 6 kg a $2 el kg', 'direccion', $q$select count(*) from inventario_items where id = pg_temp.id('harina')::uuid and cantidad = 6 and costo_unidad = 2$q$, 'hay');
select pg_temp.probar('…cada entrada apunta a su gasto', 'direccion', $q$select case when count(*) = 2 then 1 else 0 end from inventario_movs m join movimientos g on g.id = m.movimiento_id where g.concepto = 'Mercado'$q$, 'hay');
select pg_temp.probar('Cocina no hace compras sin caja', 'cocina', $q$select count(*) from (select registrar_compra(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',5,'categoria','comida','comprobante_path',pg_temp.foto('cocina'),'items',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('harina'),'cantidad',1))))) x$q$, 'error');
select pg_temp.probar('Si un artículo falla, no queda ni el gasto', 'operaciones', $q$select count(*) from (select registrar_compra(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',5,'categoria','comida','concepto','Falla','comprobante_path',pg_temp.foto('operaciones'),'items',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('harina'),'cantidad',0))))) x$q$, 'error');
select pg_temp.probar('…el gasto fallido no se guardó', 'direccion', $q$select count(*) from movimientos where concepto = 'Falla'$q$, 'cero');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'inventario_movs'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0039: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
