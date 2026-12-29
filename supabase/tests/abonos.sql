-- =====================================================================
--  Casa Maracuyá · Pruebas de reservar con abono, varios pagos y bolívares (migración 0035)
--
--  Qué prueba: que la reserva se confirme con un abono; que el saldo quede con
--  su tarea y vencimiento; varios pagos a la vez; correo opcional; pago en Bs.
--  a la tasa del euro; y quién puede cambiar la tasa.
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0035, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0035».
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
    insert into auth.users (id, email) select id, 'prueba0035-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() c;
grant select on ids to authenticated;
select pg_temp.probar('Recepción guarda la cotización de prueba', 'recepcion',
  $q$select count(*) from (select guardar_cotizacion('{"nombre":"Prueba 0035","llegada":"2099-05-10","salida":"2099-05-13","noches":3,"personas":6,"totales":{"esencial":1000,"plena":1400}}')) x$q$, 'hay');
select pg_temp.probar('…y otra para la reserva en bolívares', 'recepcion',
  $q$select count(*) from (select guardar_cotizacion('{"nombre":"Prueba 0035 C","llegada":"2099-07-10","salida":"2099-07-12","noches":2,"personas":4,"totales":{"esencial":1000}}')) x$q$, 'hay');
create temp table cot as select nombre, codigo from cotizaciones where nombre like 'Prueba 0035%';
grant select on cot to authenticated;

-- ---------- 1. Reserva con abono del 70 %, sin correo ----------
select pg_temp.probar('Correo inválido se rechaza', 'recepcion', $q$
  select count(*) from (select crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0035','telefono','+58 400 111 0035','email','no-es-correo',
    'plan','esencial','personas',6,'llegada','2099-05-10','salida','2099-05-13','metodo','Zelle','monto',700,'referencia','P0035-A1',
    'comprobante',(select a from ids)::text || '/a1.jpg','cotizacion',(select codigo from cot where nombre = 'Prueba 0035')))) x$q$, 'error');
select pg_temp.probar('Sin correo y con el 70 %: la reserva queda confirmada', 'recepcion', $q$
  select case when (crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0035','telefono','+58 400 111 0035','email','',
    'plan','esencial','personas',6,'llegada','2099-05-10','salida','2099-05-13','metodo','Zelle','monto',700,'referencia','P0035-A1',
    'comprobante',(select a from ids)::text || '/a1.jpg','cotizacion',(select codigo from cot where nombre = 'Prueba 0035')))->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…con su código CM- y el saldo de 300', 'direccion', $q$select count(*) from reservas where id = (select a from ids) and estado = 'confirmada' and localizador like 'CM-%' and pagado = 700 and total = 1000$q$, 'hay');
select pg_temp.probar('…Recepción tiene la tarea de cobrar el saldo 10 días antes', 'direccion', $q$select count(*) from tareas where reserva_id = (select a from ids) and area = 'recepcion' and titulo like 'Cobrar saldo de $300%' and para = date '2099-04-30' and not hecha$q$, 'hay');
select pg_temp.probar('Al completar el 100 % la tarea del saldo se marca hecha', 'recepcion', $q$
  select count(*) from (select registrar_pago((select a from ids), jsonb_build_object('metodo','Binance (USDT)','monto',300,'referencia','P0035-A2','comprobante',(select a from ids)::text || '/a2.jpg'))) x$q$, 'funciona');
select pg_temp.probar('…ya no queda tarea de saldo pendiente', 'direccion', $q$select count(*) from tareas where reserva_id = (select a from ids) and titulo like 'Cobrar saldo%' and not hecha$q$, 'cero');
select pg_temp.probar('…y la reserva está pagada completa', 'direccion', $q$select count(*) from reservas where id = (select a from ids) and pagado = 1000$q$, 'hay');

-- ---------- 2. Varios pagos a la vez ----------
-- 0056: si lo registra Dirección ya no queda en espera; esta prueba de aprobación la hace Recepción.
select pg_temp.probar('Reserva con 3 pagos a la vez (sin cotización, con motivo)', 'recepcion', $q$
  select count(*) from (select crear_reserva_pagada((select b from ids), jsonb_build_object('nombre','Prueba 0035 B','telefono','+58 400 222 0035',
    'plan','plena','personas',4,'llegada','2099-06-10','salida','2099-06-12','total',1200,'motivo','Precio especial de prueba',
    'pagos', jsonb_build_array(
      jsonb_build_object('metodo','Zelle','monto',300,'referencia','P0035-B1','comprobante',(select b from ids)::text || '/b1.jpg'),
      jsonb_build_object('metodo','Zelle','monto',300,'referencia','P0035-B2','comprobante',(select b from ids)::text || '/b2.jpg'),
      jsonb_build_object('metodo','Efectivo USD','monto',100,'efectivo_lo_tiene','Recepción','comprobante',(select b from ids)::text || '/b3.jpg'))))) x$q$, 'funciona');
select pg_temp.probar('…sin cotización los 3 quedan en espera de aprobación', 'direccion', $q$select case when count(*) = 3 then 1 else 0 end from aprobaciones where reserva_id = (select b from ids) and estado = 'pendiente'$q$, 'hay');
select pg_temp.probar('…Dirección aprueba el primero y la reserva se confirma', 'direccion', $q$select case when (resolver_aprobacion((select id from aprobaciones where reserva_id = (select b from ids) and pago->>'referencia' = 'P0035-B1'), true)->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('Más de 20 pagos a la vez se rechaza', 'direccion', $q$
  select count(*) from (select crear_reserva_pagada(gen_random_uuid(), jsonb_build_object('nombre','Prueba 0035 X','telefono','+58 400 999 0035','plan','plena','personas',4,
    'llegada','2099-08-10','salida','2099-08-12','pagos', (select jsonb_agg(jsonb_build_object('metodo','Zelle','monto',1)) from generate_series(1,21))))) x$q$, 'error');

-- ---------- 3. Pago móvil a la tasa del euro ----------
select pg_temp.probar('Pago móvil de Bs. 703.000 a 1004,29 queda como $700', 'recepcion', $q$
  select case when (crear_reserva_pagada((select c from ids), jsonb_build_object('nombre','Prueba 0035 C','telefono','+58 400 333 0035',
    'plan','esencial','personas',4,'llegada','2099-07-10','salida','2099-07-12','metodo','Pago móvil','monto_original',703000,'tasa',1004.2857,'referencia','P0035-C1',
    'comprobante',(select c from ids)::text || '/c1.jpg','cotizacion',(select codigo from cot where nombre = 'Prueba 0035 C')))->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…el pago guarda bolívares, tasa y dólares', 'direccion', $q$select count(*) from pagos where reserva_id = (select c from ids) and moneda = 'Bs' and monto_original = 703000 and monto = 700$q$, 'hay');
select pg_temp.probar('Pago en Bs. sin tasa se rechaza', 'recepcion', $q$select count(*) from (select registrar_pago((select c from ids), jsonb_build_object('metodo','Efectivo Bs','monto_original',1000,'efectivo_lo_tiene','Caja','comprobante',(select c from ids)::text || '/c2.jpg'))) x$q$, 'error');

-- ---------- 4. Cambiar la fecha mueve la tarea del saldo ----------
select pg_temp.probar('Cambiar la llegada mueve la tarea del saldo', 'direccion', $q$
  select count(*) from (select cambiar_fechas((select c from ids), date '2099-07-20', date '2099-07-22', null, 'prueba 0035')) x$q$, 'funciona');
select pg_temp.probar('…la tarea ahora es para 10 días antes de la nueva llegada', 'direccion', $q$select count(*) from tareas where reserva_id = (select c from ids) and titulo like 'Cobrar saldo%' and para = date '2099-07-10' and not hecha$q$, 'hay');

-- ---------- 5. La tasa ----------
select pg_temp.probar('Recepción no cambia la tasa', 'recepcion', $q$select count(*) from (select fijar_tasa(1000)) x$q$, 'error');
select pg_temp.probar('Administración sí la cambia', 'admin', $q$select count(*) from (select fijar_tasa(1004.27, date '2099-01-01')) x$q$, 'funciona');
select pg_temp.probar('Recepción la lee', 'recepcion', $q$select count(*) from tasas where fecha = date '2099-01-01' and eur = 1004.27$q$, 'hay');
select pg_temp.probar('Sin sesión no se lee', 'anon', $q$select count(*) from tasas$q$, 'cero');
select pg_temp.probar('Cocina tampoco', 'cocina', $q$select count(*) from tasas$q$, 'cero');
delete from tasas where fecha = date '2099-01-01';

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0035: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
