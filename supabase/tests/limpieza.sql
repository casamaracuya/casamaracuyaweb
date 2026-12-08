-- =====================================================================
--  Casa Maracuyá · Pruebas de limpiar solicitudes (migración 0030)
--
--  Qué prueba: que solo Dirección pueda archivar las solicitudes viejas y
--  borrar una de prueba; que se archiven solo las que llevan los días sin
--  movimiento (sin pagos y sin notas recientes); y que nunca se borre algo
--  con pagos ni una reserva.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0030, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0030».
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
    insert into auth.users (id, email) select id, 'prueba0030-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() v, gen_random_uuid() f, gen_random_uuid() c, gen_random_uuid() p,
  gen_random_uuid() dup, gen_random_uuid() conf, gen_random_uuid() h, gen_random_uuid() g2;
grant select on ids to authenticated;
insert into huespedes (id, nombre, telefono) select h, 'Prueba 0030', '+58 400 333 0030' from ids
  union all select g2, 'Repetida 0030', '+58 400 333 0031' from ids;
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, creado, pagado)
  select v, h, 'esencial'::plan_estadia, 4, date '2099-03-10', date '2099-03-12', 'nueva'::estado_reserva, 'Web', now() - interval '20 days', 0 from ids
  union all select f, h, 'esencial'::plan_estadia, 4, date '2099-04-10', date '2099-04-12', 'nueva'::estado_reserva, 'Web', now() - interval '3 days', 0 from ids
  union all select c, h, 'esencial'::plan_estadia, 4, date '2099-05-10', date '2099-05-12', 'conversacion'::estado_reserva, 'Web', now() - interval '20 days', 0 from ids
  union all select p, h, 'esencial'::plan_estadia, 4, date '2099-06-10', date '2099-06-12', 'conversacion'::estado_reserva, 'Web', now() - interval '20 days', 100 from ids
  union all select dup, g2, 'esencial'::plan_estadia, 4, date '2099-07-10', date '2099-07-12', 'nueva'::estado_reserva, 'Web', now() - interval '1 day', 0 from ids
  union all select conf, h, 'plena'::plan_estadia, 4, date '2099-08-10', date '2099-08-12', 'confirmada'::estado_reserva, 'WhatsApp', now() - interval '30 days', 0 from ids;
-- La conversación con «c» se anotó hace 2 días: tuvo movimiento.
insert into conversaciones (reserva_id, texto, creada) select c, 'Le mandé la tarifa', now() - interval '2 days' from ids;

-- ---------- Quién puede limpiar ----------
select pg_temp.probar('Recepción no puede archivar en bloque', 'recepcion', 'select limpiar_solicitudes(15, false)', 'error');
select pg_temp.probar('Sin sesión tampoco', 'anon', 'select limpiar_solicitudes(15, true)', 'error');
select pg_temp.probar('No se archiva con menos de 7 días', 'direccion', 'select limpiar_solicitudes(3, true)', 'error');

-- ---------- Simular solo cuenta ----------
select pg_temp.probar('Dirección ve cuántas se archivarían', 'direccion', 'select limpiar_solicitudes(15, true)', 'hay');
select pg_temp.probar('…y simular no cambia nada', 'direccion', $q$select count(*) from reservas where id = (select v from ids) and estado = 'nueva'$q$, 'hay');

-- ---------- Archivar de verdad ----------
select pg_temp.probar('Dirección archiva las de 15 días', 'direccion', 'select limpiar_solicitudes(15, false)', 'hay');
select pg_temp.probar('…la vieja sin movimiento queda «No siguió»', 'direccion', $q$select count(*) from reservas where id = (select v from ids) and estado = 'no_siguio'$q$, 'hay');
select pg_temp.probar('…la de hace 3 días no se toca', 'direccion', $q$select count(*) from reservas where id = (select f from ids) and estado = 'nueva'$q$, 'hay');
select pg_temp.probar('…la que tuvo nota hace 2 días no se toca', 'direccion', $q$select count(*) from reservas where id = (select c from ids) and estado = 'conversacion'$q$, 'hay');
select pg_temp.probar('…la que tiene un abono no se toca', 'direccion', $q$select count(*) from reservas where id = (select p from ids) and estado = 'conversacion'$q$, 'hay');
select pg_temp.probar('…ni la reserva confirmada', 'direccion', $q$select count(*) from reservas where id = (select conf from ids) and estado = 'confirmada'$q$, 'hay');

-- ---------- Borrar una de prueba o repetida ----------
select pg_temp.probar('Recepción no puede borrar', 'recepcion', 'select count(*) from (select borrar_solicitud((select dup from ids))) x', 'error');
select pg_temp.probar('No se borra una reserva confirmada', 'direccion', 'select count(*) from (select borrar_solicitud((select conf from ids))) x', 'error');
select pg_temp.probar('No se borra una solicitud con abono', 'direccion', 'select count(*) from (select borrar_solicitud((select p from ids))) x', 'error');
select pg_temp.probar('Dirección borra la repetida', 'direccion', 'select count(*) from (select borrar_solicitud((select dup from ids))) x', 'funciona');
select pg_temp.probar('…ya no existe', 'direccion', $q$select count(*) from reservas where id = (select dup from ids)$q$, 'cero');
select pg_temp.probar('…y la persona sin nada más sale de Huéspedes', 'direccion', $q$select count(*) from huespedes where id = (select g2 from ids)$q$, 'cero');
select pg_temp.probar('…pero queda en el historial', 'direccion', $q$select count(*) from bitacora where reserva_id = (select dup from ids) and accion = 'delete'$q$, 'hay');
select pg_temp.probar('Una archivada también se puede borrar', 'direccion', 'select count(*) from (select borrar_solicitud((select v from ids))) x', 'funciona');
select pg_temp.probar('…y el huésped con otras solicitudes se queda', 'direccion', $q$select count(*) from huespedes where id = (select h from ids)$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0030: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
