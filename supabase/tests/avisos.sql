-- =====================================================================
--  Casa Maracuyá · Pruebas: avisos al teléfono (migración 0052)
--
--  Qué prueba: que cada evento encola el aviso para los roles correctos, que quien hace la acción no
--  recibe su propio aviso, que se respetan los avisos apagados, que nadie del equipo lee la cola, la
--  configuración ni teléfonos ajenos, el resumen de las 7 am y que lo vencido se limpia.
-- =====================================================================
begin;

create temp table resultados (n serial, prueba text, quien text, espera text, obtuvo text, ok boolean);
create temp table usuarios (rol text primary key, id uuid);
grant all on resultados, usuarios to authenticated, anon;
grant usage, select on sequence resultados_n_seq to authenticated, anon;

do $$
declare r text;
begin
  foreach r in array array['direccion','admin','operaciones','cocina','recepcion','servicio','limpieza','mantenimiento','sinrol'] loop
    insert into usuarios values (r, gen_random_uuid());
    insert into auth.users (id, email) select id, 'prueba0052-' || r || '@prueba.invalid' from usuarios where rol = r;
    update perfiles set roles = case when r = 'sinrol' then '{}' else array[r]::rol_equipo[] end where id = (select id from usuarios where rol = r);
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

create function pg_temp.chk(p_prueba text, p_ok boolean, p_obt text default '') returns void language sql as $$
  insert into resultados (prueba, quien, espera, obtuvo, ok) values (p_prueba, 'sistema', 'sí', coalesce(p_obt, ''), coalesce(p_ok, false));
$$;
create function pg_temp.uid(r text) returns uuid language sql as $$ select id from usuarios where rol = r $$;
create function pg_temp.como(r text) returns void language sql as $$
  select set_config('request.jwt.claims', case when r is null then '' else json_build_object('sub', pg_temp.uid(r), 'role', 'authenticated')::text end, true);
$$;
-- Quiénes recibirían cada aviso (roles de los perfiles suscritos), según avisos_a_enviar.
create function pg_temp.para(p_tipo text) returns text language sql as $$
  select coalesce(string_agg(distinct u.rol, ',' order by u.rol), '') from avisos_a_enviar(1000) a
  join avisos_suscripciones s on s.endpoint = a.endpoint join usuarios u on u.id = s.perfil_id where a.tipo = p_tipo;
$$;

-- ---------- Datos de prueba ----------
-- La prueba no depende de lo que ya haya en producción (todo se deshace al final):
-- configuración vacía, sin avisos en cola, sin teléfonos ni preferencias ni tareas pendientes reales.
update avisos_config set url = null, vapid_publica = null, vapid_privada = null where id = 1;
delete from avisos_suscripciones; delete from avisos_preferencias; delete from avisos_dispositivos;
update tareas set hecha = true where not hecha;
delete from avisos_cola;
insert into avisos_suscripciones (perfil_id, endpoint, p256dh, auth)
  select id, 'https://push.prueba.invalid/' || rol, 'k', 'a' from usuarios where rol <> 'sinrol';
insert into huespedes (id, nombre, telefono) values ('00000000-0000-0000-0000-000000000052', 'Bea Avisotest', '+58 400 000 0052');
\set R '''00000000-0000-0000-0000-000000005201'''

-- ---------- Solicitud nueva (la crea el huésped desde la web) ----------
insert into reservas (id, huesped_id, plan, personas, llegada, salida, estado, canal)
  values (:R, '00000000-0000-0000-0000-000000000052', 'plena', 4, date '2099-10-01', date '2099-10-04', 'nueva', 'Web');
select pg_temp.chk('Una solicitud nueva ya no avisa (la atiende Dirección por WhatsApp, 0055)', not exists (select 1 from avisos_cola where tipo = 'solicitud'));
select pg_temp.como('recepcion'); update reservas set estado = 'confirmada' where id = :R; select pg_temp.como(null);
select pg_temp.chk('Confirmada: lleva nombre y fechas y abre la reserva',
  exists (select 1 from avisos_cola where tipo = 'confirmada' and titulo = 'Reserva confirmada: Bea' and cuerpo = '1–4 oct' and url = '/admin/reservas?res=' || :R),
  (select titulo || ' | ' || cuerpo || ' | ' || url from avisos_cola where tipo = 'confirmada'));
select pg_temp.chk('El aviso no lleva el teléfono del huésped', not exists (select 1 from avisos_cola where titulo || cuerpo like '%0052%'));

-- ---------- Confirmada, pago y cobro por aprobar; quien registra no se avisa a sí mismo ----------
select pg_temp.como('recepcion');
insert into pagos (reserva_id, monto, metodo, tipo) values (:R, 100, 'Zelle', 'Pago');
select pg_temp.como(null);
select pg_temp.chk('Confirmada → solo Dirección (Recepción la confirmó)', pg_temp.para('confirmada') = 'direccion', pg_temp.para('confirmada'));
select pg_temp.chk('Pago → solo Dirección (Recepción lo registró)', pg_temp.para('pago') = 'direccion', pg_temp.para('pago'));
insert into aprobaciones (reserva_id, pago, diferencias, motivo) values (:R, '{}', '{total}', 'Descuento acordado');
select pg_temp.chk('Cobro por aprobar → Dirección y Administración', pg_temp.para('aprobacion') = 'admin,direccion', pg_temp.para('aprobacion'));
update reservas set estado = 'confirmada' where id = :R;
select pg_temp.chk('Guardar sin cambiar el estado no repite el aviso', (select count(*) from avisos_cola where tipo = 'confirmada') = 1);

-- ---------- Ficha y menú ----------
insert into fichas_firmas (reserva_id, imagen, nombre, documento, huella) values (:R, 'x', 'Bea Avisotest', 'V-1', 'h');
select pg_temp.chk('Ficha firmada → Recepción y Cocina', pg_temp.para('ficha') = 'cocina,recepcion', pg_temp.para('ficha'));
insert into menus (reserva_id) values (:R) on conflict do nothing;
update menus set estado = 'por_aprobar' where reserva_id = :R;
select pg_temp.chk('Menú enviado → Dirección', pg_temp.para('menu_por_aprobar') = 'direccion', pg_temp.para('menu_por_aprobar'));
update menus set estado = 'devuelto', nota_direccion = 'Cambiar el postre' where reserva_id = :R;
select pg_temp.chk('Menú devuelto → Cocina, con la nota', pg_temp.para('menu_resuelto') = 'cocina'
  and exists (select 1 from avisos_cola where tipo = 'menu_resuelto' and cuerpo = 'Cambiar el postre'), pg_temp.para('menu_resuelto'));
insert into menu_plan (reserva_id, fecha, comida) values (:R, date '2099-10-02', 'almuerzo');
update menu_plan set elegido = '[{"cuantos":4}]' where reserva_id = :R;
select pg_temp.chk('El huésped eligió su menú → Cocina', pg_temp.para('menu_elegido') = 'cocina', pg_temp.para('menu_elegido'));

-- ---------- Tareas y daños ----------
select pg_temp.como('recepcion');
insert into tareas (area, titulo, asignada_a, para) values ('limpieza', 'Toallas extra a la habitación 2', pg_temp.uid('servicio'), current_date);
insert into tareas (area, titulo, para) values ('mantenimiento', 'Revisar la bomba', current_date + 1);
insert into tareas (area, titulo, dano) values ('mantenimiento', 'Lámpara rota en la terraza', true);
select pg_temp.como(null);
select pg_temp.chk('Tarea asignada → solo esa persona', (select count(*) from avisos_a_enviar(1000) a join avisos_cola c on c.id = a.aviso_id
  where c.titulo like 'Tarea para ti: Toallas%' and a.endpoint = 'https://push.prueba.invalid/servicio') = 1
  and (select count(*) from avisos_a_enviar(1000) a join avisos_cola c on c.id = a.aviso_id where c.titulo like 'Tarea para ti: Toallas%') = 1);
select pg_temp.chk('Tarea sin persona → su área', exists (select 1 from avisos_a_enviar(1000) a join avisos_cola c on c.id = a.aviso_id
  where c.titulo = 'Nueva tarea: Revisar la bomba' and c.cuerpo = 'Para mañana' and a.endpoint like '%/mantenimiento'));
select pg_temp.chk('Daño → Mantenimiento, Operaciones y Dirección', pg_temp.para('dano') = 'direccion,mantenimiento,operaciones', pg_temp.para('dano'));

-- ---------- Avisos apagados ----------
select pg_temp.probar('Dirección apaga los avisos de pagos', 'direccion', $q$select 1 from (select guardar_preferencia_aviso('pago', false)) x$q$, 'funciona');
select pg_temp.chk('Ya no le llega el aviso de pago', pg_temp.para('pago') = '', pg_temp.para('pago'));
select pg_temp.probar('Un aviso que no existe se rechaza', 'direccion', $q$select 1 from (select guardar_preferencia_aviso('cualquiera', false)) x$q$, 'error');
select pg_temp.probar('Ve sus preferencias', 'direccion', $q$select count(*) from avisos_preferencias$q$, 'hay');
select pg_temp.probar('No ve las de otros', 'recepcion', $q$select count(*) from avisos_preferencias$q$, 'cero');

-- ---------- Nadie del equipo lee la cola ni la configuración ni llama lo interno ----------
select pg_temp.probar('No lee la cola', 'direccion', $q$select count(*) from avisos_cola$q$, 'error');
select pg_temp.probar('No lee las llaves', 'direccion', $q$select count(*) from avisos_config$q$, 'error');
select pg_temp.probar('No ve a quién se envía', 'direccion', $q$select count(*) from avisos_a_enviar(10)$q$, 'error');
select pg_temp.probar('No marca enviados', 'admin', $q$select 1 from (select avisos_marcar(now(), '{}', '{}', '{}')) x$q$, 'error');
select pg_temp.probar('No encola avisos a mano', 'recepcion', $q$select 1 from (select encolar_aviso('pago', '{direccion}', null, 'x', 'x', '/admin')) x$q$, 'error');
select pg_temp.probar('No dispara el resumen', 'direccion', $q$select avisos_resumen_dia()$q$, 'error');
select pg_temp.probar('No cambia la URL de envío', 'direccion', $q$select 1 from (select avisos_configurar('https://otro.invalid')) x$q$, 'error');
select pg_temp.probar('Recepción no cambia la dirección de envío', 'recepcion', $q$select 1 from (select avisos_configurar_desde_panel('https://x.supabase.co/functions/v1/enviar-avisos')) x$q$, 'funciona');
select pg_temp.chk('…y no quedó guardada', (select url is null from avisos_config));
select pg_temp.probar('Dirección guarda la dirección desde el panel', 'direccion', $q$select 1 from (select avisos_configurar_desde_panel('https://abc123.supabase.co/functions/v1/enviar-avisos')) x$q$, 'funciona');
select pg_temp.chk('Quedó guardada', (select url = 'https://abc123.supabase.co/functions/v1/enviar-avisos' from avisos_config));
select pg_temp.probar('Una dirección que no es de la función se rechaza', 'direccion', $q$select 1 from (select avisos_configurar_desde_panel('https://otro.invalid/robar')) x$q$, 'error');
select pg_temp.probar('No guarda llaves', 'direccion', $q$select 1 from (select avisos_guardar_llaves('a', 'b')) x$q$, 'error');
select pg_temp.probar('Sin sesión no lee la llave pública', 'anon', $q$select length(avisos_llave_publica())$q$, 'error');

-- ---------- Activar avisos en un teléfono ----------
select pg_temp.probar('Ve su propio teléfono', 'cocina', $q$select count(*) from avisos_suscripciones$q$, 'hay');
select pg_temp.probar('Solo el suyo', 'cocina', $q$select count(*) from avisos_suscripciones where perfil_id <> auth.uid()$q$, 'cero');
select pg_temp.probar('No inserta directo', 'cocina', $q$select 1 from (select 1) x where (select count(*) from (insert into avisos_suscripciones (perfil_id, endpoint, p256dh, auth) values (auth.uid(), 'https://x.invalid/1', 'k', 'a') returning 1) i) > 0$q$, 'error');
select pg_temp.probar('Activa avisos en otro teléfono', 'cocina', $q$select 1 from (select guardar_suscripcion('{"endpoint":"https://push.prueba.invalid/cocina-2","p256dh":"k2","auth":"a2","equipo":"tel-2"}')) x$q$, 'funciona');
select pg_temp.probar('Ahora tiene dos', 'cocina', $q$select count(*) - 1 from avisos_suscripciones$q$, 'hay');
select pg_temp.probar('Una dirección que no es https se rechaza', 'cocina', $q$select 1 from (select guardar_suscripcion('{"endpoint":"http://x.invalid","p256dh":"k","auth":"a"}')) x$q$, 'error');
select pg_temp.probar('Sin rol no activa avisos', 'sinrol', $q$select 1 from (select guardar_suscripcion('{"endpoint":"https://push.prueba.invalid/sinrol","p256dh":"k","auth":"a"}')) x$q$, 'error');
select pg_temp.probar('Sin sesión no activa avisos', 'anon', $q$select 1 from (select guardar_suscripcion('{"endpoint":"https://push.prueba.invalid/anon","p256dh":"k","auth":"a"}')) x$q$, 'error');
select pg_temp.probar('Desactiva ese teléfono', 'cocina', $q$select 1 from (select borrar_suscripcion('https://push.prueba.invalid/cocina-2')) x$q$, 'funciona');
select pg_temp.probar('No borra el teléfono de otro', 'cocina', $q$select 1 from (select borrar_suscripcion('https://push.prueba.invalid/recepcion')) x$q$, 'funciona');
select pg_temp.chk('El de Recepción sigue', exists (select 1 from avisos_suscripciones where endpoint = 'https://push.prueba.invalid/recepcion'));

-- ---------- Panel instalado ----------
select pg_temp.probar('Anota el teléfono abierto desde el navegador', 'servicio', $q$select 1 from (select marcar_dispositivo('{"equipo":"tel-s","plataforma":"ios","movil":true,"instalada":false}')) x$q$, 'funciona');
select pg_temp.probar('Lo abre desde el ícono: queda instalada', 'servicio', $q$select 1 from (select marcar_dispositivo('{"equipo":"tel-s","plataforma":"ios","movil":true,"instalada":true,"avisos":true}')) x$q$, 'funciona');
select pg_temp.probar('Vuelve por el navegador: sigue instalada', 'servicio', $q$select 1 from (select marcar_dispositivo('{"equipo":"tel-s","plataforma":"ios","movil":true,"instalada":false}')) x$q$, 'funciona');
select pg_temp.chk('Instalada y con avisos (no se le vuelve a invitar)', exists (select 1 from avisos_dispositivos where perfil_id = pg_temp.uid('servicio') and instalada and avisos and plataforma = 'ios'));
select pg_temp.chk('Guarda cuándo la abrió desde el ícono (0053)', (select visto_app is not null from avisos_dispositivos where perfil_id = pg_temp.uid('servicio')));
update avisos_dispositivos set visto_app = now() - interval '20 days' where perfil_id = pg_temp.uid('servicio');
select pg_temp.probar('Por el navegador no cambia esa fecha', 'servicio', $q$select 1 from (select marcar_dispositivo('{"equipo":"tel-s","plataforma":"ios","movil":true,"instalada":false}')) x$q$, 'funciona');
select pg_temp.chk('…sigue siendo de hace 20 días (se le vuelve a invitar)', (select visto_app < now() - interval '19 days' from avisos_dispositivos where perfil_id = pg_temp.uid('servicio')));
select pg_temp.probar('Ve su teléfono', 'servicio', $q$select count(*) from avisos_dispositivos$q$, 'hay');
select pg_temp.probar('Otro del equipo no lo ve', 'cocina', $q$select count(*) from avisos_dispositivos$q$, 'cero');
select pg_temp.probar('Dirección ve quién lo tiene instalado', 'direccion', $q$select count(*) from avisos_dispositivos$q$, 'hay');
select pg_temp.probar('Administración también', 'admin', $q$select count(*) from avisos_dispositivos$q$, 'hay');

-- ---------- Aviso de prueba ----------
select pg_temp.probar('Pide un aviso de prueba', 'direccion', $q$select 1 from (select aviso_prueba()) x$q$, 'funciona');
select pg_temp.chk('Le llega solo a quien lo pidió', pg_temp.para('prueba') = 'direccion', pg_temp.para('prueba'));
select pg_temp.probar('Segundo', 'direccion', $q$select 1 from (select aviso_prueba()) x$q$, 'funciona');
select pg_temp.probar('Tercero', 'direccion', $q$select 1 from (select aviso_prueba()) x$q$, 'funciona');
select pg_temp.probar('El cuarto en un minuto se frena', 'direccion', $q$select 1 from (select aviso_prueba()) x$q$, 'error');

-- ---------- Resumen de las 7 am ----------
delete from avisos_cola;
update reservas set estado = 'casa' where id = :R;
delete from avisos_cola;
-- Las tareas reales pendientes no cuentan en esta prueba (todo se deshace al final).
update tareas set hecha = true where not hecha;
insert into tareas (area, titulo, para) values ('cocina', 'Preparar la bienvenida', date '2099-10-01');
select avisos_resumen_dia(date '2099-10-01');
select pg_temp.chk('Resumen a quien tiene algo ese día', (select count(*) from avisos_cola where tipo = 'resumen'
  and para_perfil in (pg_temp.uid('recepcion'), pg_temp.uid('cocina'), pg_temp.uid('direccion'))) = 3,
  (select count(*)::text from avisos_cola where tipo = 'resumen'));
select pg_temp.chk('Administración no tiene llegadas: sin resumen', not exists (select 1 from avisos_cola where tipo = 'resumen' and para_perfil = pg_temp.uid('admin')));
select pg_temp.chk('Cocina ve la llegada y su tarea', exists (select 1 from avisos_cola where tipo = 'resumen' and para_perfil = pg_temp.uid('cocina')
  and cuerpo like '%Llega Bea%' and cuerpo like '%1 tarea para hoy%'), (select cuerpo from avisos_cola where tipo = 'resumen' and para_perfil = pg_temp.uid('cocina')));
delete from avisos_cola;
insert into extras (reserva_id, nombre, tipo, cantidad, precio_usd) values (:R, 'Cerveza', 'bebida', 2, 3);
select avisos_resumen_dia(date '2099-10-04');
select pg_temp.chk('El día de salida: extras por cobrar → Recepción', pg_temp.para('extras') = 'recepcion', pg_temp.para('extras'));

-- ---------- Enviar y limpiar ----------
select avisos_marcar(now(), '{}', array['https://push.prueba.invalid/recepcion'], array['https://push.prueba.invalid/limpieza']);
select pg_temp.chk('Lo procesado queda enviado', not exists (select 1 from avisos_cola where enviado is null));
select pg_temp.chk('El teléfono que ya no existe se borra', not exists (select 1 from avisos_suscripciones where endpoint like '%/limpieza'));
select pg_temp.chk('El que respondió queda con fecha', (select ultimo_ok is not null from avisos_suscripciones where endpoint like '%/recepcion'));
insert into avisos_cola (tipo, para_roles, titulo) values ('pago', '{direccion}', 'x');
select avisos_marcar(now(), array[(select id from avisos_cola where titulo = 'x')], '{}', '{}');
select pg_temp.chk('Si falla, se reintenta', (select enviado is null and intentos = 1 from avisos_cola where titulo = 'x'));
update avisos_cola set intentos = 3 where titulo = 'x';
select avisos_marcar(now(), array[(select id from avisos_cola where titulo = 'x')], '{}', '{}');
select pg_temp.chk('Después de 3 intentos se deja', (select enviado is not null from avisos_cola where titulo = 'x'));
select avisos_guardar_llaves('pub1', 'priv1'); select avisos_guardar_llaves('pub2', 'priv2');
select pg_temp.chk('Las llaves se crean una sola vez', (select vapid_publica = 'pub1' from avisos_config));
select pg_temp.probar('El equipo lee la llave pública', 'cocina', $q$select length(avisos_llave_publica())$q$, 'hay');
select pg_temp.probar('Sin rol no', 'sinrol', $q$select length(avisos_llave_publica())$q$, 'cero');

-- ---------- Resultado (y todo se deshace) ----------
do $$
declare informe text; fallas int; total int;
begin
  select count(*) filter (where not ok), count(*) into fallas, total from resultados;
  select string_agg(format('%s %s · %s → %s (esperado: %s)', case when ok then 'OK   ' else 'FALLA' end, quien, prueba, obtuvo, espera), E'\n' order by n)
    into informe from resultados;
  raise exception E'PRUEBAS 0052: % pruebas, % fallas. Nada quedó guardado.\n%', total, fallas, informe;
end $$;

rollback;
