-- =====================================================================
--  Casa Maracuyá · Pruebas: cobros de Dirección sin referencia y sin aprobación (migración 0056)
--
--  Qué prueba: que Dirección y Administración registran un pago sin referencia (escribiendo por qué)
--  y uno que no coincide con la cotización sin pedir aprobación; que Recepción sigue igual (referencia
--  obligatoria y aprobación si no coincide); y que la reserva vieja nueva queda confirmada.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0056-' || r || '@prueba.invalid' from usuarios where rol = r;
    update perfiles set roles = case when r = 'sinrol' then '{}' else array[r]::rol_equipo[] end where id = (select id from usuarios where rol = r);
  end loop;
end $$;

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
      else obt = p_espera
    end);
end $f$;
create function pg_temp.uid(r text) returns uuid language sql as $$ select id from usuarios where rol = r $$;

create temp table ids (a uuid, b uuid, c uuid);
insert into ids values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid());
grant select on ids to authenticated;

-- ---------- Una reserva vieja, sin cotización ni referencia, la registra Dirección ----------
select pg_temp.probar('Recepción no puede registrar sin referencia', 'recepcion', $q$
  select count(*) from (select crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0056','telefono','+58 400 111 0056','plan','plena','personas',4,
    'llegada', (current_date + 300)::text, 'salida', (current_date + 302)::text, 'canal','WhatsApp','total', 900, 'motivo', 'Reserva de diciembre',
    'metodo','Binance (USDT)','monto',630,'sin_referencia',true,'nota_referencia','Reserva vieja','comprobante',(select a from ids)::text || '/a1.jpg'))) x$q$, 'error');
select pg_temp.probar('Dirección sin decir por qué no tiene la referencia: se frena', 'direccion', $q$
  select count(*) from (select crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0056','telefono','+58 400 111 0056','plan','plena','personas',4,
    'llegada', (current_date + 300)::text, 'salida', (current_date + 302)::text, 'canal','WhatsApp','total', 900, 'motivo', 'Reserva de diciembre',
    'metodo','Binance (USDT)','monto',630,'sin_referencia',true,'nota_referencia','','comprobante',(select a from ids)::text || '/a1.jpg'))) x$q$, 'error');
select pg_temp.probar('Dirección sin referencia, sin cotización y con motivo: queda confirmada', 'direccion', $q$
  select case when (crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0056','telefono','+58 400 111 0056','plan','plena','personas',4,
    'llegada', (current_date + 300)::text, 'salida', (current_date + 302)::text, 'canal','WhatsApp','total', 900, 'motivo', 'Reserva de diciembre, precio de entonces',
    'metodo','Binance (USDT)','monto',630,'sin_referencia',true,'nota_referencia','Reserva vieja, no tengo la orden','comprobante',(select a from ids)::text || '/a1.jpg'))->>'confirmada')::boolean then 1 else 0 end$q$, '1');
do $$ begin
  insert into resultados (prueba, quien, espera, obtuvo, ok) select 'El pago queda sin referencia y con la nota', 'sistema', 'sí', coalesce(verificacion, ''),
    referencia = '' and verificacion like 'Sin referencia: Reserva vieja, no tengo la orden%' and verificacion like '%Registrado por Dirección sin aprobación%'
    from pagos where reserva_id = (select a from ids);
  insert into resultados (prueba, quien, espera, obtuvo, ok) select 'No quedó nada esperando aprobación', 'sistema', 'sí', count(*)::text, count(*) = 0
    from aprobaciones where reserva_id = (select a from ids);
  insert into resultados (prueba, quien, espera, obtuvo, ok) select 'El total y lo pagado quedaron', 'sistema', 'sí', total || ' / ' || pagado, total = 900 and pagado = 630
    from reservas where id = (select a from ids);
end $$;
select pg_temp.probar('Otro pago sin referencia con el mismo método no choca', 'admin', $q$
  select count(*) from (select registrar_pago((select a from ids), jsonb_build_object('metodo','Binance (USDT)','monto',270,'motivo','Saldo de la reserva vieja','sin_referencia',true,'nota_referencia','El cliente no la envió','comprobante',(select a from ids)::text || '/a2.jpg'))) x$q$, 'funciona');

-- ---------- Recepción sigue igual ----------
select pg_temp.probar('Recepción sin referencia normal: se pide la referencia', 'recepcion', $q$
  select count(*) from (select crear_reserva_pagada((select b from ids), jsonb_build_object('nombre','Prueba 0056 B','telefono','+58 400 222 0056','plan','plena','personas',4,
    'llegada', (current_date + 310)::text, 'salida', (current_date + 312)::text, 'canal','WhatsApp','total', 900, 'motivo', 'Precio acordado',
    'metodo','Zelle','monto',630,'comprobante',(select b from ids)::text || '/b1.jpg'))) x$q$, 'error');
select pg_temp.probar('Recepción con referencia y sin cotización: queda para aprobación', 'recepcion', $q$
  select case when (crear_reserva_pagada((select b from ids), jsonb_build_object('nombre','Prueba 0056 B','telefono','+58 400 222 0056','plan','plena','personas',4,
    'llegada', (current_date + 310)::text, 'salida', (current_date + 312)::text, 'canal','WhatsApp','total', 900, 'motivo', 'Precio acordado',
    'metodo','Zelle','monto',630,'referencia','P0056-B1','comprobante',(select b from ids)::text || '/b1.jpg'))->>'pendientes')::int = 1 then 1 else 0 end$q$, '1');
do $$ begin
  insert into resultados (prueba, quien, espera, obtuvo, ok) select '…su cobro espera aprobación', 'sistema', 'sí', count(*)::text, count(*) = 1
    from aprobaciones where reserva_id = (select b from ids) and estado = 'pendiente';
end $$;

-- ---------- Con referencia: Dirección sin cotización registra directo; la referencia repetida se sigue frenando ----------
select pg_temp.probar('Dirección con referencia y sin cotización: directo', 'direccion', $q$
  select case when (crear_reserva_pagada((select c from ids), jsonb_build_object('nombre','Prueba 0056 C','telefono','+58 400 333 0056','plan','esencial','personas',2,
    'llegada', (current_date + 320)::text, 'salida', (current_date + 321)::text, 'canal','WhatsApp','total', 300, 'motivo', 'Precio especial de amigos',
    'metodo','Zelle','monto',300,'referencia','P0056-C1','comprobante',(select c from ids)::text || '/c1.jpg'))->>'confirmada')::boolean then 1 else 0 end$q$, '1');
select pg_temp.probar('La misma referencia otra vez se frena (también a Dirección)', 'direccion', $q$
  select count(*) from (select registrar_pago((select c from ids), jsonb_build_object('metodo','Zelle','monto',10,'referencia','P0056-C1','motivo','Prueba duplicada','comprobante',(select c from ids)::text || '/c2.jpg'))) x$q$, 'error');
select pg_temp.probar('Dirección sin motivo cuando no coincide: se frena', 'direccion', $q$
  select count(*) from (select registrar_pago((select c from ids), jsonb_build_object('metodo','Zelle','monto',10,'referencia','P0056-C9','total',300,'comprobante',(select c from ids)::text || '/c3.jpg'))) x$q$, 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0056: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
