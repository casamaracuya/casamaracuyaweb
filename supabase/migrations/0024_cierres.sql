-- =====================================================================
--  Casa Maracuyá · 0024: cierres que se quedaban abiertos
--
--  1. Al cancelar, vencer, rechazar o marcar «no siguió» una reserva, sus
--     tareas PENDIENTES se cierran solas (Cocina dejaba de ver el menú de un
--     grupo que ya no viene). Las hechas, los daños y las que tienen foto se
--     quedan: son historia.
--  2. Cuando el cliente firma la ficha en «Mi reserva», la tarea de Dirección
--     «Pasar al panel la ficha de registro» se marca hecha sola.
--  3. La tarea de Limpieza cuenta los bebés: «para 4 + 1 bebé (cuna)».
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Tareas pendientes de una reserva que ya no va ----------
create or replace function cerrar_tareas_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado in ('cancelada','vencida','rechazada','no_siguio') and old.estado is distinct from new.estado then
    delete from tareas
    where reserva_id = new.id and not hecha and not dano and foto_url is null;
  end if;
  return null;
end $$;
revoke execute on function cerrar_tareas_reserva() from public, anon, authenticated;
drop trigger if exists cerrar_tareas on reservas;
create trigger cerrar_tareas after update of estado on reservas
  for each row execute function cerrar_tareas_reserva();

-- Las que ya quedaron abiertas en reservas canceladas o vencidas también se cierran.
delete from tareas t using reservas r
where t.reserva_id = r.id and r.estado in ('cancelada','vencida','rechazada','no_siguio')
  and not t.hecha and not t.dano and t.foto_url is null;

-- ---------- 2. El cliente firmó: la ficha ya está en el panel ----------
create or replace function ficha_firmada_tarea() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update tareas set hecha = true
  where reserva_id = new.reserva_id and area = 'direccion' and not hecha
    and titulo like 'Pasar al panel la ficha de registro%';
  return null;
end $$;
revoke execute on function ficha_firmada_tarea() from public, anon, authenticated;
drop trigger if exists ficha_firmada on fichas_firmas;
create trigger ficha_firmada after insert on fichas_firmas
  for each row execute function ficha_firmada_tarea();

update tareas t set hecha = true
from fichas_firmas f
where t.reserva_id = f.reserva_id and t.area = 'direccion' and not t.hecha
  and t.titulo like 'Pasar al panel la ficha de registro%';

-- ---------- 3. Mover de estado (igual que en 0011; Limpieza ahora cuenta los bebés) ----------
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
  end if;
end $$;
revoke execute on function cambiar_estado(uuid, estado_reserva) from public, anon;
grant execute on function cambiar_estado(uuid, estado_reserva) to authenticated;
