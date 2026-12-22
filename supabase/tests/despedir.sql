-- =====================================================================
--  Casa Maracuyá · Pruebas de despedir y borrar pruebas (migración 0037)
--
--  Qué prueba: que despedir funcione con la protección de Supabase contra UPDATE
--  sin WHERE, y que Dirección borre una prueba en casa pero no una terminada.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0037, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0037».
--  Si dice «0 fallas», todo está bien.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','recepcion','cocina'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0037-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() casa, gen_random_uuid() fin, gen_random_uuid() h;
grant select on ids to authenticated;
insert into huespedes (id, nombre, telefono) select h, 'Prueba 0037', '+58 400 333 0037' from ids;
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal)
  select casa, h, 'esencial'::plan_estadia, 4, date '2099-10-10', date '2099-10-12', 'casa'::estado_reserva, 'WhatsApp' from ids
  union all select fin, h, 'esencial'::plan_estadia, 4, date '2099-11-10', date '2099-11-12', 'casa'::estado_reserva, 'WhatsApp' from ids;

select pg_temp.probar('Recepción despide al grupo (cierra la cuenta)', 'recepcion', $q$select count(*) from (select cambiar_estado((select fin from ids), 'finalizada')) x$q$, 'funciona');
select pg_temp.probar('…la estadía quedó terminada', 'direccion', $q$select count(*) from reservas where id = (select fin from ids) and estado = 'finalizada'$q$, 'hay');
select pg_temp.probar('…y la casa quedó por limpiar', 'direccion', $q$select count(*) from habitaciones where estado <> 'sucia'$q$, 'cero');
select pg_temp.probar('Recepción no borra pruebas', 'recepcion', $q$select count(*) from (select borrar_prueba((select casa from ids))) x$q$, 'error');
select pg_temp.probar('Una estadía terminada no se borra', 'direccion', $q$select count(*) from (select borrar_prueba((select fin from ids))) x$q$, 'error');
select pg_temp.probar('Dirección borra una prueba que quedó «en casa»', 'direccion', $q$select count(*) from (select borrar_prueba((select casa from ids))) x$q$, 'funciona');
select pg_temp.probar('…ya no existe', 'direccion', $q$select count(*) from reservas where id = (select casa from ids)$q$, 'cero');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0037: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
