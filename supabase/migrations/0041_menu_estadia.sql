-- =====================================================================
--  Casa Maracuyá · Menú de la estadía, parte 1 (migración 0041)
--  Spec: docs/specs/menu-estadia.md
--
--  recetas        el recetario: cada plato una vez, con alérgenos e ingredientes para 4.
--  menu_reglas    qué comidas lleva cada día según el plan (llegada, días del medio, salida).
--                 Las decide Dirección.
--  menu_plan      el plato de cada comida de cada día de una reserva.
--  menus          (ya existía) ahora guarda también el estado: borrador → por aprobar → aprobado / devuelto.
--                 El texto de siempre queda como notas del menú.
--  Cocina y Dirección arman; solo Dirección aprueba o cambia las reglas. Todo pasa por funciones.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Tablas ----------
create table if not exists recetas (
  id           uuid primary key default gen_random_uuid(),
  nombre       text not null check (length(trim(nombre)) between 2 and 60),
  descripcion  text not null default '' check (length(descripcion) <= 160),
  comida       text not null check (comida in ('desayuno', 'almuerzo', 'cena', 'postre')),
  alergenos    text[] not null default '{}'
               check (alergenos <@ array['mariscos','pescado','lacteos','gluten','huevo','frutos_secos','cerdo','picante']),
  ingredientes jsonb not null default '[]' check (jsonb_typeof(ingredientes) = 'array'),
  activa       boolean not null default true,
  creada       timestamptz not null default now()
);
create unique index if not exists recetas_nombre on recetas (comida, lower(trim(nombre))) where activa;

create table if not exists menu_reglas (
  plan    text not null check (plan in ('esencial', 'plena')),
  dia     text not null check (dia in ('llegada', 'medio', 'salida')),
  comidas text[] not null default '{}' check (comidas <@ array['desayuno','almuerzo','cena','postre']),
  primary key (plan, dia)
);
insert into menu_reglas (plan, dia, comidas) values
  ('esencial', 'llegada', '{}'), ('esencial', 'medio', '{desayuno}'), ('esencial', 'salida', '{desayuno}'),
  ('plena', 'llegada', '{cena,postre}'), ('plena', 'medio', '{desayuno,almuerzo,cena,postre}'), ('plena', 'salida', '{desayuno}')
on conflict (plan, dia) do nothing;

create table if not exists menu_plan (
  reserva_id uuid not null references reservas(id) on delete cascade,
  fecha      date not null,
  comida     text not null check (comida in ('desayuno', 'almuerzo', 'cena', 'postre')),
  receta_id  uuid references recetas(id) on delete restrict,
  nota       text not null default '' check (length(nota) <= 120),
  primary key (reserva_id, fecha, comida)
);

alter table menus add column if not exists estado text not null default 'borrador';
alter table menus add column if not exists nota_direccion text not null default '';
alter table menus add column if not exists enviado_en timestamptz;
alter table menus add column if not exists aprobado_por uuid references perfiles(id) on delete set null;
alter table menus add column if not exists aprobado_en timestamptz;
do $$ begin
  alter table menus add constraint menus_estado check (estado in ('borrador', 'por_aprobar', 'aprobado', 'devuelto'));
exception when duplicate_object then null; end $$;

alter table recetas enable row level security;
alter table menu_reglas enable row level security;
alter table menu_plan enable row level security;

-- ---------- 2. Quién ve y quién escribe ----------
create or replace function puede_menu() returns boolean
language sql stable security definer set search_path = public as $$
  select tiene_algun_rol('{direccion,cocina}')
$$;
revoke execute on function puede_menu() from public, anon;
grant execute on function puede_menu() to authenticated;

drop policy if exists "equipo ve recetas" on recetas;
create policy "equipo ve recetas" on recetas for select to authenticated using (es_equipo());
drop policy if exists "equipo ve reglas menu" on menu_reglas;
create policy "equipo ve reglas menu" on menu_reglas for select to authenticated using (es_equipo());
drop policy if exists "equipo ve plan menu" on menu_plan;
create policy "equipo ve plan menu" on menu_plan for select to authenticated using (es_equipo());
revoke insert, update, delete, truncate on recetas, menu_reglas, menu_plan from anon, authenticated;
grant select on recetas, menu_reglas, menu_plan to authenticated;

-- En menus, directo solo se escribe el texto (las notas). El estado cambia por funciones.
revoke insert, update on menus from anon, authenticated;
grant insert (reserva_id, texto), update (reserva_id, texto) on menus to authenticated;

-- ---------- 3. Recetario ----------
-- p: { id?, nombre, descripcion, comida, alergenos[], ingredientes[{nombre,cantidad,unidad}], activa }
create or replace function guardar_receta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid; ing jsonb := coalesce(p->'ingredientes', '[]'); al text[];
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección arman el recetario'; end if;
  if jsonb_typeof(ing) <> 'array' or jsonb_array_length(ing) > 30 then raise exception 'Máximo 30 ingredientes'; end if;
  if exists (select 1 from jsonb_array_elements(ing) e where length(trim(coalesce(e->>'nombre', ''))) < 2) then raise exception 'Cada ingrediente necesita nombre'; end if;
  if exists (select 1 from jsonb_array_elements(ing) e where nullif(e->>'cantidad', '') is not null and (e->>'cantidad')::numeric < 0) then raise exception 'Cantidad no válida'; end if;
  select coalesce(array_agg(distinct x), '{}') into al from jsonb_array_elements_text(coalesce(p->'alergenos', '[]')) x;
  if v is null then
    insert into recetas (nombre, descripcion, comida, alergenos, ingredientes)
    values (trim(coalesce(p->>'nombre', '')), trim(coalesce(p->>'descripcion', '')), p->>'comida', al, ing)
    returning id into v;
  else
    update recetas set
      nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
      descripcion = case when p ? 'descripcion' then trim(p->>'descripcion') else descripcion end,
      comida = coalesce(p->>'comida', comida),
      alergenos = case when p ? 'alergenos' then al else alergenos end,
      ingredientes = case when p ? 'ingredientes' then ing else ingredientes end,
      activa = coalesce((p->>'activa')::boolean, activa)
    where id = v;
    if not found then raise exception 'Plato no encontrado'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un plato con ese nombre';
end $$;
revoke execute on function guardar_receta(jsonb) from public, anon;
grant execute on function guardar_receta(jsonb) to authenticated;

-- ---------- 4. Reglas: qué comidas lleva cada día (Dirección) ----------
create or replace function guardar_regla_menu(p_plan text, p_dia text, p_comidas text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion}') then raise exception 'Las comidas de cada día las decide Dirección'; end if;
  insert into menu_reglas (plan, dia, comidas) values (p_plan, p_dia, coalesce(p_comidas, '{}'))
  on conflict (plan, dia) do update set comidas = excluded.comidas;
end $$;
revoke execute on function guardar_regla_menu(text, text, text[]) from public, anon;
grant execute on function guardar_regla_menu(text, text, text[]) to authenticated;

-- ---------- 5. El plan de una estadía ----------
-- p: { reserva_id, fecha, comida, receta_id (vacío = quitar), nota }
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
  -- Si ya estaba aprobado, el cambio vuelve a pasar por Dirección.
  insert into menus (reserva_id) values (r.id) on conflict (reserva_id) do nothing;
  update menus set estado = 'por_aprobar', enviado_en = now(), aprobado_por = null, aprobado_en = null
  where reserva_id = r.id and estado = 'aprobado';
end $$;
revoke execute on function poner_plato(jsonb) from public, anon;
grant execute on function poner_plato(jsonb) to authenticated;

create or replace function enviar_menu(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not puede_menu() then raise exception 'Solo Cocina o Dirección envían el menú'; end if;
  if not exists (select 1 from menu_plan where reserva_id = p_reserva and receta_id is not null) then raise exception 'El menú está vacío'; end if;
  insert into menus (reserva_id) values (p_reserva) on conflict (reserva_id) do nothing;
  update menus set estado = 'por_aprobar', enviado_en = now() where reserva_id = p_reserva and estado <> 'aprobado';
end $$;
revoke execute on function enviar_menu(uuid) from public, anon;
grant execute on function enviar_menu(uuid) to authenticated;

create or replace function aprobar_menu(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion}') then raise exception 'Solo Dirección aprueba el menú'; end if;
  update menus set estado = 'aprobado', nota_direccion = '', aprobado_por = auth.uid(), aprobado_en = now()
  where reserva_id = p_reserva and estado = 'por_aprobar';
  if not found then raise exception 'Ese menú no está por aprobar'; end if;
end $$;
revoke execute on function aprobar_menu(uuid) from public, anon;
grant execute on function aprobar_menu(uuid) to authenticated;

create or replace function devolver_menu(p_reserva uuid, p_nota text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion}') then raise exception 'Solo Dirección devuelve el menú'; end if;
  if length(trim(coalesce(p_nota, ''))) < 3 then raise exception 'Escribe qué hay que cambiar'; end if;
  update menus set estado = 'devuelto', nota_direccion = left(trim(p_nota), 200), aprobado_por = null, aprobado_en = null
  where reserva_id = p_reserva and estado in ('por_aprobar', 'aprobado');
  if not found then raise exception 'Ese menú no está por aprobar'; end if;
end $$;
revoke execute on function devolver_menu(uuid, text) from public, anon;
grant execute on function devolver_menu(uuid, text) to authenticated;

-- ---------- 6. Recetario de arranque: la carta de desayunos ----------
insert into recetas (nombre, descripcion, comida, alergenos)
select v.n, v.d, 'desayuno', v.a from (values
  ('Arepas con carne mechada', 'Harina P.A.N., maíz pilado o galleta; mechada en sofrito criollo.', '{}'::text[]),
  ('Arepas con queso de cabra', 'Queso artesanal de la región.', '{lacteos}'::text[]),
  ('Arepas con caraotas negras', 'Guisadas al estilo casero.', '{}'::text[]),
  ('Arepas con pollo sazonado', 'Jugoso, con especias del huerto.', '{}'::text[]),
  ('Arepas con huevos al gusto', 'Pericos, revueltos o fritos.', '{huevo}'::text[]),
  ('Arepas con mechada de cordero', 'A fuego lento con hierbas.', '{}'::text[]),
  ('Empanadas de queso de cabra', 'Crujientes y doradas.', '{lacteos}'::text[]),
  ('Empanadas de pollo', 'Pechuga desmenuzada y aromatizada.', '{}'::text[]),
  ('Empanadas de carne', 'Guisada en sofrito de ají dulce y cebollín.', '{}'::text[]),
  ('Empanadas de pescado', 'Pesca fresca guisada al estilo playero.', '{pescado}'::text[]),
  ('Omelette blanco de la costa', 'Claras, tomate, cebolla, pimentón y queso de cabra.', '{huevo,lacteos}'::text[])
) v(n, d, a)
where not exists (select 1 from recetas r where r.activa and r.comida = 'desayuno' and lower(r.nombre) = lower(v.n));

-- ---------- 7. Bitácora y tiempo real ----------
drop trigger if exists bitacora_recetas on recetas;
create trigger bitacora_recetas after insert or update on recetas for each row
  execute function anotar_bitacora('nombre','comida','alergenos','activa');
drop trigger if exists bitacora_menu_plan on menu_plan;
create trigger bitacora_menu_plan after insert or update or delete on menu_plan for each row
  execute function anotar_bitacora('reserva_id','fecha','comida','receta_id','nota');
drop trigger if exists bitacora_menu_reglas on menu_reglas;
create trigger bitacora_menu_reglas after insert or update on menu_reglas for each row
  execute function anotar_bitacora('plan','dia','comidas');
drop trigger if exists bitacora_menus_estado on menus;
create trigger bitacora_menus_estado after update of estado on menus for each row
  execute function anotar_bitacora('reserva_id','estado','nota_direccion','aprobado_por');

do $$ begin
  begin alter publication supabase_realtime add table recetas, menu_plan, menu_reglas; exception when others then null; end;
end $$;
