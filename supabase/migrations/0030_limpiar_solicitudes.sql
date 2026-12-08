-- =====================================================================
--  Casa Maracuyá · 0030 · Limpiar solicitudes
--
--  Las solicitudes de la web entran solas. Las que nadie siguió se
--  acumulan y estorban. Esta migración da a Dirección dos herramientas:
--
--  1. limpiar_solicitudes(dias, simular): archiva como «No siguió» las
--     solicitudes sin pagar que llevan esos días sin movimiento (ni creadas
--     ni anotadas en la conversación). Con simular = true solo las cuenta.
--     No borra nada: quedan en Archivo.
--  2. borrar_solicitud(id): borra una solicitud de prueba o repetida, si no
--     tiene ningún pago. El historial (bitácora) la conserva.
--
--  Las solicitudes cuya llegada ya pasó ya se archivan solas como vencidas
--  (liberar_vencidas, migración 0019).
-- =====================================================================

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
  delete from _viejas;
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

create or replace function borrar_solicitud(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r reservas; otras int;
begin
  if not tiene_algun_rol('{direccion}') then
    raise exception 'Solo Dirección puede borrar una solicitud';
  end if;
  select * into r from reservas where id = p_id;
  if not found then raise exception 'Solicitud no encontrada'; end if;
  if r.estado not in ('nueva', 'conversacion', 'no_siguio', 'rechazada', 'vencida') then
    raise exception 'Solo se borran solicitudes; una reserva se cancela';
  end if;
  if r.pagado > 0 or exists (select 1 from pagos where reserva_id = p_id)
     or exists (select 1 from aprobaciones where reserva_id = p_id) then
    raise exception 'Tiene pagos registrados: no se puede borrar';
  end if;

  delete from reservas where id = p_id;

  -- Si la persona no tiene nada más, también sale de Huéspedes.
  select count(*) into otras from reservas where huesped_id = r.huesped_id;
  if otras = 0 then delete from huespedes where id = r.huesped_id; end if;
end $$;
revoke execute on function borrar_solicitud(uuid) from public, anon;
grant execute on function borrar_solicitud(uuid) to authenticated;
