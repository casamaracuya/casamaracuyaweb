-- =====================================================================
--  Casa Maracuyá · Pruebas de cierres (migración 0024)
--
--  Qué prueba: que al cancelar, vencer o rechazar una reserva se cierren
--  sus tareas pendientes (sin tocar las hechas ni los daños), que la tarea
--  de pasar la ficha se marque sola cuando el cliente firma, y que la tarea
--  de Limpieza cuente los bebés.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0027, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0027».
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
    insert into auth.users (id, email) select id, 'prueba0024-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() c, gen_random_uuid() d, gen_random_uuid() e, gen_random_uuid() h;
grant select on ids to authenticated;
insert into huespedes (id, nombre, telefono) select h, 'Prueba 0024', '+58 400 333 0024' from ids;
insert into reservas (id, huesped_id, plan, personas, bebes, llegada, salida, estado, canal, total)
  select c, h, 'esencial'::plan_estadia, 4, 1, date '2099-07-10', date '2099-07-12', 'conversacion'::estado_reserva, 'WhatsApp', 1000 from ids
  union all select d, h, 'esencial'::plan_estadia, 4, 0, date '2099-08-10', date '2099-08-12', 'conversacion'::estado_reserva, 'WhatsApp', 1000 from ids
  union all select e, h, 'esencial'::plan_estadia, 2, 0, date '2099-09-10', date '2099-09-12', 'conversacion'::estado_reserva, 'WhatsApp', 1000 from ids;

-- Una reserva confirmada con un bebé: la tarea de Limpieza lo cuenta.
select pg_temp.probar('Recepción confirma la reserva', 'recepcion', $q$select count(*) from (select cambiar_estado((select c from ids), 'confirmada')) x$q$, 'funciona');
select pg_temp.probar('La tarea de Limpieza cuenta el bebé', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and area = 'limpieza' and titulo like '%4 + 1 bebé (cuna)%'$q$, 'hay');
select pg_temp.probar('Quedan tareas pendientes de la llegada', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and not hecha$q$, 'hay');
-- Una tarea ya hecha y un daño reportado no se tocan al cancelar.
update tareas set hecha = true where reserva_id = (select c from ids) and area = 'cocina';
insert into tareas (area, titulo, reserva_id, dano) select 'mantenimiento', 'Daño de prueba 0024', c, true from ids;
select pg_temp.probar('Recepción cancela la reserva', 'recepcion', $q$select count(*) from (select cambiar_estado((select c from ids), 'cancelada')) x$q$, 'funciona');
select pg_temp.probar('…y sus tareas pendientes se cierran solas', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and not hecha and not dano$q$, 'cero');
select pg_temp.probar('…la tarea ya hecha se queda (es historia)', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and hecha and area = 'cocina'$q$, 'hay');
select pg_temp.probar('…y el daño reportado también', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and dano$q$, 'hay');

-- Una apartada que se vence: se cierra «Confirmar el pago de…».
select pg_temp.probar('Recepción aparta las fechas', 'recepcion', $q$select count(*) from (select cambiar_estado((select d from ids), 'pre')) x$q$, 'funciona');
select pg_temp.probar('Queda la tarea de confirmar el pago', 'direccion', $q$select count(*) from tareas where reserva_id = (select d from ids) and area = 'admin' and not hecha$q$, 'hay');
update reservas set vence_en = now() - interval '1 hour' where id = (select d from ids);
select pg_temp.probar('El archivo automático la vence', 'recepcion', 'select count(*) from (select liberar_vencidas()) x', 'hay');
select pg_temp.probar('…y la tarea de confirmar el pago se cierra', 'direccion', $q$select count(*) from tareas where reserva_id = (select d from ids) and not hecha$q$, 'cero');

-- El cliente firma en «Mi reserva»: la tarea de pasar la ficha se marca hecha.
select pg_temp.probar('Recepción confirma otra reserva', 'recepcion', $q$select count(*) from (select cambiar_estado((select e from ids), 'confirmada')) x$q$, 'funciona');
select pg_temp.probar('Dirección tiene la tarea de pasar la ficha', 'direccion', $q$select count(*) from tareas where reserva_id = (select e from ids) and area = 'direccion' and titulo like 'Pasar al panel la ficha%' and not hecha$q$, 'hay');
insert into fichas_firmas (reserva_id, imagen, nombre, documento, huella) select e, 'data:image/png;base64,x', 'Prueba', 'V-0', 'x' from ids;
select pg_temp.probar('…y al firmar el cliente se marca hecha sola', 'direccion', $q$select count(*) from tareas where reserva_id = (select e from ids) and area = 'direccion' and titulo like 'Pasar al panel la ficha%' and not hecha$q$, 'cero');
select pg_temp.probar('…sin tocar las demás tareas de la llegada', 'direccion', $q$select count(*) from tareas where reserva_id = (select e from ids) and area <> 'direccion' and not hecha$q$, 'hay');


-- ---------- 0027: al cerrar la cuenta, la casa queda por limpiar y revisar ----------
update habitaciones set estado = 'revisada'; update exteriores set al_dia = true;
update reservas set estado = 'casa' where id = (select e from ids);
select pg_temp.probar('Recepción cierra la cuenta y despide', 'recepcion', $q$select count(*) from (select cambiar_estado((select e from ids), 'finalizada')) x$q$, 'funciona');
select pg_temp.probar('…todas las habitaciones quedan sucias', 'direccion', $q$select count(*) from habitaciones where estado <> 'sucia'$q$, 'cero');
select pg_temp.probar('…y lo de afuera queda pendiente de revisar', 'direccion', $q$select count(*) from exteriores where al_dia$q$, 'cero');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0027: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
