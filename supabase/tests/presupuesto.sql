-- =====================================================================
--  Casa Maracuyá · Pruebas del presupuesto (migración 0025)
--
--  Qué prueba: que al cobrar con una cotización se comparen también las
--  personas (0025), y que la cotización guarde los bebés, las notas y de
--  cuál cotización viene cuando se modifica (0026).
--
--  Es seguro correrlo en producción: todo pasa dentro de una transacción que
--  SIEMPRE se deshace al final. Usa fechas del año 2099.
--
--  Cómo correrlo: después de 0026, Supabase > SQL Editor > New query > pega todo > Run.
--  El resultado aparece como un mensaje que empieza por «PRUEBAS 0026».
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
    insert into auth.users (id, email) select id, 'prueba0025-' || r || '@prueba.invalid' from usuarios where rol = r;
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


create temp table ids as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() c, gen_random_uuid() d;
grant select on ids to authenticated;
create temp table cot (k text, codigo text);
grant select on cot to authenticated;
-- Las cotizaciones las hace Recepción.
select set_config('request.jwt.claims', json_build_object('sub', (select id from usuarios where rol = 'recepcion'), 'role', 'authenticated')::text, true);
insert into cot select 'seis', guardar_cotizacion('{"nombre":"Prueba 0025 seis","llegada":"2099-06-10","salida":"2099-06-12","noches":2,"personas":6,"totales":{"esencial":540}}')->>'codigo';
insert into cot select 'seis2', guardar_cotizacion('{"nombre":"Prueba 0025 seis2","llegada":"2099-06-20","salida":"2099-06-22","noches":2,"personas":6,"totales":{"esencial":540}}')->>'codigo';
insert into cot select 'sin', guardar_cotizacion('{"nombre":"Prueba 0025 sin","llegada":"2099-06-25","salida":"2099-06-27","noches":2,"totales":{"esencial":540}}')->>'codigo';
select set_config('request.jwt.claims', '', true);

select pg_temp.probar('Cotización para 6 y reserva para 6: queda confirmada', 'recepcion', $q$
  select case when (crear_reserva_pagada((select a from ids), jsonb_build_object('nombre','Prueba 0025 A','telefono','+58 400 111 0025','email','p0025a@prueba.invalid',
    'plan','esencial','personas',6,'llegada','2099-06-10','salida','2099-06-12','metodo','Zelle','monto',540,'referencia','PRUEBA-0025-A',
    'comprobante',(select a from ids)::text || '/x.jpg','cotizacion',(select codigo from cot where k = 'seis')))->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('Cotización para 6 y reserva para 8 sin motivo: se rechaza', 'recepcion', $q$
  select count(*) from (select crear_reserva_pagada((select b from ids), jsonb_build_object('nombre','Prueba 0025 B','telefono','+58 400 222 0025','email','p0025b@prueba.invalid',
    'plan','esencial','personas',8,'llegada','2099-06-20','salida','2099-06-22','metodo','Zelle','monto',540,'referencia','PRUEBA-0025-B',
    'comprobante',(select b from ids)::text || '/x.jpg','cotizacion',(select codigo from cot where k = 'seis2')))) x$q$, 'error');
select pg_temp.probar('…con motivo: queda en espera de aprobación', 'recepcion', $q$
  select case when (crear_reserva_pagada((select b from ids), jsonb_build_object('nombre','Prueba 0025 B','telefono','+58 400 222 0025','email','p0025b@prueba.invalid',
    'plan','esencial','personas',8,'llegada','2099-06-20','salida','2099-06-22','metodo','Zelle','monto',540,'referencia','PRUEBA-0025-B',
    'comprobante',(select b from ids)::text || '/x.jpg','cotizacion',(select codigo from cot where k = 'seis2'),'motivo','Se sumaron 2 personas'))->>'pendiente')::boolean then 1 else 0 end$q$, 'hay');
select pg_temp.probar('…y la diferencia dice «personas»', 'direccion', $q$select count(*) from aprobaciones where reserva_id = (select b from ids) and 'personas' = any(diferencias) and detalle like '%6 personas%'$q$, 'hay');
select pg_temp.probar('Una cotización vieja sin personas no se compara', 'recepcion', $q$
  select case when (crear_reserva_pagada((select c from ids), jsonb_build_object('nombre','Prueba 0025 C','telefono','+58 400 333 0025','email','p0025c@prueba.invalid',
    'plan','esencial','personas',8,'llegada','2099-06-25','salida','2099-06-27','metodo','Zelle','monto',540,'referencia','PRUEBA-0025-C',
    'comprobante',(select c from ids)::text || '/x.jpg','cotizacion',(select codigo from cot where k = 'sin')))->>'confirmada')::boolean then 1 else 0 end$q$, 'hay');


-- ---------- 0026: la cotización guarda bebés, notas y de cuál viene ----------
select set_config('request.jwt.claims', json_build_object('sub', (select id from usuarios where rol = 'recepcion'), 'role', 'authenticated')::text, true);
insert into cot select 'nueva', guardar_cotizacion(jsonb_build_object('nombre','Prueba 0026','llegada','2099-07-01','salida','2099-07-03','noches',2,'personas',6,'bebes',1,
  'notas','Nota uno' || chr(10) || 'Nota dos','basada_en',(select codigo from cot where k = 'seis'),'totales','{"esencial":600}'::jsonb))->>'codigo';
select set_config('request.jwt.claims', '', true);
select pg_temp.probar('La cotización guarda los bebés', 'recepcion', $q$select count(*) from cotizaciones where codigo = (select codigo from cot where k = 'nueva') and bebes = 1$q$, 'hay');
select pg_temp.probar('…las notas como se escribieron', 'recepcion', $q$select count(*) from cotizaciones where codigo = (select codigo from cot where k = 'nueva') and notas = 'Nota uno' || chr(10) || 'Nota dos'$q$, 'hay');
select pg_temp.probar('…y de cuál cotización viene', 'recepcion', $q$select count(*) from cotizaciones c join cotizaciones o on o.id = c.basada_en where c.codigo = (select codigo from cot where k = 'nueva') and o.codigo = (select codigo from cot where k = 'seis')$q$, 'hay');
select pg_temp.probar('La original no cambia: sigue para 6 personas y sin notas', 'recepcion', $q$select count(*) from cotizaciones where codigo = (select codigo from cot where k = 'seis') and personas = 6 and notas is null and basada_en is null$q$, 'hay');
select pg_temp.probar('Más de 2 bebés no se aceptan (del tercero en adelante son personas)', 'recepcion', $q$select count(*) from (select guardar_cotizacion('{"nombre":"Prueba 0026 b","noches":2,"personas":4,"bebes":3,"totales":{"esencial":500}}')) x$q$, 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0026: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
