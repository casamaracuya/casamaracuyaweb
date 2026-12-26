-- =====================================================================
--  Casa Maracuyá · Pruebas: la ficha del cliente que vuelve (migración 0044)
--
--  Qué prueba: que al volver, la ficha de la estadía nueva llega con lo de su última estadía
--  firmada (sin mostrar la C.I. completa), una sola vez, sin firmar sola, sin pisar lo que ya
--  cambió y nunca con datos de otro cliente.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','cocina','recepcion'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0044-' || r || '@prueba.invalid' from usuarios where rol = r;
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
-- Un cliente que ya vino (estadía de 2098, firmada) y vuelve en 2099. Otro cliente sin historia.
insert into huespedes (id, nombre, telefono) values
  ('00000000-0000-0000-0000-000000000044', 'Luis Vuelvetest', '+58 400 000 0044'),
  ('00000000-0000-0000-0000-000000000045', 'Eva Nuevatest', '+58 400 000 0045');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, mascota, ocupantes, emergencia_nombre, emergencia_telefono, vehiculos, bebidas, requerimientos, mascota_nombre, ficha_firmada, ficha_partes) values
  ('00000000-0000-0000-0000-000000004401', '00000000-0000-0000-0000-000000000044', 'plena', 3, date '2098-03-01', date '2098-03-04', 'finalizada', 'WhatsApp', true,
   '[{"nombre":"Luis Vuelvetest","documento":"V-111","edad":""},{"nombre":"Rosa","documento":"V-222","edad":""},{"nombre":"Tito","documento":"","edad":"8"}]',
   'Marta', '+58 400 111 1111', '{"Toyota blanca"}', 'Cerveza, vino', 'Cuna', 'Toby', now() - interval '300 days', '{1,2,3,4,5}');
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal, mascota) values
  ('00000000-0000-0000-0000-000000004402', '00000000-0000-0000-0000-000000000044', 'plena', 3, date '2099-10-01', date '2099-10-04', 'confirmada', 'WhatsApp', false),
  ('00000000-0000-0000-0000-000000004403', '00000000-0000-0000-0000-000000000045', 'esencial', 2, date '2099-11-01', date '2099-11-03', 'confirmada', 'WhatsApp', false);
create temp table loc as select
  (select localizador from reservas where id = '00000000-0000-0000-0000-000000004402') vuelve,
  (select localizador from reservas where id = '00000000-0000-0000-0000-000000004403') nueva;
grant all on loc to authenticated, anon;

-- ---------- Vuelve: la ficha llega llena ----------
select pg_temp.probar('Al entrar, llegan sus acompañantes', 'anon', $q$select count(*) from (select portal_entrar((select vuelve from loc), 'Vuelvetest') j) s where jsonb_array_length(j->'ficha'->'ocupantes') = 3$q$, 'hay');
select pg_temp.probar('…con la C.I. enmascarada', 'anon', $q$select count(*) from (select portal_entrar((select vuelve from loc), 'Vuelvetest') j) s where (j->'ficha'->'ocupantes')::text like '%V-111%'$q$, 'cero');
select pg_temp.probar('…su contacto de emergencia y bebidas', 'anon', $q$select count(*) from (select portal_entrar((select vuelve from loc), 'Vuelvetest') j) s where j->'ficha'->>'emergencia_nombre' = 'Marta' and j->'ficha'->>'bebidas' = 'Cerveza, vino'$q$, 'hay');
select pg_temp.probar('…y avisa que viene de antes', 'anon', $q$select count(*) from (select portal_entrar((select vuelve from loc), 'Vuelvetest') j) s where (j->'ficha'->>'de_antes')::boolean$q$, 'hay');
select pg_temp.probar('No trae mascota esta vez: no se copia', 'direccion', $q$select count(*) from reservas where id = '00000000-0000-0000-0000-000000004402' and mascota_nombre = ''$q$, 'hay');
select pg_temp.probar('Nada se firma solo', 'direccion', $q$select count(*) from reservas where id = '00000000-0000-0000-0000-000000004402' and ficha_firmada is null and ficha_partes = '{}'$q$, 'hay');
update reservas set bebidas = 'Agua' where id = '00000000-0000-0000-0000-000000004402';
select pg_temp.probar('…si ya cambió algo, no lo pisa', 'anon', $q$select count(*) from (select portal_entrar((select vuelve from loc), 'Vuelvetest') j) s where j->'ficha'->>'bebidas' = 'Agua'$q$, 'hay');

-- ---------- Cliente nuevo: nada que copiar ----------
select pg_temp.probar('Cliente nuevo: ficha vacía', 'anon', $q$select count(*) from (select portal_entrar((select nueva from loc), 'Nuevatest') j) s where jsonb_array_length(j->'ficha'->'ocupantes') = 0 and not (j->'ficha'->>'de_antes')::boolean$q$, 'hay');
select pg_temp.probar('No copia de otro cliente', 'direccion', $q$select count(*) from reservas where id = '00000000-0000-0000-0000-000000004403' and ficha_de is not null$q$, 'cero');
select pg_temp.probar('Apellido equivocado: no copia nada', 'anon', $q$select count(*) from (select portal_entrar((select nueva from loc), 'Vuelvetest') j) s where (j->>'ok')::boolean$q$, 'cero');
select pg_temp.probar('Nadie llama la copia directo', 'anon', $q$select count(*) from (select ficha_de_antes('00000000-0000-0000-0000-000000004403') x) s where x$q$, 'error');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0044: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
