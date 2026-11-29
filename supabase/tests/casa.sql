-- =====================================================================
--  Casa Maracuyá · Pruebas de La casa (migración 0028)
--
--  Qué prueba: que cada quien ponga el estado de las habitaciones que le
--  toca (Revisada solo Calidad, Operaciones y Dirección, y solo si está
--  lista), que no se puedan cambiar por fuera de la función, y que quede
--  quién y cuándo, también en lo de afuera.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0028, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0028».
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
  foreach r in array array['direccion','admin','recepcion','cocina','limpieza','calidad','mantenimiento'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0028-' || r || '@prueba.invalid' from usuarios where rol = r;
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


-- Usa la primera habitación, se llame como se llame.
create temp table hab as select id from habitaciones order by orden, id limit 1;
grant select on hab to authenticated;
update habitaciones set estado = 'sucia' where id = (select id from hab);
update exteriores set al_dia = false;

select pg_temp.probar('Limpieza empieza a limpiar', 'limpieza', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'limpiando')) x$q$, 'funciona');
select pg_temp.probar('…y queda a su nombre, con la hora', 'direccion', $q$select count(*) from habitaciones where id = (select id from hab) and estado = 'limpiando' and cambiado_por = (select id from usuarios where rol = 'limpieza') and cambiado_en > now() - interval '1 minute'$q$, 'hay');
select pg_temp.probar('Limpieza no puede marcar «Revisada»', 'limpieza', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'revisada')) x$q$, 'error');
select pg_temp.probar('Calidad no revisa una habitación que no está lista', 'calidad', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'revisada')) x$q$, 'error');
select pg_temp.probar('Limpieza la deja lista', 'limpieza', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'lista')) x$q$, 'funciona');
select pg_temp.probar('Calidad la revisa', 'calidad', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'revisada')) x$q$, 'funciona');
select pg_temp.probar('…y queda a nombre de Calidad', 'direccion', $q$select count(*) from habitaciones where id = (select id from hab) and estado = 'revisada' and cambiado_por = (select id from usuarios where rol = 'calidad')$q$, 'hay');
select pg_temp.probar('Limpieza puede devolverla a sucia si se equivocaron', 'limpieza', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'sucia')) x$q$, 'funciona');
select pg_temp.probar('Cocina no cambia habitaciones', 'cocina', $q$select count(*) from (select fijar_estado_habitacion((select id from hab), 'lista')) x$q$, 'error');
select pg_temp.probar('Nadie la cambia por fuera de la función', 'limpieza', $q$with x as (update habitaciones set estado = 'revisada' where id = (select id from hab) returning 1) select count(*) from x$q$, 'cero');
select pg_temp.probar('Mantenimiento marca la piscina al día', 'mantenimiento', $q$with x as (update exteriores set al_dia = true where id = (select id from exteriores order by orden limit 1) returning 1) select count(*) from x$q$, 'hay');
select pg_temp.probar('…y queda a su nombre', 'direccion', $q$select count(*) from exteriores where al_dia and cambiado_por = (select id from usuarios where rol = 'mantenimiento') and cambiado_en > now() - interval '1 minute'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0028: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
