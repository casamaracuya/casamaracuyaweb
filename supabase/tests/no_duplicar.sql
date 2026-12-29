-- =====================================================================
--  Casa Maracuyá · Pruebas: no duplicar reservas al reintentar (migración 0057)
--
--  Qué prueba: que si un cobro queda esperando aprobación y se vuelve a intentar la misma reserva
--  (misma persona, mismas fechas), no se crea otra igual; y que otra persona u otras fechas sí se puede.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0057-' || r || '@prueba.invalid' from usuarios where rol = r;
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
create function pg_temp.reserva(p_id uuid, p_tel text, p_dia int, p_ref text) returns text language sql as $$
  select crear_reserva_pagada(p_id, jsonb_build_object('nombre','Prueba 0057','telefono',p_tel,'plan','plena','personas',6,
    'llegada',(current_date + p_dia)::text,'salida',(current_date + p_dia + 2)::text,'total',900,'motivo','Reserva vieja de diciembre',
    'metodo','Zelle','monto',630,'referencia',p_ref,'comprobante',p_id::text || '/x.jpg'))->>'pendientes';
$$;
grant execute on function pg_temp.reserva(uuid, text, int, text) to authenticated;

select pg_temp.probar('Primer intento: queda esperando aprobación', 'recepcion', $q$select pg_temp.reserva((select a from ids), '+58 400 555 0057', 400, 'P0057-A')::int$q$, '1');
select pg_temp.probar('Se reintenta igual: no se crea otra', 'recepcion', $q$select pg_temp.reserva((select b from ids), '+58 400 555 0057', 400, 'P0057-B')::int$q$, 'error');
select pg_temp.probar('Fechas que se cruzan (un día después): tampoco', 'recepcion', $q$select pg_temp.reserva((select b from ids), '+58 400 555 0057', 401, 'P0057-B')::int$q$, 'error');
select pg_temp.probar('La misma persona en otras fechas: sí', 'recepcion', $q$select pg_temp.reserva((select b from ids), '+58 400 555 0057', 420, 'P0057-B')::int$q$, '1');
select pg_temp.probar('Otra persona en esas fechas (sigue en espera): sí', 'recepcion', $q$select pg_temp.reserva((select c from ids), '+58 400 666 0057', 400, 'P0057-C')::int$q$, '1');
do $$ begin
  insert into resultados (prueba, quien, espera, obtuvo, ok) select 'Quedó una sola reserva de esa persona en esas fechas', 'sistema', 'sí', count(*)::text, count(*) = 1
    from reservas r join huespedes h on h.id = r.huesped_id where h.tel_norm = right(regexp_replace('+58 400 555 0057', '\D', '', 'g'), 10) and r.llegada = current_date + 400;
end $$;

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0057: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
