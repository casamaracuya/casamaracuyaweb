-- =====================================================================
--  Casa Maracuyá · Pruebas de compras e inventario desde el menú (migración 0042)
--
--  Qué prueba: que los ingredientes se unen solo al inventario de cocina, que al aprobar
--  un menú lo que falta va solo a Compras (escalado por personas y restando lo que hay),
--  que al reaprobar se recalcula sin tocar lo ya comprado, y que «Servido» baja el
--  inventario una sola vez, ligado a la estadía.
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
    insert into auth.users (id, email) select id, 'prueba0042-' || r || '@prueba.invalid' from usuarios where rol = r;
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
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000042', 'Huésped Compras', '+58 400 000 0042');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal) values
  ('00000000-0000-0000-0000-000000004201', '00000000-0000-0000-0000-000000000042', 'plena', 6, date '2099-08-01', date '2099-08-03', 'confirmada', 'WhatsApp');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('pescado', gen_random_uuid()), ('cloro', gen_random_uuid()), ('ceviche', gen_random_uuid());
insert into inventario_items (id, area, nombre, tipo, unidad, cantidad) values
  ((select v from ids where k = 'pescado'), 'cocina', 'Pescado prueba', 'consumible', 'kg', 0.2),
  ((select v from ids where k = 'cloro'), 'limpieza', 'Cloro prueba', 'consumible', 'litro', 5);
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
\set R '''00000000-0000-0000-0000-000000004201'''

-- ---------- Ingredientes unidos al inventario ----------
select pg_temp.probar('No se une a otro inventario', 'cocina', $q$select count(*) from (select guardar_receta(jsonb_build_object('nombre','Raro','comida','almuerzo','ingredientes',jsonb_build_array(jsonb_build_object('item_id',pg_temp.id('cloro'),'cantidad',1))))) x$q$, 'error');
select pg_temp.probar('Cocina une un ingrediente', 'cocina', $q$select count(*) from (select guardar_receta(jsonb_build_object('nombre','Ceviche compras','comida','almuerzo','alergenos',jsonb_build_array('pescado'),'ingredientes',jsonb_build_array(
  jsonb_build_object('item_id',pg_temp.id('pescado'),'cantidad',0.5,'unidad','g'), jsonb_build_object('nombre','Limón','cantidad',8,'unidad','unidad'))))) x$q$, 'hay');
select pg_temp.probar('…queda en la unidad del inventario', 'cocina', $q$select count(*) from recetas r, jsonb_array_elements(r.ingredientes) e where r.nombre = 'Ceviche compras' and e->>'unidad' = 'kg' and e->>'nombre' = 'Pescado prueba'$q$, 'hay');
update ids set v = (select id from recetas where nombre = 'Ceviche compras') where k = 'ceviche';

-- ---------- Al aprobar, lo que falta va a Compras ----------
select pg_temp.probar('Cocina pone el plato', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'receta_id', pg_temp.id('ceviche')))) x$q$, :R), 'funciona');
select pg_temp.probar('Cocina envía', 'cocina', format($q$select count(*) from (select enviar_menu(%L)) x$q$, :R), 'funciona');
select pg_temp.probar('Dirección aprueba', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R), 'funciona');
select pg_temp.probar('Pescado: 6 personas son 0,75 kg y hay 0,2: faltan 0,55', 'cocina', format($q$select count(*) from compras where reserva_id = %L and auto and cantidad = 0.55 and texto = 'Pescado prueba: 0,55 kg'$q$, :R), 'hay');
select pg_temp.probar('Limón sin inventario: 12', 'cocina', format($q$select count(*) from compras where reserva_id = %L and auto and cantidad = 12 and item_id is null$q$, :R), 'hay');
select pg_temp.probar('Nadie escribe compras automáticas a mano', 'cocina', $q$with x as (insert into compras (texto, auto) values ('X', true) returning 1) select count(*) from x$q$, 'error');
select pg_temp.probar('La lista a mano sigue funcionando', 'cocina', $q$with x as (insert into compras (texto) values ('Hielo') returning 1) select count(*) from x$q$, 'hay');
select pg_temp.probar('Marcar comprado sigue funcionando', 'cocina', format($q$with x as (update compras set hecho = true where reserva_id = %L and item_id is null returning 1) select count(*) from x$q$, :R), 'hay');
select pg_temp.probar('Cocina cambia la nota (vuelve a por aprobar)', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'receta_id', pg_temp.id('ceviche'), 'nota', 'poco picante'))) x$q$, :R), 'funciona');
select pg_temp.probar('Dirección reaprueba', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :R), 'funciona');
select pg_temp.probar('…el limón comprado no se repite', 'cocina', format($q$select count(*) - 1 from compras where reserva_id = %L and item_id is null$q$, :R), 'cero');
select pg_temp.probar('…y sigue marcado comprado', 'cocina', format($q$select count(*) from compras where reserva_id = %L and item_id is null and hecho$q$, :R), 'hay');
select pg_temp.probar('…una sola fila del pescado', 'cocina', format($q$select count(*) - 1 from compras where reserva_id = %L and item_id is not null$q$, :R), 'cero');

-- ---------- Servido ----------
select pg_temp.probar('Recepción no marca servido', 'recepcion', format($q$select servir_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'usos', '[]'::jsonb))$q$, :R), 'error');
select pg_temp.probar('Sin plato no se sirve', 'cocina', format($q$select servir_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'cena', 'usos', '[]'::jsonb))$q$, :R), 'error');
select pg_temp.probar('No baja de otro inventario', 'cocina', format($q$select servir_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'usos', jsonb_build_array(jsonb_build_object('item_id', pg_temp.id('cloro'), 'cantidad', 1))))$q$, :R), 'error');
select pg_temp.probar('Cocina marca servido', 'cocina', format($q$select servir_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'usos', jsonb_build_array(jsonb_build_object('item_id', pg_temp.id('pescado'), 'cantidad', 0.75))))$q$, :R), 'hay');
select pg_temp.probar('…sale lo que había, sin quedar negativo', 'cocina', $q$select count(*) from inventario_items where nombre = 'Pescado prueba' and cantidad = 0$q$, 'hay');
select pg_temp.probar('…ligado a la estadía', 'cocina', format($q$select count(*) from inventario_movs m join inventario_items i on i.id = m.item_id where i.nombre = 'Pescado prueba' and m.tipo = 'uso' and m.reserva_id = %L$q$, :R), 'hay');
select pg_temp.probar('No se sirve dos veces', 'cocina', format($q$select servir_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'usos', '[]'::jsonb))$q$, :R), 'error');
select pg_temp.probar('Lo servido ya no se cambia', 'cocina', format($q$select count(*) from (select poner_plato(jsonb_build_object('reserva_id', %L, 'fecha', '2099-08-02', 'comida', 'almuerzo', 'receta_id', ''))) x$q$, :R), 'error');
select pg_temp.probar('Nadie marca servido directo', 'cocina', format($q$with x as (update menu_plan set servido_en = now() where reserva_id = %L returning 1) select count(*) from x$q$, :R), 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0042: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
