-- =====================================================================
--  Casa Maracuyá · Pruebas de borrar una reserva de prueba (migración 0033)
--
--  Qué prueba: que solo Dirección borre una reserva de prueba, solo si ya está
--  cancelada, y que con ella se vayan sus pagos (deja de sumar en ingresos).
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0033, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0033».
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
    insert into auth.users (id, email) select id, 'prueba0033-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() can, gen_random_uuid() conf, gen_random_uuid() h, gen_random_uuid() g2;
grant select on ids to authenticated;
insert into huespedes (id, nombre, telefono) select h, 'Prueba 0033', '+58 400 333 0033' from ids
  union all select g2, 'Real 0033', '+58 400 333 0034' from ids;
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, pagado)
  select can, h, 'esencial'::plan_estadia, 4, date '2099-03-10', date '2099-03-12', 'cancelada'::estado_reserva, 'WhatsApp', 300 from ids
  union all select conf, g2, 'esencial'::plan_estadia, 4, date '2099-04-10', date '2099-04-12', 'confirmada'::estado_reserva, 'WhatsApp', 300 from ids;
insert into pagos (reserva_id, monto, metodo, tipo, comprobante_path) select can, 300, 'Zelle', 'Anticipo', 'prueba0033/recibo.jpg' from ids
  union all select conf, 300, 'Zelle', 'Anticipo', null from ids;

select pg_temp.probar('Recepción no puede borrar una prueba', 'recepcion', 'select count(*) from (select borrar_prueba((select can from ids))) x', 'error');
select pg_temp.probar('Administración tampoco', 'admin', 'select count(*) from (select borrar_prueba((select can from ids))) x', 'error');
select pg_temp.probar('Sin sesión tampoco', 'anon', 'select count(*) from (select borrar_prueba((select can from ids))) x', 'error');
select pg_temp.probar('Recepción no borra una reserva confirmada', 'recepcion', 'select count(*) from (select borrar_prueba((select conf from ids))) x', 'error');
select pg_temp.probar('…y su pago sigue', 'direccion', $q$select count(*) from pagos where reserva_id = (select conf from ids)$q$, 'hay');
select pg_temp.probar('Antes de borrar, el pago de la prueba suma', 'direccion', $q$select count(*) from pagos where reserva_id = (select can from ids)$q$, 'hay');
select pg_temp.probar('Dirección borra la prueba cancelada y recibe el comprobante', 'direccion', $q$select count(*) from unnest(borrar_prueba((select can from ids))) x where x = 'prueba0033/recibo.jpg'$q$, 'hay');
select pg_temp.probar('…la reserva ya no existe', 'direccion', $q$select count(*) from reservas where id = (select can from ids)$q$, 'cero');
select pg_temp.probar('…su pago ya no suma', 'direccion', $q$select count(*) from pagos where reserva_id = (select can from ids)$q$, 'cero');
select pg_temp.probar('…la persona sin nada más sale de Huéspedes', 'direccion', $q$select count(*) from huespedes where id = (select h from ids)$q$, 'cero');
select pg_temp.probar('…y todo queda en el historial', 'direccion', $q$select count(*) from bitacora where reserva_id = (select can from ids) and accion = 'delete'$q$, 'hay');
select pg_temp.probar('La reserva real no se tocó', 'direccion', $q$select count(*) from reservas where id = (select conf from ids)$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0033: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
