-- =====================================================================
--  Casa Maracuyá · Rentabilidad por estadía (migración 0048)
--  Spec: docs/specs/rentabilidad.md
--
--  movimientos.reserva_id   un gasto puede marcarse como «para esta estadía» (el mercado de un
--                           grupo, por ejemplo). Es opcional y solo vale en gastos.
--  marcar_gasto_estadia     lo marca quien puede registrar ese gasto (Dirección, Administración o
--                           el dueño de la caja de donde salió); con null se desmarca.
--  El cálculo de cuánto dejó cada estadía se hace en el panel y solo lo ven Dirección y Administración.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

alter table movimientos add column if not exists reserva_id uuid references reservas(id) on delete set null;
create index if not exists movimientos_reserva on movimientos (reserva_id) where reserva_id is not null;
grant select (reserva_id) on movimientos to authenticated;

create or replace function marcar_gasto_estadia(p_mov uuid, p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mv movimientos; r reservas;
begin
  select * into mv from movimientos where id = p_mov;
  if not found then raise exception 'Gasto no encontrado'; end if;
  if mv.tipo <> 'gasto' then raise exception 'Solo los gastos se marcan para una estadía'; end if;
  if not (tiene_algun_rol('{direccion,admin}') or exists (select 1 from cajas c where c.id = mv.caja_origen and c.dueno = auth.uid())) then
    raise exception 'Solo quien registró el gasto, Dirección o Administración pueden marcarlo';
  end if;
  if p_reserva is not null then
    select * into r from reservas where id = p_reserva;
    if not found then raise exception 'Reserva no encontrada'; end if;
    if r.estado::text not in ('pre', 'confirmada', 'casa', 'finalizada') then raise exception 'Esa reserva no es una estadía'; end if;
  end if;
  update movimientos set reserva_id = p_reserva where id = p_mov;
end $$;
revoke execute on function marcar_gasto_estadia(uuid, uuid) from public, anon;
grant execute on function marcar_gasto_estadia(uuid, uuid) to authenticated;

drop trigger if exists bitacora_movimientos_estadia on movimientos;
create trigger bitacora_movimientos_estadia after update of reserva_id on movimientos for each row
  execute function anotar_bitacora('reserva_id');
