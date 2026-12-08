-- =====================================================================
--  Casa Maracuyá · Pruebas de la cotización en la web (migraciones 0031 y 0032)
--
--  Qué prueba: que guardar una cotización devuelva su id; que cualquiera con
--  el enlace (id) vea solo esa cotización; que con un id inventado no se vea
--  nada; y que la tabla de cotizaciones siga cerrada para quien no es del equipo.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0032, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0032».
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
    insert into auth.users (id, email) select id, 'prueba0032-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() x;
grant select on ids to authenticated, anon;
create temp table guardada (r jsonb);
grant all on guardada to authenticated, anon;

-- ---------- Guardar devuelve el id ----------
select pg_temp.probar('Recepción guarda una cotización', 'recepcion',
  $q$with g as (insert into guardada select guardar_cotizacion('{"nombre":"Prueba 0031","llegada":"2099-02-10","salida":"2099-02-12","noches":2,"personas":6,"totales":{"plena":300},"detalle":[{"noche":"a","plena":150},{"noche":"b","plena":150}]}'::jsonb) returning 1) select count(*) from g$q$, 'hay');
select pg_temp.probar('…y trae su id', 'recepcion', $q$select count(*) from guardada where (r->>'id') ~ '^[0-9a-f-]{36}$'$q$, 'hay');

-- ---------- La página pública ----------
select pg_temp.probar('Sin sesión se ve con el enlace', 'anon', $q$select count(*) from guardada where cotizacion_publica((r->>'id')::uuid)->>'nombre' = 'Prueba 0031'$q$, 'hay');
select pg_temp.probar('…con el código COT- y el total', 'anon', $q$select count(*) from guardada where cotizacion_publica((r->>'id')::uuid)->>'codigo' = r->>'codigo' and (cotizacion_publica((r->>'id')::uuid)->'totales'->>'plena')::numeric = 300$q$, 'hay');
select pg_temp.probar('…y no trae datos del equipo', 'anon', $q$select count(*) from guardada where cotizacion_publica((r->>'id')::uuid) ? 'creado_por' or cotizacion_publica((r->>'id')::uuid) ? 'reserva_id'$q$, 'cero');
select pg_temp.probar('Un id inventado no muestra nada', 'anon', $q$select count(*) from ids where cotizacion_publica(x) is not null$q$, 'cero');
select pg_temp.probar('La tabla sigue cerrada sin sesión', 'anon', 'select count(*) from cotizaciones', 'cero');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0032: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
