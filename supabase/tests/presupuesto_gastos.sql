-- =====================================================================
--  Casa Maracuyá · Pruebas del presupuesto mensual (migración 0045)
--
--  Qué prueba: que solo Dirección y Administración ven y cambian el presupuesto; que el aviso
--  al anotar un gasto suma las subcategorías, dice bien / cerca / se pasa, y solo a los jefes
--  les da cifras; y que el presupuesto de un mes manda sobre el general.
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
    insert into auth.users (id, email) select id, 'prueba0045-' || r || '@prueba.invalid' from usuarios where rol = r;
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
-- Movimientos en 2099 para no mezclarse con gastos reales. Comida tiene una subcategoría «Pescadería».
insert into categorias_gasto (clave, nombre, padre, orden) values ('pescaderia_prueba45', 'Pescadería prueba', 'comida', 99) on conflict do nothing;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('caja', gen_random_uuid());
insert into cajas (id, nombre, moneda, tipo) values ((select v from ids where k = 'caja'), 'Caja prueba 45', 'USD', 'casa');
insert into movimientos (tipo, fecha, caja_origen, monto, monto_usd, categoria, concepto, comprobante_path) values
  ('gasto', date '2099-03-05', (select v from ids where k = 'caja'), 500, 500, 'comida', 'Mercado', 'x/prueba45-1'),
  ('gasto', date '2099-03-09', (select v from ids where k = 'caja'), 150, 150, 'pescaderia_prueba45', 'Pescado', 'x/prueba45-2'),
  ('gasto', date '2099-04-02', (select v from ids where k = 'caja'), 900, 900, 'comida', 'Otro mes', 'x/prueba45-3');

-- ---------- Quién lo maneja ----------
select pg_temp.probar('Dirección pone Comida en $800 para todos los meses', 'direccion', $q$select count(*) from (select guardar_presupuesto('comida', 800, null)) x$q$, 'funciona');
select pg_temp.probar('Administración también puede', 'admin', $q$select count(*) from (select guardar_presupuesto('limpieza', 200, null)) x$q$, 'funciona');
select pg_temp.probar('Recepción no lo cambia', 'recepcion', $q$select count(*) from (select guardar_presupuesto('comida', 5, null)) x$q$, 'error');
select pg_temp.probar('Cocina no lo cambia', 'cocina', $q$select count(*) from (select guardar_presupuesto('comida', 5, null)) x$q$, 'error');
select pg_temp.probar('Recepción no lo ve', 'recepcion', $q$select count(*) from presupuestos$q$, 'cero');
select pg_temp.probar('Cocina no lo ve', 'cocina', $q$select count(*) from presupuestos$q$, 'cero');
select pg_temp.probar('Sin sesión no se ve', 'anon', $q$select count(*) from presupuestos$q$, 'cero');
select pg_temp.probar('Dirección lo ve', 'direccion', $q$select count(*) from presupuestos$q$, 'hay');
select pg_temp.probar('Nadie escribe directo', 'direccion', $q$with x as (insert into presupuestos (categoria, monto_usd) values ('otros', 10) returning 1) select count(*) from x$q$, 'error');
select pg_temp.probar('Categoría que no existe, no', 'direccion', $q$select count(*) from (select guardar_presupuesto('no_existe', 10, null)) x$q$, 'error');
select pg_temp.probar('Una subcategoría no lleva presupuesto propio', 'direccion', $q$select count(*) from (select guardar_presupuesto('pescaderia_prueba45', 10, null)) x$q$, 'error');
select pg_temp.probar('Monto cero, no', 'direccion', $q$select count(*) from (select guardar_presupuesto('comida', 0, null)) x$q$, 'error');
select pg_temp.probar('Volver a guardar cambia el monto, no duplica', 'direccion', $q$select count(*) - 1 from (select guardar_presupuesto('comida', 800, null)) x, presupuestos p where p.categoria = 'comida' and p.mes is null$q$, 'cero');

-- ---------- El aviso al anotar un gasto ----------
select pg_temp.probar('Marzo: 650 de 800 (subcategoría incluida) + 10 = 82 %: cerca', 'direccion', $q$select count(*) from (select presupuesto_aviso('comida', 10, date '2099-03-20') j) s where j->>'estado' = 'cerca' and (j->>'gastado')::numeric = 650$q$, 'hay');
select pg_temp.probar('Con 200 más se pasa por 50', 'direccion', $q$select count(*) from (select presupuesto_aviso('pescaderia_prueba45', 200, date '2099-03-20') j) s where j->>'estado' = 'pasa' and (j->>'exceso')::numeric = 50$q$, 'hay');
select pg_temp.probar('Quien no es jefe sabe que se pasa…', 'recepcion', $q$select count(*) from (select presupuesto_aviso('comida', 200, date '2099-03-20') j) s where j->>'estado' = 'pasa'$q$, 'hay');
select pg_temp.probar('…pero sin ver cifras', 'recepcion', $q$select count(*) from (select presupuesto_aviso('comida', 200, date '2099-03-20') j) s where j ? 'presupuesto' or j ? 'gastado' or j ? 'exceso'$q$, 'cero');
select pg_temp.probar('Sin presupuesto: no avisa', 'direccion', $q$select count(*) from (select presupuesto_aviso('servicios', 9999, date '2099-03-20') j) s where j->>'estado' = 'sin'$q$, 'hay');
select pg_temp.probar('Sin sesión no pregunta', 'anon', $q$select count(*) from (select presupuesto_aviso('comida', 1, date '2099-03-20') j) s where j is not null$q$, 'error');

-- ---------- Un mes distinto ----------
select pg_temp.probar('Abril más alto: $1.200 solo ese mes', 'direccion', $q$select count(*) from (select guardar_presupuesto('comida', 1200, date '2099-04-15')) x$q$, 'funciona');
select pg_temp.probar('…en abril manda el del mes (900 de 1.200 = 75 %: ok)', 'direccion', $q$select count(*) from (select presupuesto_aviso('comida', 0, date '2099-04-20') j) s where j->>'estado' = 'ok' and (j->>'presupuesto')::numeric = 1200$q$, 'hay');
select pg_temp.probar('…marzo sigue con el general', 'direccion', $q$select count(*) from (select presupuesto_aviso('comida', 0, date '2099-03-20') j) s where (j->>'presupuesto')::numeric = 800$q$, 'hay');
select pg_temp.probar('Quitar el de abril', 'direccion', $q$select count(*) from (select quitar_presupuesto('comida', date '2099-04-01')) x$q$, 'funciona');
select pg_temp.probar('…abril vuelve al general y se pasa', 'direccion', $q$select count(*) from (select presupuesto_aviso('comida', 0, date '2099-04-20') j) s where j->>'estado' = 'pasa' and (j->>'presupuesto')::numeric = 800$q$, 'hay');
select pg_temp.probar('Recepción no quita', 'recepcion', $q$select count(*) from (select quitar_presupuesto('comida', null)) x$q$, 'error');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'presupuestos'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0045: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
