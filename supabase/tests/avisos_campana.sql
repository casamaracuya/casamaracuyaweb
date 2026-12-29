-- =====================================================================
--  Casa Maracuyá · Pruebas: la campanita del panel (migración 0054)
--
--  Qué prueba: que cada persona ve en la campanita solo sus avisos (por persona o por rol), no los
--  que hizo ella misma ni los que apagó, cuáles son nuevos, que marcar como vistos baja el numerito,
--  que nadie ve la campanita de otro y que no depende de lo que ya haya en producción.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','recepcion','cocina','sinrol'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0054-' || r || '@prueba.invalid' from usuarios where rol = r;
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

-- ---------- Datos de prueba (sin depender de producción; todo se deshace) ----------
delete from avisos_cola; delete from avisos_vistos; delete from avisos_preferencias;
insert into avisos_cola (tipo, para_roles, para_perfil, excluir_perfil, titulo, creado) values
  ('solicitud', '{recepcion,direccion}', null, null, 'Nueva solicitud: Ana', now() - interval '2 hours'),
  ('pago', '{direccion,recepcion}', null, pg_temp.uid('recepcion'), 'Pago registrado: Ana', now() - interval '1 hour'),
  ('tarea', '{}', pg_temp.uid('cocina'), null, 'Tarea para ti: Bienvenida', now() - interval '30 minutes'),
  ('menu_elegido', '{cocina}', null, null, 'Ana eligió su menú', now() - interval '10 minutes'),
  ('resumen', '{}', pg_temp.uid('direccion'), null, 'Hoy en Casa Maracuyá', now() - interval '5 minutes'),
  ('solicitud', '{recepcion}', null, null, 'Muy vieja', now() - interval '40 days');

-- ---------- Qué ve cada uno ----------
select pg_temp.probar('Dirección ve la solicitud, el pago y su resumen', 'direccion', $q$select count(*) from mis_avisos()$q$, '3');
select pg_temp.probar('Recepción no ve el pago que registró ella', 'recepcion', $q$select count(*) from mis_avisos() where titulo like 'Pago%'$q$, 'cero');
select pg_temp.probar('Recepción ve la solicitud', 'recepcion', $q$select count(*) from mis_avisos()$q$, '1');
select pg_temp.probar('Cocina ve su tarea y el menú elegido', 'cocina', $q$select count(*) from mis_avisos()$q$, '2');
select pg_temp.probar('Lo de hace más de 30 días ya no sale', 'recepcion', $q$select count(*) from mis_avisos() where titulo = 'Muy vieja'$q$, 'cero');
select pg_temp.probar('Sin rol no ve nada', 'sinrol', $q$select count(*) from mis_avisos()$q$, 'cero');
select pg_temp.probar('Sin sesión no entra', 'anon', $q$select count(*) from mis_avisos()$q$, 'error');
select pg_temp.probar('El más reciente sale primero', 'direccion', $q$select count(*) from (select titulo from mis_avisos() limit 1) x where titulo = 'Hoy en Casa Maracuyá'$q$, '1');

-- ---------- Nuevos y vistos ----------
select pg_temp.probar('Al principio todos son nuevos', 'direccion', $q$select count(*) from mis_avisos() where nuevo$q$, '3');
select pg_temp.probar('Abre la campanita: quedan vistos', 'direccion', $q$select 1 from (select avisos_marcar_vistos()) x$q$, 'funciona');
select pg_temp.probar('Ya no hay nuevos', 'direccion', $q$select count(*) from mis_avisos() where nuevo$q$, 'cero');
select pg_temp.probar('…pero siguen en la lista', 'direccion', $q$select count(*) from mis_avisos()$q$, '3');
select pg_temp.probar('A Recepción le siguen saliendo como nuevos', 'recepcion', $q$select count(*) from mis_avisos() where nuevo$q$, '1');
insert into avisos_cola (tipo, para_roles, titulo, creado) values ('confirmada', '{direccion}', 'Reserva confirmada: Ana', now() + interval '1 second');
select pg_temp.probar('Llega uno nuevo: el numerito vuelve a 1', 'direccion', $q$select count(*) from mis_avisos() where nuevo$q$, '1');

-- ---------- Avisos apagados y privacidad ----------
insert into avisos_preferencias (perfil_id, tipo, activo) values (pg_temp.uid('cocina'), 'menu_elegido', false);
select pg_temp.probar('Lo que apagó en su perfil no sale', 'cocina', $q$select count(*) from mis_avisos()$q$, '1');
select pg_temp.probar('No lee hasta cuándo vio otro', 'recepcion', $q$select count(*) from avisos_vistos$q$, 'error');
select pg_temp.probar('No escribe directo', 'recepcion', $q$select 1 from (select 1) x where (select count(*) from (insert into avisos_vistos (perfil_id) values (auth.uid()) returning 1) i) > 0$q$, 'error');
select pg_temp.probar('Sin rol no marca vistos', 'sinrol', $q$select 1 from (select avisos_marcar_vistos()) x$q$, 'funciona');
do $$ begin insert into resultados (prueba, quien, espera, obtuvo, ok) values ('…y no queda nada guardado', 'sistema', 'sí', '',
  not exists (select 1 from avisos_vistos where perfil_id = (select id from usuarios where rol = 'sinrol'))); end $$;

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0054: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
