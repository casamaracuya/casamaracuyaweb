-- =====================================================================
--  Casa Maracuyá · Pruebas del flujo de caja (migración 0047)
--
--  Qué prueba: que solo Dirección y Administración ven y cambian el colchón mínimo del flujo
--  de caja, que no se puede poner en cero ni escribir directo, y que se puede quitar.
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
    insert into auth.users (id, email) select id, 'prueba0047-' || r || '@prueba.invalid' from usuarios where rol = r;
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

-- ---------- Quién lo maneja ----------
select pg_temp.probar('Dirección pone un colchón de $2.000', 'direccion', $q$select count(*) from (select guardar_colchon(2000)) x$q$, 'funciona');
select pg_temp.probar('…queda guardado', 'direccion', $q$select count(*) from ajustes_finanzas where colchon_usd = 2000$q$, 'hay');
select pg_temp.probar('Administración también lo cambia', 'admin', $q$select count(*) from (select guardar_colchon(2500)) x$q$, 'funciona');
select pg_temp.probar('…sin duplicar la fila', 'direccion', $q$select count(*) - 1 from ajustes_finanzas$q$, 'cero');
select pg_temp.probar('Recepción no lo cambia', 'recepcion', $q$select count(*) from (select guardar_colchon(10)) x$q$, 'error');
select pg_temp.probar('Cocina no lo cambia', 'cocina', $q$select count(*) from (select guardar_colchon(10)) x$q$, 'error');
select pg_temp.probar('Recepción no lo ve', 'recepcion', $q$select count(*) from ajustes_finanzas$q$, 'cero');
select pg_temp.probar('Cocina no lo ve', 'cocina', $q$select count(*) from ajustes_finanzas$q$, 'cero');
select pg_temp.probar('Sin sesión no se ve', 'anon', $q$select count(*) from ajustes_finanzas$q$, 'cero');
select pg_temp.probar('Sin sesión no lo cambia', 'anon', $q$select count(*) from (select guardar_colchon(10)) x$q$, 'error');
select pg_temp.probar('Nadie escribe directo', 'direccion', $q$with x as (update ajustes_finanzas set colchon_usd = 1 where unico returning 1) select count(*) from x$q$, 'error');
select pg_temp.probar('Nadie agrega otra fila', 'direccion', $q$with x as (insert into ajustes_finanzas (colchon_usd) values (5) returning 1) select count(*) from x$q$, 'error');
select pg_temp.probar('Monto cero, no', 'direccion', $q$select count(*) from (select guardar_colchon(0)) x$q$, 'error');
select pg_temp.probar('Monto negativo, no', 'direccion', $q$select count(*) from (select guardar_colchon(-50)) x$q$, 'error');
select pg_temp.probar('Quitar el colchón (vacío)', 'direccion', $q$select count(*) from (select guardar_colchon(null)) x$q$, 'funciona');
select pg_temp.probar('…queda sin colchón', 'direccion', $q$select count(*) from ajustes_finanzas where colchon_usd is not null$q$, 'cero');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'ajustes_finanzas'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0047: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
