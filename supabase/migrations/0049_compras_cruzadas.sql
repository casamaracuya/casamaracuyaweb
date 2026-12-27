-- =====================================================================
--  Casa Maracuyá · Compras cuando dos estadías se cruzan (migración 0049)
--  Spec: docs/specs/compras-cruzadas.md
--
--  Antes, al aprobar un menú se restaba TODO el inventario a esa estadía sola, y dos grupos
--  seguidos «veían» los mismos kilos. Ahora, cada vez que cambia un menú aprobado, se recalculan
--  las compras de todas las estadías activas (confirmadas o en casa, con menú aprobado) en orden
--  de llegada: cada una toma lo que queda del inventario después de las anteriores.
--  · Lo ya comprado (hecho) no se toca.
--  · Las compras automáticas pendientes de estadías que ya no están activas (canceladas,
--    apartadas sin pagar, ya terminadas) se quitan.
--  · Las de estadías activas con el menú en revisión se dejan como están hasta que se apruebe.
--  compras_menu(id) se mantiene (la llaman aprobar_menu y portal_elegir) y ahora recalcula todo.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- Lo que falta comprar para una estadía, con lo que queda del inventario (disp: item → cantidad
-- disponible). Devuelve disp con lo que esta estadía se lleva. Interna.
create or replace function compras_estadia(p_reserva uuid, disp jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r reservas; x record; falta numeric; hay numeric; toma numeric;
begin
  select * into r from reservas where id = p_reserva;
  if not found then return disp; end if;
  delete from compras where reserva_id = r.id and auto and not hecho;
  for x in
    with platos as (
      select mp.receta_id as rid, greatest(r.personas, 1)::numeric as gente
      from menu_plan mp
      where mp.reserva_id = r.id and mp.servido_en is null and mp.receta_id is not null
        and (mp.elegido is null or jsonb_array_length(mp.elegido) = 0)
      union all
      select (e->>'receta_id')::uuid, (e->>'cuantos')::numeric
      from menu_plan mp, jsonb_array_elements(mp.elegido) e
      where mp.reserva_id = r.id and mp.servido_en is null and jsonb_array_length(coalesce(mp.elegido, '[]')) > 0
    )
    select i->>'item_id' as item, case when nullif(i->>'item_id', '') is null then lower(trim(i->>'nombre')) end as clave,
           min(i->>'nombre') as nombre, min(coalesce(i->>'unidad', 'unidad')) as unidad,
           sum(coalesce(nullif(i->>'cantidad', '')::numeric, 0) * pl.gente / 4.0) as necesita
    from platos pl join recetas rc on rc.id = pl.rid, jsonb_array_elements(rc.ingredientes) i
    group by 1, 2
  loop
    if x.necesita <= 0 then continue; end if;
    if nullif(x.item, '') is not null then
      -- Unido al inventario: toma lo que queda después de las estadías anteriores.
      hay := coalesce((disp->>x.item)::numeric, (select cantidad from inventario_items where id = x.item::uuid and activo), 0);
      toma := least(greatest(hay, 0), x.necesita);
      disp := disp || jsonb_build_object(x.item, hay - toma);
      falta := x.necesita - toma;
    else
      falta := x.necesita - coalesce((select sum(cantidad) from compras where reserva_id = r.id and auto and hecho and item_id is null
                                      and lower(split_part(texto, ':', 1)) = x.clave and unidad = x.unidad), 0);
    end if;
    if x.unidad = 'unidad' then falta := ceil(falta); else falta := ceil(falta * 100) / 100; end if;
    if falta <= 0 then continue; end if;
    insert into compras (texto, reserva_id, item_id, cantidad, unidad, auto)
    values (left(x.nombre || ': ' || cantidad_txt(falta) || ' ' || case when x.unidad = 'unidad' and falta <> 1 then 'unidades' else x.unidad end, 120),
            r.id, nullif(x.item, '')::uuid, falta, x.unidad, true);
  end loop;
  return disp;
end $$;
revoke execute on function compras_estadia(uuid, jsonb) from public, anon, authenticated;

-- Recalcula las compras automáticas de todas las estadías activas, en orden de llegada. Interna.
create or replace function compras_todas() returns int
language plpgsql security definer set search_path = public as $$
declare disp jsonb := '{}'; x record; n int := 0;
begin
  -- Estadías que ya no están activas: fuera lo pendiente (lo comprado se queda).
  delete from compras c using reservas r
  where c.reserva_id = r.id and c.auto and not c.hecho
    and (r.estado::text not in ('confirmada', 'casa') or r.salida < current_date);
  for x in
    select r.id from reservas r join menus m on m.reserva_id = r.id
    where r.estado::text in ('confirmada', 'casa') and r.salida >= current_date and m.estado = 'aprobado'
    order by r.llegada, r.creado, r.id
  loop
    disp := compras_estadia(x.id, disp); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function compras_todas() from public, anon, authenticated;

-- La misma firma de antes (la llaman aprobar_menu y portal_elegir): ahora recalcula todo.
create or replace function compras_menu(p_reserva uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform compras_todas();
  return (select count(*)::int from compras where reserva_id = p_reserva and auto and not hecho);
end $$;
revoke execute on function compras_menu(uuid) from public, anon, authenticated;
