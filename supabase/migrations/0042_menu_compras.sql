-- =====================================================================
--  Casa Maracuyá · Menú de la estadía, parte 2: compras e inventario (migración 0042)
--  Spec: docs/specs/menu-estadia.md (Parte 2)
--
--  · Cada ingrediente de una receta puede unirse a un artículo del inventario de cocina
--    (item_id). Unido, se cuenta en la unidad de ese artículo.
--  · Al aprobar un menú, lo que falta va solo a Compras: ingredientes × personas ÷ 4,
--    menos lo que hay en el inventario. Si se vuelve a aprobar, se recalcula
--    (lo ya comprado no se toca).
--  · Cocina toca «Servido» en cada comida y lo usado sale del inventario, ligado a la estadía.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Columnas nuevas ----------
alter table compras add column if not exists reserva_id uuid references reservas(id) on delete cascade;
alter table compras add column if not exists item_id uuid references inventario_items(id) on delete set null;
alter table compras add column if not exists cantidad numeric(12,2);
alter table compras add column if not exists unidad text;
alter table compras add column if not exists auto boolean not null default false;
create index if not exists compras_reserva on compras (reserva_id) where reserva_id is not null;

alter table menu_plan add column if not exists servido_en timestamptz;
alter table menu_plan add column if not exists servido_por uuid references perfiles(id) on delete set null;

-- Las compras automáticas solo las escribe el panel: a mano se sigue escribiendo el texto y el «hecho».
revoke insert, update on compras from anon, authenticated;
grant insert (texto, hecho), update (hecho) on compras to authenticated;

-- «1,5», «12», «0,25»
create or replace function cantidad_txt(n numeric) returns text
language sql immutable set search_path = public as $$
  select replace(rtrim(rtrim(to_char(round(n, 2), 'FM999999990.00'), '0'), '.'), '.', ',')
$$;

-- ---------- 2. Recetario: ingredientes unidos al inventario de cocina ----------
-- p: { id?, nombre, descripcion, comida, alergenos[], ingredientes[{nombre,cantidad,unidad,item_id?}], activa }
create or replace function guardar_receta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid; ing jsonb := coalesce(p->'ingredientes', '[]'); al text[]; e jsonb; out jsonb := '[]'; it inventario_items;
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección arman el recetario'; end if;
  if jsonb_typeof(ing) <> 'array' or jsonb_array_length(ing) > 30 then raise exception 'Máximo 30 ingredientes'; end if;
  for e in select * from jsonb_array_elements(ing) loop
    if nullif(e->>'cantidad', '') is not null and (e->>'cantidad')::numeric < 0 then raise exception 'Cantidad no válida'; end if;
    if nullif(e->>'item_id', '') is not null then
      select * into it from inventario_items where id = (e->>'item_id')::uuid and area = 'cocina' and activo;
      if not found then raise exception 'Ese artículo no está en el inventario de cocina'; end if;
      out := out || jsonb_build_object('nombre', it.nombre, 'cantidad', nullif(e->>'cantidad', '')::numeric, 'unidad', it.unidad, 'item_id', it.id);
    else
      if length(trim(coalesce(e->>'nombre', ''))) < 2 then raise exception 'Cada ingrediente necesita nombre'; end if;
      out := out || jsonb_build_object('nombre', trim(e->>'nombre'), 'cantidad', nullif(e->>'cantidad', '')::numeric, 'unidad', coalesce(nullif(trim(e->>'unidad'), ''), 'unidad'));
    end if;
  end loop;
  select coalesce(array_agg(distinct x), '{}') into al from jsonb_array_elements_text(coalesce(p->'alergenos', '[]')) x;
  if v is null then
    insert into recetas (nombre, descripcion, comida, alergenos, ingredientes)
    values (trim(coalesce(p->>'nombre', '')), trim(coalesce(p->>'descripcion', '')), p->>'comida', al, out)
    returning id into v;
  else
    update recetas set
      nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
      descripcion = case when p ? 'descripcion' then trim(p->>'descripcion') else descripcion end,
      comida = coalesce(p->>'comida', comida),
      alergenos = case when p ? 'alergenos' then al else alergenos end,
      ingredientes = case when p ? 'ingredientes' then out else ingredientes end,
      activa = coalesce((p->>'activa')::boolean, activa)
    where id = v;
    if not found then raise exception 'Plato no encontrado'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un plato con ese nombre';
end $$;
revoke execute on function guardar_receta(jsonb) from public, anon;
grant execute on function guardar_receta(jsonb) to authenticated;

-- ---------- 3. Lo que falta comprar para una estadía ----------
-- Interna: la llama aprobar_menu(). Borra las compras automáticas pendientes de esa estadía y las vuelve a calcular.
create or replace function compras_menu(p_reserva uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r reservas; x record; n int := 0; falta numeric;
begin
  select * into r from reservas where id = p_reserva;
  if not found then return 0; end if;
  delete from compras where reserva_id = r.id and auto and not hecho;
  for x in
    select e->>'item_id' as item, case when nullif(e->>'item_id', '') is null then lower(trim(e->>'nombre')) end as clave,
           min(e->>'nombre') as nombre, min(coalesce(e->>'unidad', 'unidad')) as unidad,
           sum(coalesce(nullif(e->>'cantidad', '')::numeric, 0) * greatest(r.personas, 1) / 4.0) as necesita
    from menu_plan mp join recetas rc on rc.id = mp.receta_id, jsonb_array_elements(rc.ingredientes) e
    where mp.reserva_id = r.id and mp.servido_en is null
    group by 1, 2
  loop
    if x.necesita <= 0 then continue; end if;
    falta := x.necesita;
    if nullif(x.item, '') is not null then
      -- Unido al inventario: lo que hay en el inventario manda (lo comprado entra por Gastos → ¿Qué compraste?).
      falta := x.necesita - coalesce((select cantidad from inventario_items where id = x.item::uuid and activo), 0);
    else
      -- Sin inventario: se resta lo que ya se marcó comprado para esta estadía.
      falta := x.necesita - coalesce((select sum(cantidad) from compras where reserva_id = r.id and auto and hecho and item_id is null
                                      and lower(split_part(texto, ':', 1)) = x.clave and unidad = x.unidad), 0);
    end if;
    if x.unidad = 'unidad' then falta := ceil(falta); else falta := ceil(falta * 100) / 100; end if;
    if falta <= 0 then continue; end if;
    insert into compras (texto, reserva_id, item_id, cantidad, unidad, auto)
    values (left(x.nombre || ': ' || cantidad_txt(falta) || ' ' || case when x.unidad = 'unidad' and falta <> 1 then 'unidades' else x.unidad end, 120), r.id, nullif(x.item, '')::uuid, falta, x.unidad, true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function compras_menu(uuid) from public, anon, authenticated;

create or replace function aprobar_menu(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion}') then raise exception 'Solo Dirección aprueba el menú'; end if;
  update menus set estado = 'aprobado', nota_direccion = '', aprobado_por = auth.uid(), aprobado_en = now()
  where reserva_id = p_reserva and estado = 'por_aprobar';
  if not found then raise exception 'Ese menú no está por aprobar'; end if;
  perform compras_menu(p_reserva);
end $$;
revoke execute on function aprobar_menu(uuid) from public, anon;
grant execute on function aprobar_menu(uuid) to authenticated;

-- ---------- 4. Un plato servido ya no se cambia ----------
create or replace function poner_plato(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reservas; f date := (p->>'fecha')::date; c text := p->>'comida';
  rid uuid := nullif(p->>'receta_id', '')::uuid; n text := left(trim(coalesce(p->>'nota', '')), 120); rc recetas;
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección arman el menú'; end if;
  select * into r from reservas where id = (p->>'reserva_id')::uuid;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado::text in ('cancelada', 'rechazada', 'vencida', 'finalizada') then raise exception 'Esa estadía ya no está activa'; end if;
  if f is null or f < r.llegada or f > r.salida then raise exception 'Ese día no es de la estadía'; end if;
  if c is null or c not in ('desayuno', 'almuerzo', 'cena', 'postre') then raise exception 'Comida no válida'; end if;
  if exists (select 1 from menu_plan where reserva_id = r.id and fecha = f and comida = c and servido_en is not null) then
    raise exception 'Esa comida ya se sirvió';
  end if;
  if rid is not null then
    select * into rc from recetas where id = rid and activa;
    if not found then raise exception 'Plato no encontrado'; end if;
    if rc.comida <> c then raise exception 'Ese plato es de %', rc.comida; end if;
  end if;
  if rid is null and n = '' then
    delete from menu_plan where reserva_id = r.id and fecha = f and comida = c;
  else
    insert into menu_plan (reserva_id, fecha, comida, receta_id, nota) values (r.id, f, c, rid, n)
    on conflict (reserva_id, fecha, comida) do update set receta_id = excluded.receta_id, nota = excluded.nota;
  end if;
  insert into menus (reserva_id) values (r.id) on conflict (reserva_id) do nothing;
  update menus set estado = 'por_aprobar', enviado_en = now(), aprobado_por = null, aprobado_en = null
  where reserva_id = r.id and estado = 'aprobado';
end $$;
revoke execute on function poner_plato(jsonb) from public, anon;
grant execute on function poner_plato(jsonb) to authenticated;

-- ---------- 5. Servido: lo usado sale del inventario de cocina ----------
-- p: { reserva_id, fecha, comida, usos: [{ item_id, cantidad }] }
-- Si hay menos de lo que se pide, sale lo que hay. Devuelve cuántos artículos bajaron.
create or replace function servir_plato(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare mp menu_plan; rc recetas; u jsonb; it inventario_items; q numeric; n int := 0; nota text;
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección marcan lo servido'; end if;
  select * into mp from menu_plan where reserva_id = (p->>'reserva_id')::uuid and fecha = (p->>'fecha')::date and comida = p->>'comida' for update;
  if not found or mp.receta_id is null then raise exception 'Esa comida no tiene plato'; end if;
  if mp.servido_en is not null then raise exception 'Esa comida ya se sirvió'; end if;
  if jsonb_typeof(coalesce(p->'usos', '[]')) <> 'array' or jsonb_array_length(coalesce(p->'usos', '[]')) > 30 then raise exception 'Revisa lo usado'; end if;
  select * into rc from recetas where id = mp.receta_id;
  nota := left(initcap(mp.comida) || ' del ' || to_char(mp.fecha, 'DD/MM') || ': ' || rc.nombre, 120);
  for u in select * from jsonb_array_elements(coalesce(p->'usos', '[]')) loop
    q := nullif(u->>'cantidad', '')::numeric;
    if q is null or q <= 0 then continue; end if;
    select * into it from inventario_items where id = (u->>'item_id')::uuid and area = 'cocina' and activo;
    if not found then raise exception 'Ese artículo no está en el inventario de cocina'; end if;
    q := least(q, it.cantidad);
    if q <= 0 then continue; end if;
    perform registrar_inventario(jsonb_build_object('item_id', it.id, 'tipo', 'uso', 'cantidad', q, 'reserva_id', mp.reserva_id, 'nota', nota));
    n := n + 1;
  end loop;
  update menu_plan set servido_en = now(), servido_por = auth.uid() where reserva_id = mp.reserva_id and fecha = mp.fecha and comida = mp.comida;
  return n;
end $$;
revoke execute on function servir_plato(jsonb) from public, anon;
grant execute on function servir_plato(jsonb) to authenticated;

drop trigger if exists bitacora_menu_plan on menu_plan;
create trigger bitacora_menu_plan after insert or update or delete on menu_plan for each row
  execute function anotar_bitacora('reserva_id','fecha','comida','receta_id','nota','servido_en');
