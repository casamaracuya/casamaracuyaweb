-- =====================================================================
--  Casa Maracuyá · Mejoras del inventario, parte 1 (migración 0050)
--  Spec: docs/specs/inventario-mejoras.md
--
--  · Conteo del mes: contar_inventario() recibe lo que hay de verdad de muchos artículos a la vez,
--    ajusta las diferencias y deja un informe (inventario_conteos) con su valor en dólares.
--  · Costo promedio: al recibir con costo, el costo por unidad es el promedio ponderado.
--  · Unidad de compra (bulto de 20 kg, caja de 12): el panel convierte al recibir.
--  · Ubicación (Cava, Nevera, Despensa…): ordena la lista y el conteo.
--  Lo que ya existía sigue igual. Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Columnas nuevas ----------
alter table inventario_items add column if not exists ubicacion text check (ubicacion is null or length(trim(ubicacion)) between 1 and 30);
alter table inventario_items add column if not exists unidad_compra text check (unidad_compra is null or length(trim(unidad_compra)) between 1 and 30);
alter table inventario_items add column if not exists factor_compra numeric(12,3) check (factor_compra is null or factor_compra > 0);

create table if not exists inventario_conteos (
  id              uuid primary key default gen_random_uuid(),
  area            text not null,
  articulos       int not null default 0,
  con_diferencia  int not null default 0,
  valor_usd       numeric(12,2) not null default 0,     -- suma de (diferencia × costo por unidad)
  creado_por      uuid default auth.uid() references perfiles(id) on delete set null,
  creado          timestamptz not null default now()
);
create index if not exists inventario_conteos_area on inventario_conteos (area, creado desc);
alter table inventario_conteos enable row level security;
drop policy if exists "ve conteos" on inventario_conteos;
create policy "ve conteos" on inventario_conteos for select to authenticated using (puede_inventario(area));
revoke insert, update, delete, truncate on inventario_conteos from anon, authenticated;
grant select on inventario_conteos to authenticated;

alter table inventario_movs add column if not exists conteo_id uuid references inventario_conteos(id) on delete restrict;
create index if not exists inventario_movs_conteo on inventario_movs (conteo_id) where conteo_id is not null;
grant select (conteo_id) on inventario_movs to authenticated;

-- ---------- 2. Artículos: ubicación y unidad de compra ----------
-- p: { area, nombre, tipo, unidad, cantidad, minimo, ideal, ubicacion, unidad_compra, factor_compra }
create or replace function crear_item(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; a text := p->>'area'; c numeric := coalesce(nullif(p->>'cantidad', '')::numeric, 0);
begin
  if a is null or not puede_inventario(a) then raise exception 'No llevas ese inventario'; end if;
  if c < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
  insert into inventario_items (area, nombre, tipo, unidad, cantidad, minimo, ideal, ubicacion, unidad_compra, factor_compra)
  values (a, trim(coalesce(p->>'nombre', '')), coalesce(p->>'tipo', 'consumible'), coalesce(nullif(trim(p->>'unidad'), ''), 'unidad'), c,
          nullif(p->>'minimo', '')::numeric, nullif(p->>'ideal', '')::numeric, nullif(trim(p->>'ubicacion'), ''),
          nullif(trim(p->>'unidad_compra'), ''), nullif(p->>'factor_compra', '')::numeric)
  returning id into v;
  if c > 0 then
    insert into inventario_movs (item_id, tipo, cantidad, cantidad_antes, nota) values (v, 'conteo', c, 0, 'Cantidad inicial');
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un artículo con ese nombre en este inventario';
end $$;
revoke execute on function crear_item(jsonb) from public, anon;
grant execute on function crear_item(jsonb) to authenticated;

-- p: { id, nombre, unidad, minimo, ideal, activo, ubicacion, unidad_compra, factor_compra }
create or replace function editar_item(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare i inventario_items;
begin
  select * into i from inventario_items where id = (p->>'id')::uuid;
  if not found or not puede_inventario(i.area) then raise exception 'No llevas ese inventario'; end if;
  if (p ? 'unidad_compra') and nullif(trim(p->>'unidad_compra'), '') is not null and nullif(p->>'factor_compra', '') is null then
    raise exception 'Di cuántas % trae cada %', i.unidad, trim(p->>'unidad_compra');
  end if;
  update inventario_items set
    nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
    unidad = coalesce(nullif(trim(p->>'unidad'), ''), unidad),
    minimo = case when p ? 'minimo' then nullif(p->>'minimo', '')::numeric else minimo end,
    ideal  = case when p ? 'ideal' then nullif(p->>'ideal', '')::numeric else ideal end,
    ubicacion = case when p ? 'ubicacion' then nullif(trim(p->>'ubicacion'), '') else ubicacion end,
    unidad_compra = case when p ? 'unidad_compra' then nullif(trim(p->>'unidad_compra'), '') else unidad_compra end,
    factor_compra = case when p ? 'unidad_compra' then case when nullif(trim(p->>'unidad_compra'), '') is null then null else nullif(p->>'factor_compra', '')::numeric end else factor_compra end,
    activo = coalesce((p->>'activo')::boolean, activo)
  where id = i.id;
exception when unique_violation then raise exception 'Ya hay un artículo con ese nombre en este inventario';
end $$;
revoke execute on function editar_item(jsonb) from public, anon;
grant execute on function editar_item(jsonb) to authenticated;

-- ---------- 3. Recibir con costo: promedio ponderado ----------
-- Igual que en 0039; solo cambia el costo por unidad al recibir: (lo que había × su costo + lo que entra × su costo) ÷ total.
create or replace function registrar_inventario(p jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  i inventario_items; t text := p->>'tipo'; n numeric := nullif(p->>'cantidad', '')::numeric;
  delta numeric; nueva numeric; res uuid := nullif(p->>'reserva_id', '')::uuid; nota text := trim(coalesce(p->>'nota', ''));
  cu numeric := nullif(p->>'costo_unidad', '')::numeric; foto text := nullif(p->>'foto_path', ''); prom numeric;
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
  if res is null and t in ('uso', 'perdida', 'dano') then select id into res from reservas where estado = 'casa' order by llegada desc limit 1; end if;
  prom := case when t = 'entrada' and cu is not null then
            case when i.cantidad > 0 and i.costo_unidad is not null then round((i.cantidad * i.costo_unidad + n * cu) / (i.cantidad + n), 4) else cu end
          else i.costo_unidad end;
  insert into inventario_movs (item_id, tipo, cantidad, cantidad_antes, nota, foto_path, reserva_id, movimiento_id, costo_unidad)
  values (i.id, t, delta, i.cantidad, left(nota, 200), foto, res, nullif(p->>'movimiento_id', '')::uuid, case when t = 'entrada' then cu end);
  update inventario_items set cantidad = nueva, costo_unidad = prom where id = i.id;
  return nueva;
end $$;
revoke execute on function registrar_inventario(jsonb) from public, anon;
grant execute on function registrar_inventario(jsonb) to authenticated;

-- ---------- 4. Conteo del mes ----------
-- p: { area, items: [{ item_id, cantidad }] }  · cantidad = lo que hay de verdad. Lo que no viene, no se toca.
create or replace function contar_inventario(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a text := p->>'area'; c uuid; e jsonb; i inventario_items; n numeric; d numeric; tot int := 0; dif int := 0; val numeric := 0;
begin
  if a is null or not puede_inventario(a) then raise exception 'No llevas ese inventario'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'Escribe lo que hay de al menos un artículo'; end if;
  if jsonb_array_length(p->'items') > 400 then raise exception 'Demasiados artículos'; end if;
  insert into inventario_conteos (area) values (a) returning id into c;
  for e in select * from jsonb_array_elements(p->'items') loop
    n := nullif(e->>'cantidad', '')::numeric;
    if n is null then continue; end if;
    if n < 0 then raise exception 'La cantidad no puede ser negativa'; end if;
    select * into i from inventario_items where id = (e->>'item_id')::uuid and activo for update;
    if not found or i.area <> a then raise exception 'Ese artículo no es de este inventario'; end if;
    tot := tot + 1; d := n - i.cantidad;
    if d <> 0 then
      dif := dif + 1; val := val + d * coalesce(i.costo_unidad, 0);
      insert into inventario_movs (item_id, tipo, cantidad, cantidad_antes, nota, conteo_id) values (i.id, 'conteo', d, i.cantidad, 'Conteo del mes', c);
      update inventario_items set cantidad = n where id = i.id;
    end if;
  end loop;
  if tot = 0 then raise exception 'Escribe lo que hay de al menos un artículo'; end if;
  update inventario_conteos set articulos = tot, con_diferencia = dif, valor_usd = round(val, 2) where id = c;
  return c;
end $$;
revoke execute on function contar_inventario(jsonb) from public, anon;
grant execute on function contar_inventario(jsonb) to authenticated;

drop trigger if exists bitacora_inventario_items on inventario_items;
create trigger bitacora_inventario_items after insert or update on inventario_items for each row
  execute function anotar_bitacora('area','nombre','tipo','unidad','minimo','ideal','activo','ubicacion','unidad_compra','factor_compra');

do $$ begin
  begin alter publication supabase_realtime add table inventario_conteos; exception when others then null; end;
end $$;
