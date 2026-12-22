-- =====================================================================
--  Casa Maracuyá · Pruebas de la nota de verificación del comprobante (migración 0036)
--
--  Qué prueba: que un pago que no coincide con su comprobante se registra igual
--  y queda con su nota, y que un pago sin nota sigue funcionando como antes.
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
    insert into auth.users (id, email) select id, 'prueba0036-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() a;
grant select on ids to authenticated;
select pg_temp.probar('Cotización de prueba', 'recepcion',
  $q$select count(*) from (select guardar_cotizacion('{"nombre":"Prueba 0036","llegada":"2099-09-10","salida":"2099-09-12","noches":2,"personas":4,"totales":{"esencial":1000}}')) x$q$, 'hay');
create temp table cot as select codigo from cotizaciones where nombre = 'Prueba 0036';
grant select on cot to authenticated;
select pg_temp.probar('Pago que no coincide con su comprobante: se registra igual', 'recepcion', $q$
  select case when (crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0036','telefono','+58 400 111 0036',
    'plan','esencial','personas',4,'llegada','2099-09-10','salida','2099-09-12','cotizacion',(select codigo from cot),
    'pagos', jsonb_build_array(jsonb_build_object('metodo','Zelle','monto',700,'referencia','P0036-A','comprobante',(select a from ids)::text || '/a.jpg',
      'verificacion','No coincide con el comprobante: el comprobante dice $600')))) ->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…y queda con su nota', 'direccion', $q$select count(*) from pagos where reserva_id = (select a from ids) and verificacion like 'No coincide%'$q$, 'hay');
select pg_temp.probar('Un pago sin nota se registra como siempre', 'recepcion', $q$
  select count(*) from (select registrar_pago((select a from ids), jsonb_build_object('metodo','Zelle','monto',300,'referencia','P0036-B','comprobante',(select a from ids)::text || '/b.jpg'))) x$q$, 'funciona');
select pg_temp.probar('…con la nota vacía', 'direccion', $q$select count(*) from pagos where reserva_id = (select a from ids) and referencia = 'P0036-B' and verificacion = ''$q$, 'hay');
select pg_temp.probar('La nota no pasa de 400 letras', 'direccion', $q$select count(*) from pagos where reserva_id = (select a from ids) and length(verificacion) > 400$q$, 'cero');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0036: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
