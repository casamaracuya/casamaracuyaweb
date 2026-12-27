-- =====================================================================
--  Casa Maracuyá · Pruebas de las compras cuando dos estadías se cruzan (migración 0049)
--
--  Qué prueba: que el inventario se reparte por orden de llegada entre las estadías con menú
--  aprobado (dos grupos seguidos no «ven» los mismos kilos), sin importar qué menú se aprueba
--  primero; que lo servido no se cuenta dos veces; que lo comprado no se toca; y que las
--  estadías canceladas o apartadas no se llevan compras.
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
    insert into auth.users (id, email) select id, 'prueba0049-' || r || '@prueba.invalid' from usuarios where rol = r;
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
-- Ana sale el 13 y Luis llega el 13 (2099, para no chocar con reservas reales). Cada uno: 4 personas,
-- un ceviche que lleva 2 kg de pescado para 4. En el inventario hay 2 kg.
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000049', 'Huésped Cruce', '+58 400 000 0049');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal) values
  ('00000000-0000-0000-0000-000000004901', '00000000-0000-0000-0000-000000000049', 'plena', 4, date '2099-09-10', date '2099-09-13', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004902', '00000000-0000-0000-0000-000000000049', 'plena', 4, date '2099-09-13', date '2099-09-16', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004903', '00000000-0000-0000-0000-000000000049', 'plena', 4, date '2099-09-20', date '2099-09-22', 'pre', 'WhatsApp');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('pescado', gen_random_uuid()), ('ceviche', gen_random_uuid());
insert into inventario_items (id, area, nombre, tipo, unidad, cantidad) values ((select v from ids where k = 'pescado'), 'cocina', 'Pescado cruce', 'consumible', 'kg', 2);
insert into recetas (id, nombre, comida, ingredientes) values ((select v from ids where k = 'ceviche'), 'Ceviche cruce', 'almuerzo',
  jsonb_build_array(jsonb_build_object('nombre', 'Pescado cruce', 'cantidad', 2, 'unidad', 'kg', 'item_id', (select v from ids where k = 'pescado'))));
insert into menu_plan (reserva_id, fecha, comida, receta_id) values
  ('00000000-0000-0000-0000-000000004901', date '2099-09-11', 'almuerzo', (select v from ids where k = 'ceviche')),
  ('00000000-0000-0000-0000-000000004902', date '2099-09-14', 'almuerzo', (select v from ids where k = 'ceviche')),
  ('00000000-0000-0000-0000-000000004903', date '2099-09-21', 'almuerzo', (select v from ids where k = 'ceviche'));
insert into menus (reserva_id, estado) values ('00000000-0000-0000-0000-000000004901', 'por_aprobar'), ('00000000-0000-0000-0000-000000004902', 'por_aprobar'), ('00000000-0000-0000-0000-000000004903', 'por_aprobar');
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
create function pg_temp.pide(r text) returns numeric language sql as $$ select coalesce(sum(cantidad), 0) from compras where reserva_id = r::uuid and auto and not hecho and item_id = (select v from ids where k = 'pescado') $$;
grant execute on function pg_temp.pide(text) to authenticated, anon;
\set A '''00000000-0000-0000-0000-000000004901'''
\set B '''00000000-0000-0000-0000-000000004902'''
\set C '''00000000-0000-0000-0000-000000004903'''

-- ---------- El reparto, sin importar el orden en que se aprueba ----------
select pg_temp.probar('Dirección aprueba primero el menú de Luis (el segundo)', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :B), 'funciona');
select pg_temp.probar('…solo, Luis tiene los 2 kg: no pide pescado', 'direccion', format($q$select pg_temp.pide(%L)$q$, :B), 'cero');
select pg_temp.probar('Luego aprueba el de Ana (llega antes)', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :A), 'funciona');
select pg_temp.probar('…Ana se lleva los 2 kg: no pide', 'direccion', format($q$select pg_temp.pide(%L)$q$, :A), 'cero');
select pg_temp.probar('…y a Luis le toca comprar 2 kg', 'direccion', format($q$select case when pg_temp.pide(%L) = 2 then 1 else 0 end$q$, :B), 'hay');
select pg_temp.probar('En total se piden 2 kg, no 0', 'direccion', format($q$select case when pg_temp.pide(%L) + pg_temp.pide(%L) = 2 then 1 else 0 end$q$, :A, :B), 'hay');
select pg_temp.probar('Cocina ve la compra de Luis', 'cocina', format($q$select count(*) from compras where reserva_id = %L and auto$q$, :B), 'hay');
select pg_temp.probar('Nadie llama al recálculo a mano', 'direccion', $q$select compras_todas()$q$, 'error');

-- ---------- Lo servido no se cuenta dos veces ----------
-- Ana almuerza: el plato queda servido y los 2 kg salen del inventario.
update menu_plan set servido_en = now() where reserva_id = '00000000-0000-0000-0000-000000004901';
update inventario_items set cantidad = 0 where id = (select v from ids where k = 'pescado');
select compras_todas();
select pg_temp.probar('Después de servir a Ana, Luis sigue pidiendo 2 kg (no 4)', 'direccion', format($q$select case when pg_temp.pide(%L) = 2 then 1 else 0 end$q$, :B), 'hay');
select pg_temp.probar('…y Ana no pide nada', 'direccion', format($q$select pg_temp.pide(%L)$q$, :A), 'cero');

-- ---------- Lo comprado no se toca ----------
update compras set hecho = true where reserva_id = '00000000-0000-0000-0000-000000004902' and auto;
update inventario_items set cantidad = 2 where id = (select v from ids where k = 'pescado');  -- lo comprado entró al inventario
select compras_todas();
select pg_temp.probar('La compra marcada sigue en la lista', 'direccion', format($q$select count(*) from compras where reserva_id = %L and auto and hecho$q$, :B), 'hay');
select pg_temp.probar('…y con el pescado ya en el inventario, no se pide otra vez', 'direccion', format($q$select pg_temp.pide(%L)$q$, :B), 'cero');

-- ---------- Apartadas y canceladas ----------
update menus set estado = 'por_aprobar' where reserva_id = '00000000-0000-0000-0000-000000004903';
select pg_temp.probar('Dirección aprueba el menú de una estadía apartada', 'direccion', format($q$select count(*) from (select aprobar_menu(%L)) x$q$, :C), 'funciona');
select pg_temp.probar('…apartada sin pagar: no se le compra', 'direccion', format($q$select count(*) from compras where reserva_id = %L and auto$q$, :C), 'cero');
update inventario_items set cantidad = 0 where id = (select v from ids where k = 'pescado');
select compras_todas();
select pg_temp.probar('Sin pescado, Luis vuelve a pedir', 'direccion', format($q$select case when pg_temp.pide(%L) = 2 then 1 else 0 end$q$, :B), 'hay');
update reservas set estado = 'cancelada' where id = '00000000-0000-0000-0000-000000004902';
select compras_todas();
select pg_temp.probar('Luis cancela: su compra pendiente sale de la lista', 'direccion', format($q$select pg_temp.pide(%L)$q$, :B), 'cero');
select pg_temp.probar('…lo que ya se compró para él se queda', 'direccion', format($q$select count(*) from compras where reserva_id = %L and auto and hecho$q$, :B), 'hay');

-- ---------- Con inventario de sobra ----------
update reservas set estado = 'confirmada' where id = '00000000-0000-0000-0000-000000004902';
update inventario_items set cantidad = 100 where id = (select v from ids where k = 'pescado');
select compras_todas();
select pg_temp.probar('Con 100 kg en el inventario nadie pide pescado', 'direccion', format($q$select case when pg_temp.pide(%L) + pg_temp.pide(%L) + pg_temp.pide(%L) = 0 then 1 else 0 end$q$, :A, :B, :C), 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0049: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
