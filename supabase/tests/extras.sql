-- =====================================================================
--  Casa Maracuyá · Pruebas: el huésped elige su menú (migración 0043)
--
--  Qué prueba: la lista de precios (solo Dirección y Administración), quién anota extras y con qué
--  precio, quitar uno (el mismo día quien lo anotó; después, jefes con motivo), que cobrar extras no
--  cambia el total ni el saldo del alojamiento, que no se cobra de más y lo que ve el huésped.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina','recepcion','servicio','limpieza'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0051-' || r || '@prueba.invalid' from usuarios where rol = r;
    update perfiles set roles = array[r]::rol_equipo[] where id = (select id from usuarios where rol = r);
  end loop;
end $$;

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

-- ---------- Datos de prueba ----------
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000051', 'Ana Extratest', '+58 400 000 0051');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, total, pagado) values
  ('00000000-0000-0000-0000-000000005101', '00000000-0000-0000-0000-000000000051', 'plena', 4, date '2099-10-01', date '2099-10-04', 'casa', 'WhatsApp', 1000, 1000),
  ('00000000-0000-0000-0000-000000005102', '00000000-0000-0000-0000-000000000051', 'plena', 4, date '2099-11-01', date '2099-11-04', 'nueva', 'WhatsApp', 0, 0);
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
\set R '''00000000-0000-0000-0000-000000005101'''
\set N '''00000000-0000-0000-0000-000000005102'''

-- ---------- Lista de precios ----------
select pg_temp.probar('Dirección pone «Refresco» a $2', 'direccion', $q$select count(*) from (select guardar_precio_extra('{"nombre":"Refresco prueba51","tipo":"bebida","precio_usd":2}')) x$q$, 'funciona');
insert into ids select 'refresco', id from extras_precios where nombre = 'Refresco prueba51';
select pg_temp.probar('Administración pone «Lavandería de batas» a $15', 'admin', $q$select count(*) from (select guardar_precio_extra('{"nombre":"Lavandería prueba51","tipo":"lavanderia","precio_usd":15}')) x$q$, 'funciona');
insert into ids select 'lavanderia', id from extras_precios where nombre = 'Lavandería prueba51';
select pg_temp.probar('Recepción no cambia precios', 'recepcion', $q$select count(*) from (select guardar_precio_extra('{"nombre":"Otro prueba51","precio_usd":1}')) x$q$, 'error');
select pg_temp.probar('Cocina ve la lista', 'cocina', $q$select count(*) from extras_precios where nombre like '%prueba51'$q$, 'hay');
select pg_temp.probar('Precio cero, no', 'direccion', $q$select count(*) from (select guardar_precio_extra('{"nombre":"Gratis prueba51","precio_usd":0}')) x$q$, 'error');
select pg_temp.probar('Nadie escribe la lista directo', 'direccion', $q$with x as (insert into extras_precios (nombre, precio_usd) values ('Directo prueba51', 1) returning 1) select count(*) from x$q$, 'error');

-- ---------- Anotar ----------
select pg_temp.probar('Cocina anota 2 refrescos de la lista', 'cocina', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'precio_id', %L, 'cantidad', 2))) x$q$, :R, pg_temp.id('refresco')), 'funciona');
select pg_temp.probar('Servicio anota la lavandería de batas', 'servicio', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'precio_id', %L, 'cantidad', 1, 'nota', 'Batas en la piscina'))) x$q$, :R, pg_temp.id('lavanderia')), 'funciona');
select pg_temp.probar('Cocina no pone un precio libre', 'cocina', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'nombre', 'Vino', 'precio_usd', 1, 'cantidad', 1))) x$q$, :R), 'error');
select pg_temp.probar('Dirección anota una copa rota con precio libre ($12)', 'direccion', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'nombre', 'Copa rota', 'tipo', 'dano', 'precio_usd', 12, 'cantidad', 1))) x$q$, :R), 'funciona');
select pg_temp.probar('…la cuenta suma $4 + $15 + $12 = $31', 'direccion', format($q$select case when extras_debe(%L) = 31 then 1 else 0 end$q$, :R), 'hay');
select pg_temp.probar('Limpieza no anota extras', 'limpieza', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'precio_id', %L, 'cantidad', 1))) x$q$, :R, pg_temp.id('refresco')), 'error');
select pg_temp.probar('Una solicitud no tiene extras', 'direccion', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'precio_id', %L, 'cantidad', 1))) x$q$, :N, pg_temp.id('refresco')), 'error');
select pg_temp.probar('Cantidad cero, no', 'recepcion', format($q$select count(*) from (select anotar_extra(jsonb_build_object('reserva_id', %L, 'precio_id', %L, 'cantidad', 0))) x$q$, :R, pg_temp.id('refresco')), 'error');
select pg_temp.probar('Nadie escribe extras directo', 'direccion', format($q$with x as (insert into extras (reserva_id, nombre, tipo, cantidad, precio_usd) values (%L, 'x', 'otro', 1, 1) returning 1) select count(*) from x$q$, :R), 'error');
select pg_temp.probar('Limpieza no ve los extras', 'limpieza', $q$select count(*) from extras$q$, 'cero');

-- ---------- Quitar ----------
insert into ids select 'ext_rob', id from extras where nombre = 'Refresco prueba51';
select pg_temp.probar('Recepción no quita lo que anotó Cocina', 'recepcion', format($q$select count(*) from (select anular_extra(%L, 'no')) x$q$, pg_temp.id('ext_rob')), 'error');
select pg_temp.probar('Cocina quita su anotación el mismo día', 'cocina', format($q$select count(*) from (select anular_extra(%L, '')) x$q$, pg_temp.id('ext_rob')), 'funciona');
select pg_temp.probar('…ya no suma: $27', 'direccion', format($q$select case when extras_debe(%L) = 27 then 1 else 0 end$q$, :R), 'hay');
select pg_temp.probar('…y no se borró: queda anulada', 'direccion', format($q$select count(*) from extras where id = %L and anulado$q$, pg_temp.id('ext_rob')), 'hay');
update extras set creado = now() - interval '2 days' where nombre = 'Lavandería prueba51';
select pg_temp.probar('Días después, quien la anotó ya no la quita', 'servicio', $q$select count(*) from (select anular_extra((select id from extras where nombre = 'Lavandería prueba51'), 'error')) x$q$, 'error');
select pg_temp.probar('Dirección, días después, sin motivo, no', 'direccion', $q$select count(*) from (select anular_extra((select id from extras where nombre = 'Lavandería prueba51'), '')) x$q$, 'error');

-- ---------- Cobrar ----------
select pg_temp.probar('Recepción cobra $20 de extras por Zelle', 'recepcion', format($q$select count(*) from (select cobrar_extras(%L, jsonb_build_object('metodo', 'Zelle', 'monto', 20, 'referencia', 'EXTRA51A', 'comprobante', %L || '/extras.jpg'))) x$q$, :R, :R), 'funciona');
select pg_temp.probar('…el pago queda con tipo Extras', 'direccion', format($q$select count(*) from pagos where reserva_id = %L and tipo = 'Extras' and monto = 20$q$, :R), 'hay');
select pg_temp.probar('…el total y el pagado de la reserva no cambian (1000/1000)', 'direccion', format($q$select count(*) from reservas where id = %L and total = 1000 and pagado = 1000$q$, :R), 'hay');
select pg_temp.probar('No se cobra más de lo que falta ($7)', 'recepcion', format($q$select count(*) from (select cobrar_extras(%L, jsonb_build_object('metodo', 'Zelle', 'monto', 10, 'referencia', 'EXTRA51B', 'comprobante', %L || '/extras2.jpg'))) x$q$, :R, :R), 'error');
select pg_temp.probar('Cobrar los $7 que faltan en efectivo', 'admin', format($q$select case when x = 0 then 1 else 0 end from (select cobrar_extras(%L, jsonb_build_object('metodo', 'Efectivo USD', 'monto', 7, 'efectivo_lo_tiene', 'Recepción', 'comprobante', %L || '/recibo.jpg')) x) s$q$, :R, :R), 'funciona');
select pg_temp.probar('Sin comprobante, no', 'recepcion', format($q$select count(*) from (select cobrar_extras(%L, jsonb_build_object('metodo', 'Zelle', 'monto', 1, 'referencia', 'EXTRA51C'))) x$q$, :R), 'error');
select pg_temp.probar('Cocina no cobra', 'cocina', format($q$select count(*) from (select cobrar_extras(%L, jsonb_build_object('metodo', 'Zelle', 'monto', 1, 'referencia', 'EXTRA51D', 'comprobante', %L || '/x.jpg'))) x$q$, :R, :R), 'error');

-- ---------- Lo que ve el huésped ----------
-- portal_datos no lo puede llamar nadie del equipo directo (lo usan las funciones del portal): se revisa como dueño.
insert into resultados (prueba, quien, espera, obtuvo, ok)
select 'El portal trae la cuenta de extras: $27, falta $0, 2 cosas', 'portal', 'hay', d::text,
       (d->>'total')::numeric = 27 and (d->>'pendiente')::numeric = 0 and d::text not like '%pagado%' and jsonb_array_length(d->'items') = 2
from (select portal_datos('00000000-0000-0000-0000-000000005101')->'extras' d) x;
insert into resultados (prueba, quien, espera, obtuvo, ok)
select 'Una reserva sin extras trae la cuenta vacía', 'portal', 'hay', d::text, jsonb_array_length(d->'items') = 0 and (d->>'total')::numeric = 0
from (select portal_datos('00000000-0000-0000-0000-000000005102')->'extras' d) x;
select pg_temp.probar('Sin sesión no se llama portal_datos directo', 'anon', format($q$select length(portal_datos(%L)::text)$q$, :R), 'error');
select pg_temp.probar('Nadie del equipo lo llama directo', 'recepcion', format($q$select length(portal_datos(%L)::text)$q$, :R), 'error');
select pg_temp.probar('Queda en la bitácora', 'direccion', format($q$select count(*) from bitacora where tabla = 'extras' and reserva_id = %L$q$, :R), 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0051: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
