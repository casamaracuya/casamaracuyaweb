-- =====================================================================
--  Casa Maracuyá · Pruebas de nómina y gastos fijos (migración 0040)
--
--  Qué prueba: que solo Dirección y Administración manejan la nómina, que el pago
--  descuenta préstamos y adelantos bien, que no se paga dos veces el mismo período,
--  que el préstamo no cuenta como gasto, y que el responsable paga su gasto fijo.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0040-' || r || '@prueba.invalid' from usuarios where rol = r;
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




insert into tasas (fecha, eur, usd, fuente) values (current_date, 1015.21, 948.46, 'prueba') on conflict (fecha) do update set usd = 948.46;
create temp table ids (k text primary key, v text);
grant all on ids to authenticated;
create function pg_temp.foto(r text) returns text language sql as $$ select (select id from usuarios where rol = r)::text || '/prueba.jpg' $$;
create function pg_temp.id(k text) returns text language sql as $$ select v from ids where ids.k = $1 $$;
grant execute on function pg_temp.foto(text), pg_temp.id(text) to authenticated;

select pg_temp.probar('Cuentas de la casa', 'direccion', $q$with a as (select crear_caja('Zelle 40','USD','casa',null,null) v), b as (select crear_caja('Banco 40','VES','casa',null,null) v), r as (select crear_caja('','USD','empleado',(select id from usuarios where rol='operaciones'),null) v)
  insert into ids select 'zelle', v from a union all select 'banco', v from b union all select 'rob', v from r returning 1$q$, 'hay');
select pg_temp.probar('Aporte inicial', 'direccion', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','inyeccion','caja_destino',pg_temp.id('zelle'),'monto',2000,'comprobante_path',pg_temp.foto('direccion')))) x$q$, 'hay');

-- ---------- Personas ----------
select pg_temp.probar('Operaciones no maneja la nómina', 'operaciones', $q$select count(*) from (select guardar_persona('{"nombre":"Yo","sueldo_usd":1000}')) x$q$, 'error');
select pg_temp.probar('Administración agrega a Operaciones ($250, quincenal)', 'admin', $q$with c as (select guardar_persona(jsonb_build_object('perfil_id',(select id from usuarios where rol='operaciones'),'cargo','Operaciones','sueldo_usd',250,'frecuencia','quincenal')) v) insert into ids select 'per', v from c returning 1$q$, 'hay');
select pg_temp.probar('Y a alguien sin usuario', 'admin', $q$with c as (select guardar_persona('{"nombre":"Carmen","cargo":"Apoyo de limpieza","sueldo_usd":120,"frecuencia":"mensual"}') v) insert into ids select 'carmen', v from c returning 1$q$, 'hay');
select pg_temp.probar('La misma persona no se repite', 'admin', $q$select count(*) from (select guardar_persona(jsonb_build_object('perfil_id',(select id from usuarios where rol='operaciones'),'sueldo_usd',1))) x$q$, 'error');
select pg_temp.probar('Operaciones no ve la nómina', 'operaciones', $q$select count(*) from nomina_personas$q$, 'cero');
select pg_temp.probar('Cocina no ve la nómina', 'cocina', $q$select count(*) from nomina_personas$q$, 'cero');

-- ---------- Préstamo y adelanto ----------
select pg_temp.probar('Préstamo de $100 a $25 por pago', 'admin', $q$with c as (select dar_prestamo(jsonb_build_object('persona_id',pg_temp.id('per'),'tipo','prestamo','monto',100,'cuota',25,'caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin'))) v) insert into ids select 'pres', v from c returning 1$q$, 'hay');
select pg_temp.probar('Adelanto de $40', 'admin', $q$with c as (select dar_prestamo(jsonb_build_object('persona_id',pg_temp.id('per'),'tipo','adelanto','monto',40,'caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin'))) v) insert into ids select 'adel', v from c returning 1$q$, 'hay');
select pg_temp.probar('Préstamo sin comprobante no', 'admin', $q$select count(*) from (select dar_prestamo(jsonb_build_object('persona_id',pg_temp.id('per'),'monto',10,'caja_origen',pg_temp.id('zelle'),'comprobante_path',''))) x$q$, 'error');
select pg_temp.probar('El préstamo no cuenta como gasto', 'direccion', $q$select count(*) from movimientos where tipo = 'gasto'$q$, 'cero');
select pg_temp.probar('…pero sale de la cuenta (2 movimientos préstamo)', 'direccion', $q$select case when count(*) = 2 then 1 else 0 end from movimientos where tipo = 'prestamo' and caja_origen = pg_temp.id('zelle')::uuid$q$, 'hay');

-- ---------- Pagar ----------
select pg_temp.probar('Pagar la quincena: 125 − 25 − 40 = 60', 'admin', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('per'),'desde','2099-01-01','hasta','2099-01-15','caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin'),
  'descuentos', jsonb_build_array(jsonb_build_object('prestamo_id',pg_temp.id('pres'),'monto',25), jsonb_build_object('prestamo_id',pg_temp.id('adel'),'monto',40))))) x$q$, 'hay');
select pg_temp.probar('…el pago quedó en $60', 'direccion', $q$select count(*) from nomina_pagos where persona_id = pg_temp.id('per')::uuid and sueldo = 125 and neto_usd = 60$q$, 'hay');
select pg_temp.probar('…es un gasto de Sueldos por $60', 'direccion', $q$select count(*) from movimientos where tipo = 'gasto' and categoria = 'sueldos' and monto = 60$q$, 'hay');
select pg_temp.probar('…el préstamo bajó a $75 y el adelanto a 0', 'direccion', $q$select count(*) from nomina_prestamos where (id = pg_temp.id('pres')::uuid and saldo = 75) or (id = pg_temp.id('adel')::uuid and saldo = 0) having count(*) = 2$q$, 'hay');
select pg_temp.probar('No se paga dos veces el mismo período', 'admin', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('per'),'desde','2099-01-01','hasta','2099-01-15','caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin')))) x$q$, 'error');
select pg_temp.probar('No se descuenta más de lo que debe', 'admin', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('per'),'desde','2099-01-16','hasta','2099-01-31','caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin'),'descuentos',jsonb_build_array(jsonb_build_object('prestamo_id',pg_temp.id('pres'),'monto',80))))) x$q$, 'error');
select pg_temp.probar('Un ajuste sin motivo no', 'admin', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('per'),'desde','2099-01-16','hasta','2099-01-31','ajuste',20,'caja_origen',pg_temp.id('zelle'),'comprobante_path',pg_temp.foto('admin')))) x$q$, 'error');
select pg_temp.probar('Pago en bolívares con bono', 'admin', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('per'),'desde','2099-01-16','hasta','2099-01-31','ajuste',10,'motivo','Bono de fin de año','caja_origen',pg_temp.id('banco'),'comprobante_path',pg_temp.foto('admin')))) x$q$, 'funciona');
select pg_temp.probar('Operaciones no paga nómina', 'operaciones', $q$select count(*) from (select pagar_nomina(jsonb_build_object('persona_id',pg_temp.id('carmen'),'desde','2099-01-01','hasta','2099-01-31','caja_origen',pg_temp.id('rob'),'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'error');

-- ---------- Gastos fijos ----------
select pg_temp.probar('Administración agrega Internet a cargo de Operaciones', 'admin', $q$with c as (select guardar_gasto_fijo(jsonb_build_object('nombre','Internet','categoria','servicios','monto_aprox',40,'dia_mes',5,'responsable',(select id from usuarios where rol='operaciones'))) v) insert into ids select 'inet', v from c returning 1$q$, 'hay');
select pg_temp.probar('Operaciones no agrega gastos fijos', 'operaciones', $q$select count(*) from (select guardar_gasto_fijo('{"nombre":"Luz","categoria":"servicios","dia_mes":20}')) x$q$, 'error');
select pg_temp.probar('El responsable ve su gasto fijo', 'operaciones', $q$select count(*) from gastos_fijos$q$, 'hay');
select pg_temp.probar('Cocina no lo ve', 'cocina', $q$select count(*) from gastos_fijos$q$, 'cero');
select pg_temp.probar('Le asignan $100 al responsable', 'admin', $q$select count(*) from (select registrar_movimiento(jsonb_build_object('tipo','asignacion','caja_origen',pg_temp.id('zelle'),'caja_destino',pg_temp.id('rob'),'monto',100,'comprobante_path',pg_temp.foto('admin')))) x$q$, 'hay');
select pg_temp.probar('El responsable paga Internet de enero desde su caja', 'operaciones', $q$select count(*) from (select pagar_gasto_fijo(jsonb_build_object('gasto_fijo_id',pg_temp.id('inet'),'mes','2099-01','caja_origen',pg_temp.id('rob'),'monto',40,'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'hay');
select pg_temp.probar('…queda marcado enero', 'direccion', $q$select count(*) from movimientos where gasto_fijo_id = pg_temp.id('inet')::uuid and mes_fijo = '2099-01' and categoria = 'servicios' and concepto = 'Internet'$q$, 'hay');
select pg_temp.probar('No se paga dos veces el mismo mes', 'operaciones', $q$select count(*) from (select pagar_gasto_fijo(jsonb_build_object('gasto_fijo_id',pg_temp.id('inet'),'mes','2099-01','caja_origen',pg_temp.id('rob'),'monto',40,'comprobante_path',pg_temp.foto('operaciones')))) x$q$, 'error');
select pg_temp.probar('Cocina no paga un gasto fijo ajeno', 'cocina', $q$select count(*) from (select pagar_gasto_fijo(jsonb_build_object('gasto_fijo_id',pg_temp.id('inet'),'mes','2099-02','caja_origen',pg_temp.id('rob'),'monto',40,'comprobante_path',pg_temp.foto('cocina')))) x$q$, 'error');
select pg_temp.probar('Queda en la bitácora', 'direccion', $q$select count(*) from bitacora where tabla = 'nomina_pagos'$q$, 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0040: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
