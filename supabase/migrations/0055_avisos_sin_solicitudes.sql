-- 0055 · Avisos: ya no se avisa de cada solicitud nueva de reserva.
-- Las solicitudes las atiende Dirección directamente por WhatsApp; el aviso al teléfono sobraba.
-- Se sigue avisando cuando una reserva queda confirmada. Las solicitudes siguen en el panel como siempre.

create or replace function avisos_reservas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.estado = 'confirmada' and old.estado is distinct from 'confirmada'
     and old.estado not in ('casa', 'finalizada') then
    perform encolar_aviso('confirmada', '{direccion,recepcion}', null, 'Reserva confirmada: ' || aviso_huesped(new.id),
      aviso_fechas(new.llegada, new.salida), '/admin/reservas?res=' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists avisos_reservas on reservas;
create trigger avisos_reservas after update of estado on reservas for each row execute function avisos_reservas();

create or replace function avisos_tipos() returns text[] language sql immutable as $$
  select array['confirmada','pago','aprobacion','ficha','menu_elegido','menu_por_aprobar',
               'menu_resuelto','tarea','dano','resumen','extras','factura'];
$$;

-- Los avisos de solicitudes que quedaban salen de la campanita y de la cola.
delete from avisos_cola where tipo = 'solicitud';
delete from avisos_preferencias where tipo = 'solicitud';
