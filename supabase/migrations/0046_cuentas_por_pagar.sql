-- =====================================================================
--  Casa Maracuyá · Cuentas por pagar y proveedores (migración 0046)
--  Spec: docs/specs/cuentas-por-pagar.md
--
--  proveedores    quién le vende a la casa. Se crean a medida que aparecen.
--  cuentas_pagar  facturas que se deben, con su vencimiento. Se pagan completas o por partes.
--  movimientos    cada pago es un gasto ligado a su factura (cuenta_pagar_id), con lo que abonó
--                 en la moneda de la factura (monto_cuenta).
--  Todo lo manejan Dirección y Administración. Se puede correr más de una vez sin problema.
-- =====================================================================

create table if not exists proveedores (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null check (length(trim(nombre)) between 2 and 80),
  rif       text not null default '' check (length(rif) <= 20),
  telefono  text not null default '' check (length(telefono) <= 40),
  email     text not null default '' check (length(email) <= 120),
  categoria text references categorias_gasto(clave) on delete set null,
  notas     text not null default '' check (length(notas) <= 300),
  activo    boolean not null default true,
  creado    timestamptz not null default now()
);
create unique index if not exists proveedores_nombre on proveedores (lower(trim(nombre))) where activo;

create table if not exists cuentas_pagar (
  id           uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references proveedores(id) on delete restrict,
  numero       text not null default '' check (length(numero) <= 40),
  fecha        date not null default current_date,
  vence        date not null,
  moneda       text not null check (moneda in ('USD', 'VES')),
  monto        numeric(16,2) not null check (monto > 0),
  categoria    text not null references categorias_gasto(clave) on delete restrict,
  concepto     text not null default '' check (length(concepto) <= 140),
  foto_path    text,
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'abonada', 'pagada', 'anulada')),
  motivo       text not null default '',
  creada_por   uuid default auth.uid() references perfiles(id) on delete set null,
  creada       timestamptz not null default now(),
  check (vence >= fecha)
);
create index if not exists cuentas_pagar_abiertas on cuentas_pagar (vence) where estado in ('pendiente', 'abonada');

alter table movimientos add column if not exists cuenta_pagar_id uuid references cuentas_pagar(id) on delete restrict;
alter table movimientos add column if not exists monto_cuenta numeric(16,2);

alter table proveedores enable row level security;
alter table cuentas_pagar enable row level security;
drop policy if exists "jefes ven proveedores" on proveedores;
create policy "jefes ven proveedores" on proveedores for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
drop policy if exists "jefes ven cuentas por pagar" on cuentas_pagar;
create policy "jefes ven cuentas por pagar" on cuentas_pagar for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
revoke insert, update, delete, truncate on proveedores, cuentas_pagar from anon, authenticated;
grant select on proveedores, cuentas_pagar to authenticated;
-- movimientos se lee por columnas en algunos roles: las nuevas, para todo el que ya ve movimientos.
grant select (cuenta_pagar_id, monto_cuenta) on movimientos to authenticated;

-- Lo pagado de una factura, en su moneda.
create or replace function pagado_cuenta(p_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(monto_cuenta), 0) from movimientos where cuenta_pagar_id = p_id
$$;
revoke all on function pagado_cuenta(uuid) from public, anon;
grant execute on function pagado_cuenta(uuid) to authenticated;

-- ---------- Proveedores ----------
-- p: { id?, nombre, rif, telefono, email, categoria, notas, activo }
create or replace function guardar_proveedor(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid; c text := nullif(p->>'categoria', '');
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Los proveedores los manejan Dirección y Administración'; end if;
  if c is not null and not exists (select 1 from categorias_gasto where clave = c and activa) then raise exception 'Categoría no encontrada'; end if;
  if v is null then
    insert into proveedores (nombre, rif, telefono, email, categoria, notas)
    values (trim(coalesce(p->>'nombre', '')), upper(trim(coalesce(p->>'rif', ''))), trim(coalesce(p->>'telefono', '')), lower(trim(coalesce(p->>'email', ''))), c, trim(coalesce(p->>'notas', '')))
    returning id into v;
  else
    update proveedores set
      nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
      rif = case when p ? 'rif' then upper(trim(p->>'rif')) else rif end,
      telefono = case when p ? 'telefono' then trim(p->>'telefono') else telefono end,
      email = case when p ? 'email' then lower(trim(p->>'email')) else email end,
      categoria = case when p ? 'categoria' then c else categoria end,
      notas = case when p ? 'notas' then trim(p->>'notas') else notas end,
      activo = coalesce((p->>'activo')::boolean, activo)
    where id = v;
    if not found then raise exception 'Proveedor no encontrado'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un proveedor con ese nombre';
end $$;
revoke execute on function guardar_proveedor(jsonb) from public, anon;
grant execute on function guardar_proveedor(jsonb) to authenticated;

-- ---------- Anotar una factura por pagar ----------
-- p: { proveedor_id | proveedor_nombre, numero, fecha, vence, moneda, monto, categoria, concepto, foto_path }
create or replace function anotar_cuenta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare prov uuid := nullif(p->>'proveedor_id', '')::uuid; c text := nullif(p->>'categoria', ''); v uuid; foto text := nullif(p->>'foto_path', '');
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Las facturas por pagar las manejan Dirección y Administración'; end if;
  if prov is null then
    -- Proveedor nuevo al vuelo: si ya existe con ese nombre, se usa ese.
    select id into prov from proveedores where activo and lower(trim(nombre)) = lower(trim(coalesce(p->>'proveedor_nombre', '')));
    if prov is null then prov := guardar_proveedor(jsonb_build_object('nombre', p->>'proveedor_nombre', 'categoria', c)); end if;
  elsif not exists (select 1 from proveedores where id = prov and activo) then raise exception 'Proveedor no encontrado';
  end if;
  if c is null or not exists (select 1 from categorias_gasto where clave = c and activa) then raise exception 'Elige la categoría'; end if;
  if foto is not null and split_part(foto, '/', 1) <> auth.uid()::text then raise exception 'La foto no es de esta sesión'; end if;
  insert into cuentas_pagar (proveedor_id, numero, fecha, vence, moneda, monto, categoria, concepto, foto_path)
  values (prov, trim(coalesce(p->>'numero', '')), coalesce(nullif(p->>'fecha', '')::date, current_date),
          coalesce(nullif(p->>'vence', '')::date, coalesce(nullif(p->>'fecha', '')::date, current_date)),
          coalesce(p->>'moneda', 'USD'), round(nullif(p->>'monto', '')::numeric, 2), c, left(trim(coalesce(p->>'concepto', '')), 140), foto)
  returning id into v;
  return v;
end $$;
revoke execute on function anotar_cuenta(jsonb) from public, anon;
grant execute on function anotar_cuenta(jsonb) to authenticated;

-- ---------- Pagar o abonar ----------
-- p: { id, caja_origen, monto (en la moneda de la caja), fecha, tasa?, comprobante_path }
-- Crea el gasto con las mismas reglas de registrar_movimiento y lo liga a la factura.
create or replace function pagar_cuenta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare cp cuentas_pagar; o cajas; mov uuid; mv movimientos; abono numeric; falta numeric; tz numeric; f date := coalesce(nullif(p->>'fecha', '')::date, current_date);
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Las facturas las pagan Dirección y Administración'; end if;
  select * into cp from cuentas_pagar where id = (p->>'id')::uuid for update;
  if not found then raise exception 'Factura no encontrada'; end if;
  if cp.estado in ('pagada', 'anulada') then raise exception 'Esa factura ya está %', cp.estado; end if;
  select * into o from cajas where id = nullif(p->>'caja_origen', '')::uuid and activa;
  if not found then raise exception 'Elige de qué cuenta sale'; end if;
  mov := registrar_movimiento(jsonb_build_object('tipo', 'gasto', 'caja_origen', o.id, 'monto', p->>'monto', 'fecha', f, 'tasa', p->>'tasa',
    'categoria', cp.categoria, 'comprobante_path', coalesce(nullif(p->>'comprobante_path', ''), cp.foto_path, ''),
    'concepto', left(coalesce(nullif(cp.concepto, ''), 'Factura') || ' · ' || (select nombre from proveedores where id = cp.proveedor_id) || case when cp.numero <> '' then ' · N.º ' || cp.numero else '' end, 140)));
  select * into mv from movimientos where id = mov;
  -- Lo que abona, en la moneda de la factura.
  if cp.moneda = 'USD' then abono := mv.monto_usd;
  elsif o.moneda = 'VES' then abono := mv.monto;
  else
    tz := nullif(p->>'tasa', '')::numeric;
    if tz is null then select t2.usd into tz from tasas t2 where t2.fecha <= f and t2.usd is not null order by t2.fecha desc limit 1; end if;
    if tz is null or tz <= 0 then raise exception 'Falta la tasa BCV del dólar de ese día'; end if;
    abono := round(mv.monto * tz, 2);
  end if;
  falta := cp.monto - pagado_cuenta(cp.id);
  if abono > falta + 0.01 then raise exception 'Eso es más de lo que falta por pagar (%)', falta; end if;
  update movimientos set cuenta_pagar_id = cp.id, monto_cuenta = abono where id = mov;
  update cuentas_pagar set estado = case when abono >= falta - 0.01 then 'pagada' else 'abonada' end where id = cp.id;
  return mov;
end $$;
revoke execute on function pagar_cuenta(jsonb) from public, anon;
grant execute on function pagar_cuenta(jsonb) to authenticated;

create or replace function anular_cuenta(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Las facturas las manejan Dirección y Administración'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe por qué se anula'; end if;
  if pagado_cuenta(p_id) > 0 then raise exception 'Esa factura ya tiene pagos: no se puede anular'; end if;
  update cuentas_pagar set estado = 'anulada', motivo = left(trim(p_motivo), 200) where id = p_id and estado = 'pendiente';
  if not found then raise exception 'Solo se anula una factura pendiente'; end if;
end $$;
revoke execute on function anular_cuenta(uuid, text) from public, anon;
grant execute on function anular_cuenta(uuid, text) to authenticated;

drop trigger if exists bitacora_proveedores on proveedores;
create trigger bitacora_proveedores after insert or update on proveedores for each row
  execute function anotar_bitacora('nombre','rif','categoria','activo');
drop trigger if exists bitacora_cuentas_pagar on cuentas_pagar;
create trigger bitacora_cuentas_pagar after insert or update on cuentas_pagar for each row
  execute function anotar_bitacora('proveedor_id','numero','vence','moneda','monto','estado','motivo');

do $$ begin
  begin alter publication supabase_realtime add table proveedores, cuentas_pagar; exception when others then null; end;
end $$;
