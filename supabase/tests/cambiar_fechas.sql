-- =====================================================================
--  Casa Maracuyá · Pruebas de cambiar fechas, reactivar y devolver (migración 0034)
--
--  Qué prueba: quién puede cambiar fechas y devolver dinero; que no se pise
--  otra reserva ni un bloqueo; que las reglas avisen sin bloquear; que las
--  tareas se muevan; que una cancelada se reactive; y que no se devuelva de más.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0034, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0034».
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
    insert into auth.users (id, email) select id, 'prueba0034-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() can, gen_random_uuid() vieja, gen_random_uuid() h;
grant select on ids to authenticated;
insert into huespedes (id, nombre, telefono) select h, 'Prueba 0034', '+58 400 333 0034' from ids;
-- a: confirmada en 40 días; b: confirmada justo después; can: cancelada con $300; vieja: cancelada con pago de hace 8 meses.
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, total, pagado)
  select a, h, 'esencial'::plan_estadia, 4, current_date + 40, current_date + 43, 'confirmada'::estado_reserva, 'WhatsApp', 900, 900 from ids
  union all select b, h, 'esencial'::plan_estadia, 4, current_date + 50, current_date + 53, 'confirmada'::estado_reserva, 'WhatsApp', 900, 900 from ids
  union all select can, h, 'esencial'::plan_estadia, 4, current_date + 5, current_date + 7, 'cancelada'::estado_reserva, 'WhatsApp', 600, 300 from ids
  union all select vieja, h, 'esencial'::plan_estadia, 4, current_date + 3, current_date + 4, 'cancelada'::estado_reserva, 'WhatsApp', 300, 300 from ids;
insert into pagos (reserva_id, monto, metodo, tipo, fecha) select a, 900, 'Zelle', 'Pago total', current_date from ids
  union all select can, 300, 'Zelle', 'Anticipo', current_date - 10 from ids
  union all select vieja, 300, 'Zelle', 'Anticipo', current_date - 240 from ids;
insert into tareas (area, titulo, reserva_id, para) select 'cocina', 'Menú 0034', a, current_date + 33 from ids;
insert into bloqueos (desde, hasta, motivo) values (current_date + 80, current_date + 82, 'mantenimiento 0034');

-- ---------- Quién puede ----------
select pg_temp.probar('Cocina no puede cambiar fechas', 'cocina', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date + 60, current_date + 63, null, 'quiere otra semana')) x$q$, 'error');
select pg_temp.probar('Administración tampoco', 'admin', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date + 60, current_date + 63, null, 'quiere otra semana')) x$q$, 'error');
select pg_temp.probar('Sin motivo no se cambia', 'recepcion', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date + 60, current_date + 63, null, '  ')) x$q$, 'error');
select pg_temp.probar('No se pisa otra reserva', 'recepcion', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date + 51, current_date + 54, null, 'quiere otra semana')) x$q$, 'error');
select pg_temp.probar('No se pisa un bloqueo', 'recepcion', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date + 79, current_date + 81, null, 'quiere otra semana')) x$q$, 'error');
select pg_temp.probar('No se mueve al pasado', 'recepcion', $q$select count(*) from (select cambiar_fechas((select a from ids), current_date - 2, current_date + 1, null, 'quiere otra semana')) x$q$, 'error');

-- ---------- Cambiar fechas ----------
select pg_temp.probar('Recepción cambia la reserva a 20 días después', 'recepcion', $q$select (cambiar_fechas((select a from ids), current_date + 60, current_date + 63, null, 'quiere otra semana')->>'cambios')::int$q$, 'hay');
select pg_temp.probar('…quedan las fechas nuevas', 'direccion', $q$select count(*) from reservas where id = (select a from ids) and llegada = current_date + 60 and salida = current_date + 63 and estado = 'confirmada'$q$, 'hay');
select pg_temp.probar('…lo pagado y el total siguen iguales', 'direccion', $q$select count(*) from reservas where id = (select a from ids) and total = 900 and pagado = 900$q$, 'hay');
select pg_temp.probar('…la tarea de cocina se movió 20 días', 'direccion', $q$select count(*) from tareas where reserva_id = (select a from ids) and para = current_date + 53$q$, 'hay');
select pg_temp.probar('…queda en el historial de cambios', 'direccion', $q$select count(*) from cambios_fecha where reserva_id = (select a from ids) and llegada_antes = current_date + 40$q$, 'hay');
select pg_temp.probar('…y en la bitácora', 'direccion', $q$select count(*) from bitacora where reserva_id = (select a from ids) and tabla = 'cambios_fecha'$q$, 'hay');
select pg_temp.probar('Con precio nuevo, cambia el total', 'direccion', $q$select (cambiar_fechas((select a from ids), current_date + 61, current_date + 64, 1100, 'fin de semana')->>'cambios')::int$q$, 'hay');
select pg_temp.probar('…total 1100', 'direccion', $q$select count(*) from reservas where id = (select a from ids) and total = 1100$q$, 'hay');
select pg_temp.probar('El 3.er cambio avisa pero se hace', 'direccion', $q$select count(*) from jsonb_array_elements_text(cambiar_fechas((select a from ids), current_date + 62, current_date + 65, null, 'otra vez')->'avisos') x where x = 'mas_de_2_cambios'$q$, 'hay');
select pg_temp.probar('Con menos de 15 días avisa', 'direccion', $q$select count(*) from jsonb_array_elements_text(cambiar_fechas((select can from ids), current_date + 20, current_date + 22, null, 'vuelve')->'avisos') x$q$, 'funciona');

-- ---------- Reactivar ----------
select pg_temp.probar('La cancelada volvió a Confirmada', 'direccion', $q$select count(*) from reservas where id = (select can from ids) and estado = 'confirmada' and llegada = current_date + 20$q$, 'hay');
select pg_temp.probar('…con sus tareas de llegada', 'direccion', $q$select count(*) from tareas where reserva_id = (select can from ids) and not hecha$q$, 'hay');
select pg_temp.probar('…y marcada como reactivada', 'direccion', $q$select count(*) from cambios_fecha where reserva_id = (select can from ids) and reactivada$q$, 'hay');
select pg_temp.probar('Reactivar con pago de hace 8 meses avisa', 'recepcion', $q$select count(*) from jsonb_array_elements_text(cambiar_fechas((select vieja from ids), current_date + 90, current_date + 92, null, 'vuelve')->'avisos') x where x = 'mas_de_6_meses'$q$, 'hay');

-- ---------- Devolver ----------
update reservas set estado = 'cancelada' where id = (select can from ids);
select pg_temp.probar('Recepción no puede devolver', 'recepcion', $q$select count(*) from (select registrar_devolucion((select can from ids), 100, 'Zelle', '')) x$q$, 'error');
select pg_temp.probar('No se devuelve de una confirmada', 'direccion', $q$select count(*) from (select registrar_devolucion((select a from ids), 100, 'Zelle', '')) x$q$, 'error');
select pg_temp.probar('No se devuelve más de lo pagado', 'direccion', $q$select count(*) from (select registrar_devolucion((select can from ids), 301, 'Zelle', '')) x$q$, 'error');
select pg_temp.probar('Dirección devuelve 200', 'direccion', $q$select registrar_devolucion((select can from ids), 200, 'Zelle', 'se enfermó')$q$, 'hay');
select pg_temp.probar('…y ya solo puede devolver 100 más', 'direccion', $q$select count(*) from (select registrar_devolucion((select can from ids), 150, 'Zelle', '')) x$q$, 'error');
select pg_temp.probar('…el pago original no se borra', 'direccion', $q$select count(*) from pagos where reserva_id = (select can from ids)$q$, 'hay');
select pg_temp.probar('Cocina no ve devoluciones', 'cocina', $q$select count(*) from devoluciones$q$, 'cero');
select pg_temp.probar('Administración sí las ve', 'admin', $q$select count(*) from devoluciones where reserva_id = (select can from ids)$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0034: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
