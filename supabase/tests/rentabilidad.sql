-- =====================================================================
--  Casa Maracuyá · Pruebas: el huésped elige su menú (migración 0043)
--
--  Qué prueba: que un gasto se puede marcar «para esta estadía» solo por quien lo registró,
--  Dirección o Administración; que solo vale en gastos y en reservas que son estadías; que se
--  puede desmarcar y que queda en la bitácora.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina','recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0048-' || r || '@prueba.invalid' from usuarios where rol = r;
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
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000048', 'Ana Rentatest', '+58 400 000 0048');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal) values
  ('00000000-0000-0000-0000-000000004801', '00000000-0000-0000-0000-000000000048', 'plena', 4, date '2099-10-01', date '2099-10-04', 'confirmada', 'WhatsApp'),
  ('00000000-0000-0000-0000-000000004802', '00000000-0000-0000-0000-000000000048', 'plena', 4, date '2099-11-01', date '2099-11-04', 'nueva', 'WhatsApp');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;
insert into ids values ('caja_rob', gen_random_uuid()), ('caja_casa', gen_random_uuid()), ('g_rob', gen_random_uuid()), ('g_casa', gen_random_uuid()), ('aporte', gen_random_uuid());
insert into cajas (id, nombre, moneda, tipo, dueno) values
  ((select v from ids where k = 'caja_rob'), 'Caja prueba 48', 'USD', 'empleado', (select id from usuarios where rol = 'operaciones')),
  ((select v from ids where k = 'caja_casa'), 'Cuenta prueba 48', 'USD', 'casa', null);
insert into movimientos (id, tipo, fecha, caja_origen, caja_destino, monto, monto_usd, categoria, concepto, comprobante_path) values
  ((select v from ids where k = 'g_rob'), 'gasto', current_date, (select v from ids where k = 'caja_rob'), null, 180, 180, 'comida', 'Mercado del grupo', 'x/prueba48-1'),
  ((select v from ids where k = 'g_casa'), 'gasto', current_date, (select v from ids where k = 'caja_casa'), null, 50, 50, 'comida', 'Otro gasto', 'x/prueba48-2'),
  ((select v from ids where k = 'aporte'), 'inyeccion', current_date, null, (select v from ids where k = 'caja_casa'), 500, 500, null, 'Aporte', 'x/prueba48-3');
create function pg_temp.id(k text) returns text language sql as $$ select v::text from ids where k = $1 $$;
grant execute on function pg_temp.id(text) to authenticated, anon;
\set R '''00000000-0000-0000-0000-000000004801'''
\set N '''00000000-0000-0000-0000-000000004802'''

-- ---------- Quién marca ----------
select pg_temp.probar('Robert marca su gasto para la estadía', 'operaciones', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_rob'), :R), 'funciona');
select pg_temp.probar('…queda marcado', 'direccion', format($q$select count(*) from movimientos where id = %L and reserva_id = %L$q$, pg_temp.id('g_rob'), :R), 'hay');
select pg_temp.probar('Robert no marca un gasto de otra caja', 'operaciones', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), :R), 'error');
select pg_temp.probar('Cocina no marca gastos', 'cocina', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_rob'), :R), 'error');
select pg_temp.probar('Recepción no marca gastos', 'recepcion', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), :R), 'error');
select pg_temp.probar('Sin sesión no marca', 'anon', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), :R), 'error');
select pg_temp.probar('Administración marca cualquier gasto', 'admin', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), :R), 'funciona');
select pg_temp.probar('Nadie escribe directo', 'direccion', format($q$with x as (update movimientos set reserva_id = null where id = %L returning 1) select count(*) from x$q$, pg_temp.id('g_casa')), 'error');

-- ---------- Qué se puede marcar ----------
select pg_temp.probar('Un aporte no se marca para una estadía', 'direccion', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('aporte'), :R), 'error');
select pg_temp.probar('Una solicitud no es una estadía', 'direccion', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), :N), 'error');
select pg_temp.probar('Una reserva que no existe, no', 'direccion', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, pg_temp.id('g_casa'), gen_random_uuid()), 'error');
select pg_temp.probar('Un gasto que no existe, no', 'direccion', format($q$select count(*) from (select marcar_gasto_estadia(%L, %L)) x$q$, gen_random_uuid(), :R), 'error');
select pg_temp.probar('Desmarcar (null)', 'admin', format($q$select count(*) from (select marcar_gasto_estadia(%L, null)) x$q$, pg_temp.id('g_casa')), 'funciona');
select pg_temp.probar('…queda sin estadía', 'direccion', format($q$select count(*) from movimientos where id = %L and reserva_id is not null$q$, pg_temp.id('g_casa')), 'cero');

-- ---------- Quién ve la marca ----------
select pg_temp.probar('Robert ve su gasto marcado', 'operaciones', format($q$select count(*) from movimientos where reserva_id = %L$q$, :R), 'hay');
select pg_temp.probar('Cocina no ve gastos marcados', 'cocina', format($q$select count(*) from movimientos where reserva_id = %L$q$, :R), 'cero');
select pg_temp.probar('Queda en la bitácora', 'direccion', format($q$select count(*) from bitacora where tabla = 'movimientos' and reserva_id = %L$q$, :R), 'hay');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0048: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
