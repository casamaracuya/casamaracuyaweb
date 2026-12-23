-- =====================================================================
--  Casa Maracuyá · Pruebas de gastos, cajas y dinero del equipo (migración 0038)
--
--  Qué prueba: quién crea cajas y categorías, quién registra qué movimiento,
--  que sin comprobante no se guarda, que cada persona ve solo su caja, que nadie
--  edita ni borra, y que los bolívares guardan su equivalente del día.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0038-' || r || '@prueba.invalid' from usuarios where rol = r;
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



-- La tasa del dólar de hoy (para los bolívares).
insert into tasas (fecha, eur, usd, fuente) values (current_date, 1015.21, 948.46, 'prueba') on conflict (fecha) do update set usd = 948.46;
create temp table ids (k text primary key, v text);
grant all on ids to authenticated;
create function pg_temp.foto(r text) returns text language sql as $$ select (select id from usuarios where rol = r)::text || '/prueba.jpg' $$;
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
grant execute on function pg_temp.foto(text), pg_temp.id(text) to authenticated;

-- ---------- Cajas ----------
select pg_temp.probar('Operaciones no crea cajas', 'operaciones', $q$select count(*) from (select crear_caja('Mía','USD','casa',null,null)) x$q$, 'error');
select pg_temp.probar('Dirección crea la cuenta Zelle', 'direccion', $q$with c as (select crear_caja('Zelle prueba','USD','casa',null,'Zelle prueba') v) insert into ids select 'zelle', v from c returning 1$q$, 'hay');
select pg_temp.probar('Dirección crea el banco en bolívares', 'direccion', $q$with c as (select crear_caja('Banco prueba','VES','casa',null,null) v) insert into ids select 'banco', v from c returning 1$q$, 'hay');
select pg_temp.probar('Administración crea la caja de Operaciones en dólares', 'admin', $q$with c as (select crear_caja('', 'USD','empleado',(select id from usuarios where rol='operaciones'),null) v) insert into ids select 'rob', v from c returning 1$q$, 'hay');
select pg_temp.probar('Y en bolívares', 'admin', $q$with c as (select crear_caja('', 'VES','empleado',(select id from usuarios where rol='operaciones'),null) v) insert into ids select 'robbs', v from c returning 1$q$, 'hay');
select pg_temp.probar('No hay dos cajas de la misma persona y moneda', 'admin', $q$select count(*) from (select crear_caja('', 'USD','empleado',(select id from usuarios where rol='operaciones'),null)) x$q$, 'error');

-- ---------- Categorías ----------
select pg_temp.probar('Las categorías de arranque están', 'cocina', $q$select case when count(*) >= 9 then 1 else 0 end from categorias_gasto$q$, 'hay');
select pg_temp.probar('Dirección agrega una categoría', 'direccion', $q$select count(*) from (select crear_categoria('Decoración', null)) x$q$, 'hay');
select pg_temp.probar('Y una subcategoría', 'direccion', $q$select count(*) from (select crear_categoria('Gas', 'servicios')) x$q$, 'hay');
select pg_temp.probar('Operaciones no agrega categorías', 'operaciones', $q$select count(*) from (select crear_categoria('Otra', null)) x$q$, 'error');

-- ---------- Movimientos ----------
select pg_temp.probar('Dirección aporta $1000 a Zelle', 'direccion', format($q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','inyeccion','caja_destino',pg_temp.id('zelle'),'monto',1000,'comprobante_path',pg_temp.foto('direccion')))) x$q$), 'hay');
select pg_temp.probar('Sin comprobante no se guarda', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','inyeccion','caja_destino',pg_temp.id('zelle'),'monto',10,'comprobante_path',''))) x$q$, 'error');
select pg_temp.probar('Con la foto de otra persona no se guarda', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','inyeccion','caja_destino',pg_temp.id('zelle'),'monto',10,'comprobante_path',pg_temp.foto('admin')))) x$q$, 'error');
select pg_temp.probar('Administración asigna $200 a Operaciones', 'admin', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('rob'),'monto',200,'concepto','Caja chica','comprobante_path',pg_temp.foto('admin')))) x$q$, 'hay');
select pg_temp.probar('Operaciones no se asigna dinero', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('rob'),'monto',50,'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'error');
select pg_temp.probar('Operaciones registra un gasto de su caja', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',42.5,'categoria','transporte','concepto','Gasolina','comprobante_path',pg_temp.foto('operaciones'),'verificacion','La factura dice $45'))) x$q$, 'hay');
select pg_temp.probar('…y queda la nota de la IA', 'direccion', $q$select count(*) from movimientos where concepto = 'Gasolina' and verificacion = 'La factura dice $45'$q$, 'hay');
select pg_temp.probar('Un gasto sin categoría no se guarda', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',5,'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'error');
select pg_temp.probar('Operaciones no gasta de una cuenta de la casa', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('zelle'),'monto',5,'categoria','otros','comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'error');
select pg_temp.probar('Cocina (sin caja) no registra gastos', 'cocina', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('rob'),'monto',5,'categoria','otros','comprobante_path',pg_temp.foto('cocina')))) x$q$, 'error');
select pg_temp.probar('Operaciones devuelve $20 a la casa', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','devolucion','caja_origen',pg_temp.id('rob'),'caja_destino',pg_temp.id('zelle'),'monto',20,'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'hay');
select pg_temp.probar('Dirección cambia $100 a bolívares', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','cambio','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('banco'),'monto',100,'monto_destino',94846,'tasa',948.46,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('Un cambio sin lo recibido no se guarda', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','cambio','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('banco'),'monto',100,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'error');
select pg_temp.probar('Asignar bolívares a Operaciones', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('banco'),'caja_destino',pg_temp.id('robbs'),'monto',50000,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('Gasto en bolívares', 'operaciones', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','gasto','caja_origen',pg_temp.id('robbs'),'monto',9484.6,'categoria','limpieza','concepto','Cloro','comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'hay');
select pg_temp.probar('…se guarda en bolívares y vale $10 ese día', 'direccion', $q$select count(*) from movimientos where concepto = 'Cloro' and monto = 9484.6 and monto_usd = 10 and tasa = 948.46$q$, 'hay');
select pg_temp.probar('Asignar dólares a una caja de bolívares no se puede', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('robbs'),'monto',5,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'error');

-- ---------- Quién ve qué ----------
select pg_temp.probar('Operaciones ve sus 2 cajas y las 2 cuentas de la casa', 'operaciones', $q$select case when count(*) = 4 and count(*) filter (where tipo = 'empleado') = 2 then 1 else 0 end from cajas$q$, 'hay');
select pg_temp.probar('Operaciones ve solo lo que toca sus cajas (5)', 'operaciones', $q$select case when count(*) = 5 then 1 else 0 end from movimientos$q$, 'hay');
select pg_temp.probar('Cocina no ve cajas', 'cocina', $q$select count(*) from cajas$q$, 'cero');
select pg_temp.probar('Cocina no ve movimientos', 'cocina', $q$select count(*) from movimientos$q$, 'cero');
select pg_temp.probar('Dirección ve todos (7)', 'direccion', $q$select case when count(*) = 7 then 1 else 0 end from movimientos$q$, 'hay');

-- ---------- Nadie edita ni borra ----------
select pg_temp.probar('Dirección no edita un movimiento', 'direccion', $q$with u as (update movimientos set monto = 1 returning 1) select count(*) from u$q$, 'error');
select pg_temp.probar('Dirección no borra un movimiento', 'direccion', $q$with u as (delete from movimientos returning 1) select count(*) from u$q$, 'error');
select pg_temp.probar('Nadie inserta directo', 'admin', $q$with u as (insert into movimientos (tipo, caja_destino, monto, comprobante_path) values ('inyeccion', pg_temp.id('zelle')::uuid, 5, 'x/xxxxxx') returning 1) select count(*) from u$q$, 'error');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'movimientos'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0038: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
