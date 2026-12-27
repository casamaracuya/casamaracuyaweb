-- =====================================================================
--  Casa Maracuyá · Pruebas de cuentas por pagar y proveedores (migración 0046)
--
--  Qué prueba: que solo Dirección y Administración manejan proveedores y facturas; que se paga
--  completo o por partes sin pasarse; que cada pago es un gasto en la categoría de la factura;
--  que las monedas distintas se convierten con la tasa; y que anular exige motivo y no pagos.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','cocina','recepcion','operaciones'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0046-' || r || '@prueba.invalid' from usuarios where rol = r;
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
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('usd', gen_random_uuid()), ('ves', gen_random_uuid());
insert into cajas (id, nombre, moneda, tipo) values
  ((select v from ids where k = 'usd'), 'Cuenta prueba 46 $', 'USD', 'casa'),
  ((select v from ids where k = 'ves'), 'Cuenta prueba 46 Bs', 'VES', 'casa');
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
create function pg_temp.foto(r text) returns text language sql as $$ select (select id from usuarios where rol = r)::text || '/prueba46.jpg' $$;
create function pg_temp.cuenta(n text) returns text language sql as $$ select id::text from cuentas_pagar where numero = n $$;
grant execute on function pg_temp.id(text), pg_temp.foto(text), pg_temp.cuenta(text) to authenticated, anon;

-- ---------- Proveedores ----------
select pg_temp.probar('Dirección crea un proveedor', 'direccion', $q$select count(*) from (select guardar_proveedor('{"nombre":"Gas Falcón prueba","rif":"j-123","categoria":"servicios"}')) x$q$, 'hay');
select pg_temp.probar('…el RIF queda en mayúsculas', 'direccion', $q$select count(*) from proveedores where nombre = 'Gas Falcón prueba' and rif = 'J-123'$q$, 'hay');
select pg_temp.probar('Nombre repetido, no', 'direccion', $q$select count(*) from (select guardar_proveedor('{"nombre":"gas falcón prueba"}')) x$q$, 'error');
select pg_temp.probar('Recepción no crea proveedores', 'recepcion', $q$select count(*) from (select guardar_proveedor('{"nombre":"Otro"}')) x$q$, 'error');
select pg_temp.probar('Operaciones no ve proveedores', 'operaciones', $q$select count(*) from proveedores$q$, 'cero');
select pg_temp.probar('Nadie escribe directo', 'direccion', $q$with x as (insert into proveedores (nombre) values ('Directo') returning 1) select count(*) from x$q$, 'error');

-- ---------- Anotar facturas ----------
select pg_temp.probar('Factura de $85 de un proveedor que ya existe', 'direccion', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'Gas Falcón prueba', 'numero', 'P46-1', 'vence', current_date + 3, 'moneda', 'USD', 'monto', 85, 'categoria', 'servicios', 'concepto', 'Gas'))) x$q$, 'hay');
select pg_temp.probar('…no duplicó el proveedor', 'direccion', $q$select count(*) - 1 from proveedores where lower(nombre) = 'gas falcón prueba'$q$, 'cero');
select pg_temp.probar('Proveedor nuevo al anotar', 'admin', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'Ferretería prueba 46', 'numero', 'P46-2', 'vence', current_date + 10, 'moneda', 'VES', 'monto', 1000, 'categoria', 'mantenimiento'))) x$q$, 'hay');
select pg_temp.probar('Vence antes de la fecha, no', 'direccion', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'Gas Falcón prueba', 'fecha', current_date, 'vence', current_date - 1, 'moneda', 'USD', 'monto', 10, 'categoria', 'servicios'))) x$q$, 'error');
select pg_temp.probar('Sin categoría, no', 'direccion', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'Gas Falcón prueba', 'moneda', 'USD', 'monto', 10))) x$q$, 'error');
select pg_temp.probar('Operaciones no anota facturas', 'operaciones', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'X', 'moneda', 'USD', 'monto', 10, 'categoria', 'servicios'))) x$q$, 'error');
select pg_temp.probar('Recepción no ve las facturas', 'recepcion', $q$select count(*) from cuentas_pagar$q$, 'cero');

-- ---------- Pagar por partes ----------
select pg_temp.probar('Abona $40', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-1'), 'caja_origen', pg_temp.id('usd'), 'monto', 40, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('…queda abonada', 'direccion', $q$select count(*) from cuentas_pagar where numero = 'P46-1' and estado = 'abonada'$q$, 'hay');
select pg_temp.probar('Más de lo que falta ($50 de $45), no', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-1'), 'caja_origen', pg_temp.id('usd'), 'monto', 50, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'error');
select pg_temp.probar('Operaciones no paga', 'operaciones', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-1'), 'caja_origen', pg_temp.id('usd'), 'monto', 45, 'comprobante_path', pg_temp.foto('operaciones')))) x$q$, 'error');
select pg_temp.probar('Paga los $45 que faltan', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-1'), 'caja_origen', pg_temp.id('usd'), 'monto', 45, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('…queda pagada', 'direccion', $q$select count(*) from cuentas_pagar where numero = 'P46-1' and estado = 'pagada'$q$, 'hay');
select pg_temp.probar('…con 2 gastos en Servicios que suman $85', 'direccion', $q$select count(*) from (select count(*) n, sum(monto_cuenta) s from movimientos where cuenta_pagar_id::text = pg_temp.cuenta('P46-1') and tipo = 'gasto' and categoria = 'servicios') x where n = 2 and s = 85$q$, 'hay');
select pg_temp.probar('Pagada no se vuelve a pagar', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-1'), 'caja_origen', pg_temp.id('usd'), 'monto', 1, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'error');

-- ---------- Monedas distintas ----------
select pg_temp.probar('Factura en Bs. pagada con $5 a tasa 100: abona Bs. 500', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-2'), 'caja_origen', pg_temp.id('usd'), 'monto', 5, 'tasa', 100, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('…queda abonada con Bs. 500', 'direccion', $q$select count(*) from cuentas_pagar where numero = 'P46-2' and estado = 'abonada' and pagado_cuenta(id) = 500$q$, 'hay');
select pg_temp.probar('…el resto en Bs. desde la cuenta en Bs.', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-2'), 'caja_origen', pg_temp.id('ves'), 'monto', 500, 'tasa', 100, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'hay');
select pg_temp.probar('…queda pagada', 'direccion', $q$select count(*) from cuentas_pagar where numero = 'P46-2' and estado = 'pagada'$q$, 'hay');

-- ---------- Anular ----------
select pg_temp.probar('Con pagos no se anula', 'direccion', $q$select count(*) from (select anular_cuenta(pg_temp.cuenta('P46-1')::uuid, 'Llegó mal')) x$q$, 'error');
select pg_temp.probar('Otra factura', 'direccion', $q$select count(*) from (select anotar_cuenta(jsonb_build_object('proveedor_nombre', 'Gas Falcón prueba', 'numero', 'P46-3', 'vence', current_date + 5, 'moneda', 'USD', 'monto', 20, 'categoria', 'servicios'))) x$q$, 'hay');
select pg_temp.probar('Anular pide motivo', 'direccion', $q$select count(*) from (select anular_cuenta(pg_temp.cuenta('P46-3')::uuid, '')) x$q$, 'error');
select pg_temp.probar('Anular con motivo', 'direccion', $q$select count(*) from (select anular_cuenta(pg_temp.cuenta('P46-3')::uuid, 'Vino duplicada')) x$q$, 'funciona');
select pg_temp.probar('Anulada no se paga', 'direccion', $q$select count(*) from (select pagar_cuenta(jsonb_build_object('id', pg_temp.cuenta('P46-3'), 'caja_origen', pg_temp.id('usd'), 'monto', 20, 'comprobante_path', pg_temp.foto('direccion')))) x$q$, 'error');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'cuentas_pagar'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0046: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
