-- =====================================================================
--  Casa Maracuyá · Borrar una reserva de prueba cancelada (migración 0033)
--
--  Por qué: los ingresos suman todos los pagos, también los de reservas
--  canceladas, porque las tarifas no son reembolsables (normas). Pero una
--  reserva de PRUEBA que se canceló deja su pago sumando en «cobrado».
--
--  borrar_prueba(id): solo Dirección. Solo reservas canceladas. Borra la
--  reserva con sus pagos, aprobaciones y demás (en cascada) y devuelve las
--  rutas de los comprobantes para que el panel los quite del bucket.
--  Todo queda en la bitácora (acción «delete»).
-- =====================================================================

create or replace function borrar_prueba(p_id uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare r reservas; otras int; rutas text[];
begin
  if not tiene_algun_rol('{direccion}') then
    raise exception 'Solo Dirección puede borrar una reserva de prueba';
  end if;
  select * into r from reservas where id = p_id;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado <> 'cancelada' then
    raise exception 'Primero cancélala: solo se borran reservas de prueba ya canceladas';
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

-- Dirección puede quitar del bucket los comprobantes de una prueba borrada.
drop policy if exists "direccion borra comprobantes" on storage.objects;
create policy "direccion borra comprobantes" on storage.objects for delete to authenticated
  using (bucket_id = 'comprobantes' and public.tiene_algun_rol('{direccion}'));
