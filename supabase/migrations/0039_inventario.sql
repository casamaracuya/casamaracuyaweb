-- =====================================================================
--  Casa Maracuyá · Inventario por área (migración 0039)
--  Spec: docs/specs/inventario.md
--
--  Cada área lleva sus cosas por separado: cocina, limpieza (Housekeeping),
--  mantenimiento (Áreas verdes y piscina), servicio y operaciones.
--  inventario_items  lo que hay: se gasta (con mínimo) o se cuenta (equipos).
--  inventario_movs   cada cambio: entrada, uso, pérdida, daño o conteo, con quién y cuándo.
--  La cantidad solo cambia por registrar_inventario() y nunca baja de 0.
--  registrar_compra() anota el gasto (0038) y suma lo comprado al inventario en un solo paso.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Tablas ----------
create table if not exists inventario_items (
  id           uuid primary key default gen_random_uuid(),
  area         text not null check (area in ('cocina', 'limpieza', 'mantenimiento', 'servicio', 'operaciones')),
  nombre       text not null check (length(trim(nombre)) between 2 and 60),
  tipo         text not null check (tipo in ('consumible', 'equipo')),
  unidad       text not null default 'unidad' check (length(trim(unidad)) between 1 and 20),
  cantidad     numeric(12,2) not null default 0 check (cantidad >= 0),
  minimo       numeric(12,2) check (minimo >= 0),     -- consumibles: avisa al bajar de aquí
  ideal        numeric(12,2) check (ideal >= 0),      -- equipos: cuántos debería haber
  costo_unidad numeric(12,4),                         -- el último que se pagó, en dólares
  activo       boolean not null default true,
  creado       timestamptz not null default now()
);
create unique index if not exists inventario_nombre_area on inventario_items (area, lower(trim(nombre))) where activo;

create table if not exists inventario_movs (
  id             uuid primary key default gen_random_uuid(),
  item_id        uuid not null references inventario_items(id) on delete restrict,
  tipo           text not null check (tipo in ('entrada', 'uso', 'perdida', 'dano', 'conteo')),
  cantidad       numeric(12,2) not null,              -- con signo: entra +, sale −
  cantidad_antes numeric(12,2) not null,
  nota           text not null default '',
  foto_path      text,
  reserva_id     uuid references reservas(id) on delete set null,
  movimiento_id  uuid references movimientos(id) on delete restrict,
  costo_unidad   numeric(12,4),
  creado_por     uuid default auth.uid() references perfiles(id) on delete set null,
  creado         timestamptz not null default now()
);
create index if not exists inventario_movs_item on inventario_movs (item_id, creado desc);
create index if not exists inventario_movs_creado on inventario_movs (creado desc);

alter table inventario_items enable row level security;
alter table inventario_movs enable row level security;

-- ---------- 2. Quién lleva qué ----------
-- Cada área su inventario; Dirección, Administración y Operaciones, todos.
create or replace function puede_inventario(p_area text) returns boolean
language sql stable security definer set search_path = public as $$
  select tiene_algun_rol('{direccion,admin,operaciones}')
      or (p_area in ('cocina', 'limpieza', 'mantenimiento', 'servicio') and tiene_algun_rol(array[p_area]::rol_equipo[]))
$$;
revoke execute on function puede_inventario(text) from public, anon;
grant execute on function puede_inventario(text) to authenticated;

drop policy if exists "ve inventario" on inventario_items;
create policy "ve inventario" on inventario_items for select to authenticated using (puede_inventario(area));
drop policy if exists "ve movs inventario" on inventario_movs;
create policy "ve movs inventario" on inventario_movs for select to authenticated
  using (exists (select 1 from inventario_items i where i.id = inventario_movs.item_id and puede_inventario(i.area)));
revoke insert, update, delete, truncate on inventario_items, inventario_movs from anon, authenticated;
grant select on inventario_items, inventario_movs to authenticated;

-- ---------- 3. Artículos ----------
-- p: { area, nombre, tipo, unidad, cantidad, minimo, ideal }
create or replace function crear_item(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; a text := p->>'area'; c numeric := coalesce(nullif(p->>'cantidad', '')::numeric, 0);
begin
  if a is null or not puede_inventario(a) then raise exception 'No llevas ese inventario'; end if;
  if c < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
  insert into inventario_items (area, nombre, tipo, unidad, cantidad, minimo, ideal)
  values (a, trim(coalesce(p->>'nombre', '')), coalesce(p->>'tipo', 'consumible'), coalesce(nullif(trim(p->>'unidad'), ''), 'unidad'), c,
          nullif(p->>'minimo', '')::numeric, nullif(p->>'ideal', '')::numeric)
  returning id into v;
  if c > 0 then
    insert into inventario_movs (item_id, tipo, cantidad, cantidad_antes, nota) values (v, 'conteo', c, 0, 'Cantidad inicial');
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un artículo con ese nombre en este inventario';
end $$;
revoke execute on function crear_item(jsonb) from public, anon;
grant execute on function crear_item(jsonb) to authenticated;

-- p: { id, nombre, unidad, minimo, ideal, activo }
create or replace function editar_item(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare i inventario_items;
begin
  select * into i from inventario_items where id = (p->>'id')::uuid;
  if not found or not puede_inventario(i.area) then raise exception 'No llevas ese inventario'; end if;
  update inventario_items set
    nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
    unidad = coalesce(nullif(trim(p->>'unidad'), ''), unidad),
    minimo = case when p ? 'minimo' then nullif(p->>'minimo', '')::numeric else minimo end,
    ideal  = case when p ? 'ideal' then nullif(p->>'ideal', '')::numeric else ideal end,
    activo = coalesce((p->>'activo')::boolean, activo)
  where id = i.id;
exception when unique_violation then raise exception 'Ya hay un artículo con ese nombre en este inventario';
end $$;
revoke execute on function editar_item(jsonb) from public, anon;
grant execute on function editar_item(jsonb) to authenticated;

-- ---------- 4. Usé · Llegó · Contar · Pérdida · Daño ----------
-- p: { item_id, tipo, cantidad, nota, foto_path, reserva_id, costo_unidad, movimiento_id }
-- cantidad siempre positiva; en «conteo» es lo que hay de verdad.
create or replace function registrar_inventario(p jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  i inventario_items; t text := p->>'tipo'; n numeric := nullif(p->>'cantidad', '')::numeric;
  delta numeric; nueva numeric; res uuid := nullif(p->>'reserva_id', '')::uuid; nota text := trim(coalesce(p->>'nota', ''));
  cu numeric := nullif(p->>'costo_unidad', '')::numeric; foto text := nullif(p->>'foto_path', '');
begin
  select * into i from inventario_items where id = (p->>'item_id')::uuid and activo for update;
  if not found then raise exception 'Artículo no encontrado'; end if;
  if not puede_inventario(i.area) then raise exception 'No llevas ese inventario'; end if;
  if t is null or t not in ('entrada', 'uso', 'perdida', 'dano', 'conteo') then raise exception 'Tipo no válido'; end if;
  if n is null or n < 0 or (n = 0 and t <> 'conteo') then raise exception 'Escribe una cantidad mayor que cero'; end if;
  if t in ('perdida', 'dano') and length(nota) < 3 then raise exception 'Cuenta qué pasó'; end if;
  if foto is not null and split_part(foto, '/', 1) <> auth.uid()::text then raise exception 'La foto no es de esta sesión'; end if;
  delta := case t when 'entrada' then n when 'conteo' then n - i.cantidad else -n end;
  nueva := i.cantidad + delta;
  if nueva < 0 then raise exception 'Solo hay % %', i.cantidad, i.unidad; end if;
  -- Lo que se usa, pierde o daña con huéspedes en la casa queda ligado a su estadía.
  if res is null and t in ('uso', 'perdida', 'dano') then select id into res from reservas where estado = 'casa' order by llegada desc limit 1; end if;
  insert into inventario_movs (item_id, tipo, cantidad, cantidad_antes, nota, foto_path, reserva_id, movimiento_id, costo_unidad)
  values (i.id, t, delta, i.cantidad, left(nota, 200), foto, res, nullif(p->>'movimiento_id', '')::uuid, case when t = 'entrada' then cu end);
  update inventario_items set cantidad = nueva, costo_unidad = case when t = 'entrada' and cu is not null then cu else costo_unidad end where id = i.id;
  return nueva;
end $$;
revoke execute on function registrar_inventario(jsonb) from public, anon;
grant execute on function registrar_inventario(jsonb) to authenticated;

-- ---------- 5. Compra: gasto + entradas al inventario en un solo paso ----------
-- p: lo mismo que registrar_movimiento, más items: [{ item_id, cantidad, costo }]
-- costo = lo que costó ese artículo en total, en la moneda del gasto (opcional).
create or replace function registrar_compra(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; m movimientos; it jsonb; cant numeric; costo numeric; cu numeric;
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'Faltan los artículos comprados'; end if;
  if jsonb_array_length(p->'items') > 40 then raise exception 'Máximo 40 artículos por compra'; end if;
  if p->>'tipo' <> 'gasto' then raise exception 'Solo un gasto suma al inventario'; end if;
  v := registrar_movimiento(p - 'items');
  select * into m from movimientos where id = v;
  for it in select * from jsonb_array_elements(p->'items') loop
    cant := nullif(it->>'cantidad', '')::numeric; costo := nullif(it->>'costo', '')::numeric;
    cu := case when costo > 0 and cant > 0 then round(case when m.tasa is not null then costo / m.tasa else costo end / cant, 4) end;
    perform registrar_inventario(jsonb_build_object('item_id', it->>'item_id', 'tipo', 'entrada', 'cantidad', cant,
      'costo_unidad', cu, 'movimiento_id', v, 'nota', left(coalesce(m.concepto, ''), 120)));
  end loop;
  return v;
end $$;
revoke execute on function registrar_compra(jsonb) from public, anon;
grant execute on function registrar_compra(jsonb) to authenticated;

-- ---------- 6. Bitácora y tiempo real ----------
drop trigger if exists bitacora_inventario_movs on inventario_movs;
create trigger bitacora_inventario_movs after insert on inventario_movs for each row
  execute function anotar_bitacora('item_id','tipo','cantidad','cantidad_antes','nota','reserva_id','movimiento_id','costo_unidad','creado_por');
drop trigger if exists bitacora_inventario_items on inventario_items;
create trigger bitacora_inventario_items after insert or update on inventario_items for each row
  execute function anotar_bitacora('area','nombre','tipo','unidad','minimo','ideal','activo');

do $$ begin
  begin alter publication supabase_realtime add table inventario_items, inventario_movs; exception when others then null; end;
end $$;
