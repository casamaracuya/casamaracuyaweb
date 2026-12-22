-- =====================================================================
--  Casa Maracuyá · Arreglo al despedir y borrar pruebas (migración 0037)
--
--  1. «Cerrar la cuenta y despedir» daba «UPDATE requires a WHERE clause»:
--     Supabase rechaza un UPDATE sin WHERE. cambiar_estado (la de 0027)
--     marcaba toda la casa por limpiar sin WHERE. Ahora lleva su WHERE.
--     Lo mismo en limpiar_solicitudes (0030): vaciaba su tabla temporal sin WHERE.
--  2. Dirección puede borrar una prueba también apartada, confirmada o en
--     casa (antes solo cancelada). Una estadía terminada no se borra.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

create or replace function cambiar_estado(p_reserva uuid, p_estado estado_reserva) returns void
language plpgsql security definer set search_path = public as $$
declare r reservas; g huespedes; prep date; hora text;
begin
  if not (tiene_algun_rol('{direccion,recepcion,admin}')
          or (tiene_rol('operaciones') and p_estado in ('casa','finalizada'))) then
    raise exception 'No tienes permiso para mover reservas';
  end if;
  select * into r from reservas where id = p_reserva for update;
  if not found then raise exception 'Reserva no encontrada'; end if;
  select * into g from huespedes where id = r.huesped_id;
  if exists (select 1 from bloqueos b where b.desde < r.salida and r.llegada < b.hasta) and p_estado in ('pre','confirmada') then
    raise exception 'La casa está bloqueada en esas fechas';
  end if;

  update reservas set estado = p_estado,
    vence_en = case when p_estado = 'pre' then now() + interval '24 hours' else null end
  where id = p_reserva;   -- si choca con otra reserva activa, la restricción sin_doble_reserva lo impide

  if p_estado = 'pre' then
    insert into tareas (area, titulo, reserva_id, para) values ('admin', 'Confirmar el pago de ' || g.nombre, r.id, current_date);
  elsif p_estado = 'confirmada' then
    prep := greatest(current_date, r.llegada - 1);
    hora := coalesce(nullif(r.hora_llegada, ''), '3:00 PM');
    insert into tareas (area, titulo, reserva_id, para, hora) values
      ('direccion', 'Pasar al panel la ficha de registro de ' || g.nombre || ' (grupo, vehículos, alergias)', r.id, current_date, ''),
      ('cocina', 'Menú para ' || g.nombre, r.id, greatest(current_date, r.llegada - 7), ''),
      ('operaciones', 'Planta eléctrica, agua dulce y calentadores listos', r.id, prep, ''),
      ('mantenimiento', 'Piscina, jardín y caminería sin salitre antes de la llegada', r.id, prep, ''),
      ('limpieza', 'Preparar habitaciones y tendido de camas para ' || r.personas
        || case coalesce(r.bebes, 0) when 0 then '' when 1 then ' + 1 bebé (cuna)' else ' + ' || r.bebes || ' bebés (cunas)' end
        || ' (con Servicio y Calidad)', r.id, prep, ''),
      ('calidad', 'Revisión de detalle antes de la llegada de ' || g.nombre, r.id, prep, ''),
      ('servicio', 'Bienvenida, bebidas de cortesía y montaje de mesa', r.id, greatest(current_date, r.llegada), hora),
      ('operaciones', 'Recibir al grupo: recorrido, normas de seguridad y llaves', r.id, greatest(current_date, r.llegada), hora);
    update tareas set hecha = true where reserva_id = r.id and area = 'admin';
  elsif p_estado = 'casa' then
    insert into tareas (area, titulo, reserva_id, para) values
      ('calidad', 'Entregar los vasos Yeti y anotar cuántos', r.id, current_date);
  elsif p_estado = 'finalizada' then
    insert into tareas (area, titulo, reserva_id, para) values
      ('calidad', 'Contar los vasos Yeti antes de la salida', r.id, current_date),
      ('limpieza', 'Limpieza de salida, lavandería y revisión de lencería', r.id, current_date),
      ('operaciones', 'Revisión técnica de la casa después de la salida', r.id, current_date),
      ('calidad', 'Semáforo de calidad e informe de la estadía para la CEO', r.id, current_date),
      ('direccion', 'Enviar las gracias y el enlace de reseña a ' || g.nombre, r.id, current_date + 1);
    update huespedes set visitas = visitas + 1 where id = g.id;
    -- 0027: el grupo se fue: toda la casa queda por limpiar y lo de afuera por revisar antes de la próxima llegada.
    -- 0037: con WHERE: Supabase no deja un UPDATE sin WHERE («UPDATE requires a WHERE clause»).
    update habitaciones set estado = 'sucia' where estado is distinct from 'sucia';
    update exteriores set al_dia = false where al_dia;
  end if;
end $$;
revoke execute on function cambiar_estado(uuid, estado_reserva) from public, anon;
grant execute on function cambiar_estado(uuid, estado_reserva) to authenticated;

create or replace function borrar_prueba(p_id uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare r reservas; otras int; rutas text[];
begin
  if not tiene_algun_rol('{direccion}') then
    raise exception 'Solo Dirección puede borrar una reserva de prueba';
  end if;
  select * into r from reservas where id = p_id;
  if not found then raise exception 'Reserva no encontrada'; end if;
  -- 0037: también una prueba apartada, confirmada o en casa (por ejemplo si se tocó «Ya llegaron»).
  -- Nunca una estadía que ya terminó: esa es historia real de la casa.
  if r.estado not in ('cancelada','pre','confirmada','casa') then
    raise exception 'Solo se borran pruebas que no han terminado (apartadas, confirmadas, en casa o canceladas)';
  end if;

  select coalesce(array_agg(distinct x), '{}') into rutas from (
    select comprobante_path x from pagos where reserva_id = p_id and coalesce(comprobante_path, '') <> ''
    union select pago->>'comprobante' from aprobaciones where reserva_id = p_id and coalesce(pago->>'comprobante', '') <> ''
  ) t;

  delete from reservas where id = p_id;   -- pagos y aprobaciones se van en cascada

  select count(*) into otras from reservas where huesped_id = r.huesped_id;
  if otras = 0 then delete from huespedes where id = r.huesped_id; end if;
  return rutas;
end $$;
revoke execute on function borrar_prueba(uuid) from public, anon;
grant execute on function borrar_prueba(uuid) to authenticated;

create or replace function limpiar_solicitudes(p_dias int default 15, p_simular boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not tiene_algun_rol('{direccion}') then
    raise exception 'Solo Dirección puede limpiar las solicitudes';
  end if;
  if p_dias is null or p_dias < 7 then
    raise exception 'Se archivan solo las que llevan 7 días o más sin movimiento';
  end if;

  create temp table if not exists _viejas (id uuid primary key) on commit drop;
  delete from _viejas where true;   -- 0037: con WHERE, por la protección de Supabase
  insert into _viejas
  select r.id from reservas r
  where r.estado in ('nueva', 'conversacion')
    and r.pagado = 0
    and not exists (select 1 from pagos p where p.reserva_id = r.id)
    and greatest(r.creado, coalesce((select max(c.creada) from conversaciones c where c.reserva_id = r.id), r.creado))
        < now() - make_interval(days => p_dias);
  get diagnostics n = row_count;

  if not p_simular then
    update reservas set estado = 'no_siguio' where id in (select id from _viejas);
  end if;
  return n;
end $$;
revoke execute on function limpiar_solicitudes(int, boolean) from public, anon;
grant execute on function limpiar_solicitudes(int, boolean) to authenticated;
