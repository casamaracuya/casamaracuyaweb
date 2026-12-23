-- =====================================================================
--  Casa Maracuyá · Gastos, cajas y dinero del equipo (migración 0038)
--  Spec: docs/specs/gastos.md · Diagrama: docs/specs/esquema-gastos.html
--
--  cajas              las cuentas de la casa (Zelle, Binance, banco, efectivo) y la caja
--                     de cada persona del equipo que maneja dinero. Empiezan en 0.
--  categorias_gasto   en qué se gasta. Dirección y Administración pueden agregar más.
--  movimientos        todo lo que mueve dinero: gasto, asignación, devolución, aporte de
--                     Dirección, cambio de divisas y ajuste. Siempre con comprobante.
--                     Nadie lo edita ni lo borra: un error se corrige con un ajuste.
--  facturas           bucket privado para las fotos de las facturas y comprobantes.
--
--  Un gasto en bolívares se guarda y se muestra en bolívares. Además se guarda cuánto era
--  en dólares ese día (tasa BCV del dólar), solo para sumar la ganancia del mes.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Tablas ----------
create table if not exists cajas (
  id      uuid primary key default gen_random_uuid(),
  nombre  text not null check (length(trim(nombre)) between 1 and 60),
  moneda  text not null check (moneda in ('USD', 'VES')),
  tipo    text not null check (tipo in ('casa', 'empleado')),
  dueno   uuid references perfiles(id) on delete set null,
  metodo  text,            -- solo cuentas de la casa: los pagos de reservas con este método suman aquí
  activa  boolean not null default true,
  creada  timestamptz not null default now(),
  check (tipo = 'casa' or dueno is not null)
);
create unique index if not exists cajas_metodo_unico on cajas (metodo) where metodo is not null and activa;
create unique index if not exists cajas_persona_moneda on cajas (dueno, moneda) where tipo = 'empleado' and activa;

create table if not exists categorias_gasto (
  clave  text primary key check (clave ~ '^[a-z0-9_]{2,40}$'),
  nombre text not null check (length(trim(nombre)) between 2 and 40),
  padre  text references categorias_gasto(clave) on delete restrict,
  orden  int not null default 100,
  activa boolean not null default true
);
insert into categorias_gasto (clave, nombre, orden) values
  ('comida', 'Comida y mercado', 10), ('limpieza', 'Limpieza', 20), ('mantenimiento', 'Mantenimiento', 30),
  ('transporte', 'Transporte y gasolina', 40), ('servicios', 'Servicios', 50), ('sueldos', 'Sueldos', 60),
  ('compras_casa', 'Compras para la casa', 70), ('comisiones', 'Comisiones bancarias', 80), ('otros', 'Otros', 90)
on conflict (clave) do nothing;

create table if not exists movimientos (
  id               uuid primary key default gen_random_uuid(),
  tipo             text not null check (tipo in ('gasto', 'asignacion', 'devolucion', 'inyeccion', 'cambio', 'ajuste')),
  fecha            date not null default current_date,
  caja_origen      uuid references cajas(id) on delete restrict,
  caja_destino     uuid references cajas(id) on delete restrict,
  monto            numeric(16,2) not null check (monto > 0),   -- en la moneda de la caja (origen si hay)
  monto_destino    numeric(16,2) check (monto_destino > 0),    -- solo cambio de divisas
  tasa             numeric(14,4),                               -- Bs por dólar usada
  monto_usd        numeric(14,2) not null default 0,            -- equivalente del día, para sumar
  categoria        text references categorias_gasto(clave) on delete restrict,
  concepto         text not null default '',
  comprobante_path text not null check (length(comprobante_path) > 5),
  verificacion     text not null default '',
  creado_por       uuid default auth.uid() references perfiles(id) on delete set null,
  creado           timestamptz not null default now(),
  check (caja_origen is not null or caja_destino is not null),
  check (caja_origen is distinct from caja_destino),
  check (tipo <> 'gasto' or (categoria is not null and caja_origen is not null))
);
create index if not exists movimientos_fecha on movimientos (fecha desc);
create index if not exists movimientos_origen on movimientos (caja_origen);
create index if not exists movimientos_destino on movimientos (caja_destino);

alter table cajas enable row level security;
alter table categorias_gasto enable row level security;
alter table movimientos enable row level security;

-- ---------- 2. Quién ve qué ----------
-- Dirección y Administración ven todo. Cada persona ve sus cajas y lo que las toca.
-- ¿Esta persona tiene una caja? (función aparte para que la política no se llame a sí misma)
create or replace function tiene_caja() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cajas where dueno = auth.uid() and activa)
$$;
revoke execute on function tiene_caja() from public, anon;
grant execute on function tiene_caja() to authenticated;
-- Quien tiene caja ve también los nombres de las cuentas de la casa (para devolver lo que sobra),
-- pero no sus movimientos.
drop policy if exists "ve cajas" on cajas;
create policy "ve cajas" on cajas for select to authenticated
  using (tiene_algun_rol('{direccion,admin}') or dueno = auth.uid() or (tipo = 'casa' and tiene_caja()));
drop policy if exists "ve categorias" on categorias_gasto;
create policy "ve categorias" on categorias_gasto for select to authenticated using (true);
drop policy if exists "ve movimientos" on movimientos;
create policy "ve movimientos" on movimientos for select to authenticated
  using (tiene_algun_rol('{direccion,admin}')
    or exists (select 1 from cajas c where c.dueno = auth.uid() and c.id in (movimientos.caja_origen, movimientos.caja_destino)));
-- Nadie escribe directo: todo pasa por las funciones de abajo.
revoke insert, update, delete, truncate on cajas, categorias_gasto, movimientos from anon, authenticated;
grant select on cajas, categorias_gasto, movimientos to authenticated;

-- ---------- 3. Bucket de facturas ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas', 'facturas', false, 10485760, '{image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf}')
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "equipo sube facturas" on storage.objects;
drop policy if exists "ve facturas" on storage.objects;
-- Cada quien sube en su carpeta (facturas/<su id>/…).
create policy "equipo sube facturas" on storage.objects for insert to authenticated
  with check (bucket_id = 'facturas' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "ve facturas" on storage.objects for select to authenticated
  using (bucket_id = 'facturas' and (public.tiene_algun_rol('{direccion,admin}') or (storage.foldername(name))[1] = auth.uid()::text));

-- ---------- 4. Crear cajas y categorías (Dirección y Administración) ----------
create or replace function crear_caja(p_nombre text, p_moneda text, p_tipo text, p_dueno uuid, p_metodo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; n text := trim(coalesce(p_nombre, ''));
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración crean cajas'; end if;
  if p_tipo not in ('casa', 'empleado') then raise exception 'Tipo de caja no válido'; end if;
  if p_moneda not in ('USD', 'VES') then raise exception 'La moneda es dólares o bolívares'; end if;
  if p_tipo = 'empleado' then
    if p_dueno is null or not exists (select 1 from perfiles where id = p_dueno) then raise exception 'Elige la persona del equipo'; end if;
    if n = '' then select nombre into n from perfiles where id = p_dueno; end if;
  end if;
  if n = '' then raise exception 'Escribe el nombre de la cuenta'; end if;
  insert into cajas (nombre, moneda, tipo, dueno, metodo)
  values (n, p_moneda, p_tipo, case when p_tipo = 'empleado' then p_dueno end, case when p_tipo = 'casa' then nullif(trim(coalesce(p_metodo, '')), '') end)
  returning id into v;
  return v;
exception when unique_violation then
  raise exception 'Ya existe esa caja (una por persona y moneda, y un método por cuenta)';
end $$;
revoke execute on function crear_caja(text, text, text, uuid, text) from public, anon;
grant execute on function crear_caja(text, text, text, uuid, text) to authenticated;

create or replace function crear_categoria(p_nombre text, p_padre text) returns text
language plpgsql security definer set search_path = public as $$
declare n text := trim(coalesce(p_nombre, '')); k text;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración agregan categorías'; end if;
  if length(n) < 2 then raise exception 'Escribe el nombre de la categoría'; end if;
  if p_padre is not null and not exists (select 1 from categorias_gasto where clave = p_padre and padre is null) then raise exception 'Categoría principal no válida'; end if;
  k := left(regexp_replace(lower(translate(n, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z0-9]+', '_', 'g'), 36);
  k := trim(both '_' from k);
  if length(k) < 2 then k := 'cat'; end if;
  while exists (select 1 from categorias_gasto where clave = k) loop k := k || '_' || substr(md5(random()::text), 1, 3); end loop;
  insert into categorias_gasto (clave, nombre, padre, orden) values (k, n, p_padre, 95);
  return k;
end $$;
revoke execute on function crear_categoria(text, text) from public, anon;
grant execute on function crear_categoria(text, text) to authenticated;

-- ---------- 5. Registrar un movimiento ----------
-- p: { tipo, fecha, caja_origen, caja_destino, monto, monto_destino, tasa, categoria, concepto, comprobante_path, verificacion }
create or replace function registrar_movimiento(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t text := p->>'tipo'; jefe boolean := tiene_algun_rol('{direccion,admin}');
  f date := coalesce(nullif(p->>'fecha', '')::date, current_date);
  o cajas; d cajas; m numeric := nullif(p->>'monto', '')::numeric; md numeric := nullif(p->>'monto_destino', '')::numeric;
  tz numeric := nullif(p->>'tasa', '')::numeric; v_usd numeric; cat text := nullif(p->>'categoria', ''); foto text := coalesce(p->>'comprobante_path', '');
  v uuid;
begin
  if t is null or t not in ('gasto', 'asignacion', 'devolucion', 'inyeccion', 'cambio', 'ajuste') then raise exception 'Tipo de movimiento no válido'; end if;
  if m is null or m <= 0 then raise exception 'El monto tiene que ser mayor que cero'; end if;
  if f > current_date + 1 then raise exception 'La fecha no puede ser futura'; end if;
  if length(foto) < 6 then raise exception 'Falta la foto de la factura o del comprobante'; end if;
  -- La foto tiene que estar en la carpeta de quien registra.
  if split_part(foto, '/', 1) <> auth.uid()::text then raise exception 'La foto no es de esta sesión'; end if;
  if nullif(p->>'caja_origen', '') is not null then select * into o from cajas where id = (p->>'caja_origen')::uuid and activa; if not found then raise exception 'Caja de origen no encontrada'; end if; end if;
  if nullif(p->>'caja_destino', '') is not null then select * into d from cajas where id = (p->>'caja_destino')::uuid and activa; if not found then raise exception 'Caja de destino no encontrada'; end if; end if;

  -- Qué puede hacer cada quien.
  if not jefe then
    if t = 'gasto' and o.dueno = auth.uid() then null;
    elsif t = 'devolucion' and o.dueno = auth.uid() and d.tipo = 'casa' then null;
    else raise exception 'Solo puedes registrar gastos y devoluciones de tu caja'; end if;
  end if;
  -- Forma de cada tipo.
  if t = 'gasto' then
    if o.id is null or d.id is not null then raise exception 'Un gasto sale de una caja'; end if;
    if cat is null or not exists (select 1 from categorias_gasto where clave = cat and activa) then raise exception 'Elige la categoría'; end if;
  elsif t = 'asignacion' then
    if o.id is null or d.id is null or o.tipo <> 'casa' or d.tipo <> 'empleado' then raise exception 'Se asigna de una cuenta de la casa a la caja de una persona'; end if;
  elsif t = 'devolucion' then
    if o.id is null or d.id is null or o.tipo <> 'empleado' or d.tipo <> 'casa' then raise exception 'Se devuelve de la caja de una persona a una cuenta de la casa'; end if;
  elsif t = 'inyeccion' then
    if d.id is null or o.id is not null or d.tipo <> 'casa' then raise exception 'Un aporte entra a una cuenta de la casa'; end if;
  elsif t = 'cambio' then
    if o.id is null or d.id is null or o.moneda = d.moneda then raise exception 'Un cambio va de dólares a bolívares o al revés'; end if;
    if md is null or md <= 0 then raise exception 'Escribe cuánto se recibió con el cambio'; end if;
  elsif t = 'ajuste' then
    if (o.id is null) = (d.id is null) then raise exception 'Un ajuste toca una sola caja'; end if;
  end if;
  if t not in ('cambio') then md := null; end if;
  if t in ('asignacion', 'devolucion') and o.moneda <> d.moneda then raise exception 'Las dos cajas tienen que ser de la misma moneda'; end if;
  if cat is not null and t <> 'gasto' then cat := null; end if;

  -- Equivalente en dólares del día (solo para sumar; el monto se guarda en su moneda).
  if coalesce(o.moneda, d.moneda) = 'VES' then
    if tz is null then select t2.usd into tz from tasas t2 where t2.fecha <= f and t2.usd is not null order by t2.fecha desc limit 1; end if;
    if tz is null or tz <= 0 then raise exception 'Falta la tasa BCV del dólar de ese día'; end if;
    v_usd := round(m / tz, 2);
  else
    v_usd := m; if t <> 'cambio' then tz := null; end if;
  end if;

  insert into movimientos (tipo, fecha, caja_origen, caja_destino, monto, monto_destino, tasa, monto_usd, categoria, concepto, comprobante_path, verificacion)
  values (t, f, o.id, d.id, m, md, tz, v_usd, cat, left(trim(coalesce(p->>'concepto', '')), 140), foto, left(coalesce(p->>'verificacion', ''), 300))
  returning id into v;
  return v;
end $$;
revoke execute on function registrar_movimiento(jsonb) from public, anon;
grant execute on function registrar_movimiento(jsonb) to authenticated;

-- ---------- 6. Bitácora y tiempo real ----------
drop trigger if exists bitacora_movimientos on movimientos;
create trigger bitacora_movimientos after insert on movimientos for each row
  execute function anotar_bitacora('tipo','fecha','caja_origen','caja_destino','monto','monto_destino','tasa','monto_usd','categoria','concepto','comprobante_path','creado_por');
drop trigger if exists bitacora_cajas on cajas;
create trigger bitacora_cajas after insert or update on cajas for each row
  execute function anotar_bitacora('nombre','moneda','tipo','dueno','metodo','activa');

do $$ begin
  begin alter publication supabase_realtime add table cajas, movimientos; exception when others then null; end;
end $$;
