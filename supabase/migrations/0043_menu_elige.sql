-- =====================================================================
--  Casa Maracuyá · Menú de la estadía, parte 3: el huésped elige (migración 0043)
--  Spec: docs/specs/menu-estadia.md (Parte 3)
--
--  · Cocina puede dejar una comida abierta con 2 a 4 platos (opciones). Mientras el huésped
--    no elija, el plato es la primera opción.
--  · En «Mi reserva», con el menú aprobado, el huésped ve su menú y reparte a su gente entre
--    las opciones hasta las 6 PM (Venezuela) del día anterior.
--  · Al elegir queda el plato con más votos y las compras se recalculan con lo elegido.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Columnas ----------
alter table menu_plan add column if not exists opciones uuid[];
alter table menu_plan add column if not exists elegido jsonb;
alter table menu_plan add column if not exists elegido_en timestamptz;
do $$ begin
  alter table menu_plan add constraint menu_plan_opciones check (opciones is null or array_length(opciones, 1) between 2 and 4);
exception when duplicate_object then null; end $$;

-- Hasta cuándo se elige una comida: 6 PM del día anterior, hora de Venezuela.
create or replace function menu_cierra(f date) returns timestamptz
language sql immutable set search_path = public as $$
  select ((f - 1)::timestamp + time '18:00') at time zone 'America/Caracas'
$$;

-- ---------- 2. Poner un plato o dejar la comida abierta ----------
-- p: { reserva_id, fecha, comida, receta_id (vacío = quitar), opciones: [uuid] (2 a 4), nota }
create or replace function poner_plato(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reservas; f date := (p->>'fecha')::date; c text := p->>'comida';
  rid uuid := nullif(p->>'receta_id', '')::uuid; n text := left(trim(coalesce(p->>'nota', '')), 120); rc recetas;
  op uuid[]; ant menu_plan; mismo boolean;
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección arman el menú'; end if;
  select * into r from reservas where id = (p->>'reserva_id')::uuid;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado::text in ('cancelada', 'rechazada', 'vencida', 'finalizada') then raise exception 'Esa estadía ya no está activa'; end if;
  if f is null or f < r.llegada or f > r.salida then raise exception 'Ese día no es de la estadía'; end if;
  if c is null or c not in ('desayuno', 'almuerzo', 'cena', 'postre') then raise exception 'Comida no válida'; end if;
  select * into ant from menu_plan where reserva_id = r.id and fecha = f and comida = c;
  if ant.servido_en is not null then raise exception 'Esa comida ya se sirvió'; end if;

  if jsonb_typeof(p->'opciones') = 'array' and jsonb_array_length(p->'opciones') > 0 then
    -- Sin repetidos y en el orden en que Cocina las puso: la primera es la que va si no eligen.
    select array_agg(s.x::uuid order by s.o) into op
    from (select distinct on (t.x) t.x, t.o from jsonb_array_elements_text(p->'opciones') with ordinality t(x, o) order by t.x, t.o) s;
    if array_length(op, 1) not between 2 and 4 then raise exception 'Deja entre 2 y 4 platos para elegir'; end if;
    if (select count(*) from recetas where id = any(op) and activa and comida = c) <> array_length(op, 1) then
      raise exception 'Las opciones tienen que ser platos de %', c;
    end if;
    mismo := ant.opciones is not null and ant.opciones @> op and op @> ant.opciones;
    insert into menu_plan (reserva_id, fecha, comida, receta_id, nota, opciones, elegido, elegido_en)
    values (r.id, f, c, op[1], n, op, null, null)
    on conflict (reserva_id, fecha, comida) do update set
      nota = excluded.nota, opciones = excluded.opciones,
      receta_id = case when mismo and menu_plan.elegido is not null then menu_plan.receta_id else excluded.receta_id end,
      elegido = case when mismo then menu_plan.elegido end,
      elegido_en = case when mismo then menu_plan.elegido_en end;
  else
    if rid is not null then
      select * into rc from recetas where id = rid and activa;
      if not found then raise exception 'Plato no encontrado'; end if;
      if rc.comida <> c then raise exception 'Ese plato es de %', rc.comida; end if;
    end if;
    if rid is null and n = '' then
      delete from menu_plan where reserva_id = r.id and fecha = f and comida = c;
    else
      insert into menu_plan (reserva_id, fecha, comida, receta_id, nota) values (r.id, f, c, rid, n)
      on conflict (reserva_id, fecha, comida) do update set receta_id = excluded.receta_id, nota = excluded.nota,
        opciones = null, elegido = null, elegido_en = null;
    end if;
  end if;
  insert into menus (reserva_id) values (r.id) on conflict (reserva_id) do nothing;
  update menus set estado = 'por_aprobar', enviado_en = now(), aprobado_por = null, aprobado_en = null
  where reserva_id = r.id and estado = 'aprobado';
end $$;
revoke execute on function poner_plato(jsonb) from public, anon;
grant execute on function poner_plato(jsonb) to authenticated;

-- ---------- 3. Compras con lo elegido ----------
create or replace function compras_menu(p_reserva uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r reservas; x record; n int := 0; falta numeric;
begin
  select * into r from reservas where id = p_reserva;
  if not found then return 0; end if;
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
    falta := x.necesita;
    if nullif(x.item, '') is not null then
      falta := x.necesita - coalesce((select cantidad from inventario_items where id = x.item::uuid and activo), 0);
    else
      falta := x.necesita - coalesce((select sum(cantidad) from compras where reserva_id = r.id and auto and hecho and item_id is null
                                      and lower(split_part(texto, ':', 1)) = x.clave and unidad = x.unidad), 0);
    end if;
    if x.unidad = 'unidad' then falta := ceil(falta); else falta := ceil(falta * 100) / 100; end if;
    if falta <= 0 then continue; end if;
    insert into compras (texto, reserva_id, item_id, cantidad, unidad, auto)
    values (left(x.nombre || ': ' || cantidad_txt(falta) || ' ' || case when x.unidad = 'unidad' and falta <> 1 then 'unidades' else x.unidad end, 120),
            r.id, nullif(x.item, '')::uuid, falta, x.unidad, true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function compras_menu(uuid) from public, anon, authenticated;

-- ---------- 4. Lo que el huésped ve de su menú ----------
-- Solo con el menú aprobado. Sin notas internas ni avisos de alergia.
create or replace function portal_menu(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when (select estado from menus where reserva_id = p_id) = 'aprobado' then coalesce((
    select jsonb_agg(jsonb_build_object(
      'fecha', mp.fecha, 'comida', mp.comida,
      'plato', (select jsonb_build_object('id', rc.id, 'nombre', rc.nombre, 'descripcion', rc.descripcion, 'alergenos', to_jsonb(rc.alergenos)) from recetas rc where rc.id = mp.receta_id),
      'opciones', case when mp.opciones is not null then (
        select jsonb_agg(jsonb_build_object('id', rc.id, 'nombre', rc.nombre, 'descripcion', rc.descripcion, 'alergenos', to_jsonb(rc.alergenos)) order by array_position(mp.opciones, rc.id))
        from recetas rc where rc.id = any(mp.opciones)) end,
      'elegido', mp.elegido,
      'cierra', case when mp.opciones is not null then menu_cierra(mp.fecha) end,
      'abierta', mp.opciones is not null and mp.servido_en is null and now() < menu_cierra(mp.fecha))
      order by mp.fecha, array_position(array['desayuno','almuerzo','cena','postre'], mp.comida))
    from menu_plan mp where mp.reserva_id = p_id and mp.receta_id is not null), '[]'::jsonb) end
$$;
revoke all on function portal_menu(uuid) from public, anon, authenticated;

create or replace function portal_datos(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r reservas; h huespedes;
begin
  select * into r from reservas where id = p_id;
  select * into h from huespedes where id = r.huesped_id;
  return jsonb_build_object(
    'ok', true,
    'reserva', jsonb_build_object(
      'codigo', r.localizador,
      'llegada', r.llegada, 'salida', r.salida, 'noches', r.salida - r.llegada,
      'plan', r.plan, 'personas', r.personas, 'bebes', r.bebes, 'mascota', r.mascota,
      'estado', r.estado, 'idioma', r.idioma,
      'comprobante', r.comprobante_token),
    'ficha', jsonb_build_object(
      'nombre', h.nombre, 'documento', portal_mascara(h.documento),
      'telefono', h.telefono, 'email', h.email, 'ciudad', h.ciudad,
      'emergencia_nombre', r.emergencia_nombre, 'emergencia_parentesco', r.emergencia_parentesco,
      'emergencia_telefono', r.emergencia_telefono,
      'hora_llegada', r.hora_llegada, 'adultos', r.adultos, 'ninos', r.ninos,
      'vehiculos', to_jsonb(r.vehiculos),
      'ocupantes', coalesce((select jsonb_agg(o || jsonb_build_object('documento', portal_mascara(o->>'documento')) order by n)
                             from jsonb_array_elements(r.ocupantes) with ordinality x(o, n)), '[]'),
      'alergias', to_jsonb(h.alergias), 'bebidas', r.bebidas, 'requerimientos', r.requerimientos,
      'motivo', r.motivo, 'mascota_nombre', r.mascota_nombre, 'mascota_raza', r.mascota_raza,
      'partes', to_jsonb(r.ficha_partes),
      'firmada', r.ficha_firmada, 'origen', r.ficha_origen),
    'menu', portal_menu(p_id));
end $$;
revoke all on function portal_datos(uuid) from public, anon, authenticated;

-- ---------- 5. El huésped elige ----------
-- p: { fecha, comida, elegido: [{ receta_id, cuantos }] }. Las cantidades suman las personas de la reserva.
create or replace function portal_elegir(p_codigo text, p_apellido text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record; mp menu_plan; e jsonb; lista jsonb := '[]'; total int := 0; q int; top uuid; topq int := -1; rid uuid;
begin
  select * into x from portal_reserva(p_codigo, p_apellido);
  if (x.r).id is null then return jsonb_build_object('ok', false, 'error', x.p_error); end if;
  if coalesce((select estado from menus where reserva_id = (x.r).id), '') <> 'aprobado' then
    return jsonb_build_object('ok', false, 'error', 'Tu menú todavía no está listo. Te avisamos cuando puedas elegir.');
  end if;
  select * into mp from menu_plan where reserva_id = (x.r).id and fecha = (p->>'fecha')::date and comida = p->>'comida' for update;
  if not found or mp.opciones is null then return jsonb_build_object('ok', false, 'error', 'Esa comida no es para elegir.'); end if;
  if mp.servido_en is not null or now() >= menu_cierra(mp.fecha) then
    return jsonb_build_object('ok', false, 'error', 'Ya pasó el plazo para elegir esta comida. Si necesitas un cambio, escríbenos por WhatsApp.');
  end if;
  if jsonb_typeof(p->'elegido') <> 'array' or jsonb_array_length(p->'elegido') > 4 then return jsonb_build_object('ok', false, 'error', 'Revisa tu elección.'); end if;
  for e in select * from jsonb_array_elements(p->'elegido') loop
    rid := nullif(e->>'receta_id', '')::uuid; q := nullif(e->>'cuantos', '')::int;
    if rid is null or not (rid = any(mp.opciones)) or q is null or q < 0 then return jsonb_build_object('ok', false, 'error', 'Revisa tu elección.'); end if;
    if lista @> jsonb_build_array(jsonb_build_object('receta_id', rid)) then return jsonb_build_object('ok', false, 'error', 'Revisa tu elección.'); end if;
    total := total + q;
    if q > 0 then
      lista := lista || jsonb_build_array(jsonb_build_object('receta_id', rid, 'cuantos', q));
      if q > topq or (q = topq and array_position(mp.opciones, rid) < array_position(mp.opciones, top)) then top := rid; topq := q; end if;
    end if;
  end loop;
  if total <> (x.r).personas then
    return jsonb_build_object('ok', false, 'error', format('Reparte a las %s personas de tu reserva entre las opciones.', (x.r).personas));
  end if;
  update menu_plan set elegido = lista, elegido_en = now(), receta_id = top
  where reserva_id = mp.reserva_id and fecha = mp.fecha and comida = mp.comida;
  perform compras_menu((x.r).id);
  return portal_datos((x.r).id);
end $$;
revoke all on function portal_elegir(text, text, jsonb) from public;
grant execute on function portal_elegir(text, text, jsonb) to anon, authenticated;

drop trigger if exists bitacora_menu_plan on menu_plan;
create trigger bitacora_menu_plan after insert or update or delete on menu_plan for each row
  execute function anotar_bitacora('reserva_id','fecha','comida','receta_id','nota','servido_en','opciones','elegido');
