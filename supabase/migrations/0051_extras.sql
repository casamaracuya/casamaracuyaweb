-- =====================================================================
--  Casa Maracuyá · La cuenta de extras de cada estadía (migración 0051)
--  Spec: docs/specs/extras-estadia.md
--
--  Las normas (09 y 12) dicen que la lavandería extra, lo que se pide fuera del plan y los daños
--  se cargan a la cuenta del huésped. Aquí se anotan y se cobran:
--  · extras_precios  la lista de precios (la arman Dirección y Administración).
--  · extras          lo anotado en cada estadía. Nunca se borra: se anula con motivo.
--  · cobrar_extras   el cobro queda en pagos con tipo «Extras» y NO toca reservas.pagado:
--                    el total y el saldo de la reserva siguen siendo los del alojamiento.
--  · portal_datos    el huésped ve su cuenta de extras en Mi reserva (lo anotado, el total y lo que
--                    falta; nunca los pagos, como pide la prueba 0020).
--  Se puede correr más de una vez sin problema.
-- =====================================================================

create table if not exists extras_precios (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null check (length(trim(nombre)) between 2 and 60),
  tipo        text not null default 'otro' check (tipo in ('comida','bebida','lavanderia','dano','otro')),
  precio_usd  numeric(10,2) not null check (precio_usd > 0),
  activo      boolean not null default true,
  creado      timestamptz not null default now()
);
create unique index if not exists extras_precios_nombre on extras_precios (lower(trim(nombre))) where activo;
alter table extras_precios enable row level security;
drop policy if exists "equipo ve precios de extras" on extras_precios;
create policy "equipo ve precios de extras" on extras_precios for select to authenticated using (es_equipo());
revoke insert, update, delete, truncate on extras_precios from anon, authenticated;
grant select on extras_precios to authenticated;

create table if not exists extras (
  id          uuid primary key default gen_random_uuid(),
  reserva_id  uuid not null references reservas(id) on delete cascade,
  precio_id   uuid references extras_precios(id) on delete set null,
  nombre      text not null,
  tipo        text not null check (tipo in ('comida','bebida','lavanderia','dano','otro')),
  cantidad    numeric(8,2) not null check (cantidad > 0),
  precio_usd  numeric(10,2) not null check (precio_usd > 0),   -- precio por unidad al anotarlo
  nota        text not null default '',
  anulado     boolean not null default false,
  motivo      text not null default '',
  creado_por  uuid default auth.uid() references perfiles(id) on delete set null,
  creado      timestamptz not null default now()
);
create index if not exists extras_reserva on extras (reserva_id);
alter table extras enable row level security;
drop policy if exists "equipo ve extras" on extras;
create policy "equipo ve extras" on extras for select to authenticated using (tiene_algun_rol('{direccion,admin,recepcion,cocina,servicio,operaciones}'));
revoke insert, update, delete, truncate on extras from anon, authenticated;
grant select on extras to authenticated;

-- Lo que debe una estadía en extras (sin anulados) y lo que ya pagó de extras.
create or replace function extras_debe(p_reserva uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select round(sum(cantidad * precio_usd), 2) from extras where reserva_id = p_reserva and not anulado), 0)
$$;
create or replace function extras_pagado(p_reserva uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(monto) from pagos where reserva_id = p_reserva and tipo = 'Extras'), 0)
$$;
revoke execute on function extras_debe(uuid) from public, anon;
revoke execute on function extras_pagado(uuid) from public, anon;
grant execute on function extras_debe(uuid) to authenticated;
grant execute on function extras_pagado(uuid) to authenticated;

-- ---------- Lista de precios ----------
-- p: { id?, nombre, tipo, precio_usd, activo? }
create or replace function guardar_precio_extra(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'La lista de precios la manejan Dirección y Administración'; end if;
  if v is null then
    insert into extras_precios (nombre, tipo, precio_usd) values (trim(p->>'nombre'), coalesce(nullif(p->>'tipo', ''), 'otro'), (p->>'precio_usd')::numeric) returning id into v;
  else
    update extras_precios set nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre), tipo = coalesce(nullif(p->>'tipo', ''), tipo),
      precio_usd = coalesce(nullif(p->>'precio_usd', '')::numeric, precio_usd), activo = coalesce((p->>'activo')::boolean, activo)
    where id = v;
    if not found then raise exception 'Precio no encontrado'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'Ya hay un extra con ese nombre';
end $$;
revoke execute on function guardar_precio_extra(jsonb) from public, anon;
grant execute on function guardar_precio_extra(jsonb) to authenticated;

-- ---------- Anotar y anular ----------
-- p: { reserva_id, precio_id?, cantidad, nota?, nombre?, tipo?, precio_usd? }
-- De la lista: cualquiera del equipo en casa. Con precio libre (sin precio_id): solo Dirección y Administración.
create or replace function anotar_extra(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r reservas; pr extras_precios; v uuid; q numeric := nullif(p->>'cantidad', '')::numeric;
begin
  if not tiene_algun_rol('{direccion,admin,recepcion,cocina,servicio,operaciones}') then raise exception 'Tu rol no anota extras'; end if;
  select * into r from reservas where id = (p->>'reserva_id')::uuid;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado::text not in ('casa', 'finalizada', 'confirmada') then raise exception 'Los extras se anotan durante la estadía'; end if;
  if r.estado::text = 'confirmada' and r.llegada > current_date then raise exception 'Los extras se anotan durante la estadía'; end if;
  if q is null or q <= 0 or q > 999 then raise exception 'Escribe una cantidad mayor que cero'; end if;
  if nullif(p->>'precio_id', '') is not null then
    select * into pr from extras_precios where id = (p->>'precio_id')::uuid and activo;
    if not found then raise exception 'Ese extra ya no está en la lista'; end if;
    insert into extras (reserva_id, precio_id, nombre, tipo, cantidad, precio_usd, nota)
    values (r.id, pr.id, pr.nombre, pr.tipo, q, pr.precio_usd, left(trim(coalesce(p->>'nota', '')), 200)) returning id into v;
  else
    if not tiene_algun_rol('{direccion,admin}') then raise exception 'Elige el extra de la lista de precios'; end if;
    if length(trim(coalesce(p->>'nombre', ''))) < 2 then raise exception 'Escribe qué es'; end if;
    if nullif(p->>'precio_usd', '')::numeric is null or (p->>'precio_usd')::numeric <= 0 then raise exception 'Escribe el precio'; end if;
    insert into extras (reserva_id, nombre, tipo, cantidad, precio_usd, nota)
    values (r.id, left(trim(p->>'nombre'), 60), coalesce(nullif(p->>'tipo', ''), 'otro'), q, (p->>'precio_usd')::numeric, left(trim(coalesce(p->>'nota', '')), 200)) returning id into v;
  end if;
  return v;
end $$;
revoke execute on function anotar_extra(jsonb) from public, anon;
grant execute on function anotar_extra(jsonb) to authenticated;

-- Quien lo anotó lo quita el mismo día; después, Dirección o Administración con motivo.
create or replace function anular_extra(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare e extras;
begin
  select * into e from extras where id = p_id for update;
  if not found then raise exception 'Extra no encontrado'; end if;
  if e.anulado then raise exception 'Ya estaba quitado'; end if;
  if tiene_algun_rol('{direccion,admin}') then
    if e.creado::date <> current_date and length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escribe el motivo'; end if;
  elsif not (e.creado_por = auth.uid() and e.creado::date = current_date) then
    raise exception 'Solo quien lo anotó lo puede quitar, y el mismo día. Pídeselo a Dirección';
  end if;
  update extras set anulado = true, motivo = left(trim(coalesce(p_motivo, '')), 200) where id = p_id;
end $$;
revoke execute on function anular_extra(uuid, text) from public, anon;
grant execute on function anular_extra(uuid, text) to authenticated;

-- ---------- Cobrar ----------
-- p: { metodo, monto (USD), moneda?, monto_original?, tasa?, referencia, comprobante, efectivo_lo_tiene }
-- Queda en pagos con tipo «Extras»; no cambia reservas.pagado.
create or replace function cobrar_extras(p_reserva uuid, p jsonb) returns numeric
language plpgsql security definer set search_path = public as $$
declare
  r reservas;
  met   text := trim(coalesce(p->>'metodo',''));
  mon   text := 'USD';
  orig  numeric := nullif(p->>'monto_original','')::numeric;
  tasa  numeric := nullif(p->>'tasa','')::numeric;
  usd   numeric := nullif(p->>'monto','')::numeric;
  ref   text := left(trim(coalesce(p->>'referencia','')), 80);
  comp  text := trim(coalesce(p->>'comprobante',''));
  quien text := left(trim(coalesce(p->>'efectivo_lo_tiene','')), 80);
  efectivo boolean := met like 'Efectivo%';
  falta numeric;
begin
  if not tiene_algun_rol('{direccion,admin,recepcion}') then raise exception 'Tu rol no puede cobrar'; end if;
  select * into r from reservas where id = p_reserva for update;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if not (met = any(array['Zelle','Binance (USDT)','Efectivo USD','Pago móvil','Efectivo Bs'])) then raise exception 'Elige cómo pagó'; end if;
  if met in ('Pago móvil','Efectivo Bs') then
    mon := 'Bs';
    if orig is null or orig <= 0 then raise exception 'Escribe el monto en bolívares'; end if;
    if tasa is null or tasa <= 0 then raise exception 'Escribe la tasa del día'; end if;
    usd := round(orig / tasa, 2);
  else orig := usd; tasa := null; end if;
  if usd is null or usd <= 0 then raise exception 'El monto tiene que ser mayor que cero'; end if;
  if efectivo then ref := ''; elsif length(ref) < 4 then raise exception 'Escribe la referencia del pago'; end if;
  if efectivo and length(quien) < 2 then raise exception 'Anota quién tiene el dinero en efectivo'; end if;
  if comp = '' then raise exception '%', case when efectivo then 'Sube la foto del recibo firmado por el cliente' else 'Sube el comprobante del pago' end; end if;
  if comp not like p_reserva::text || '/%' then raise exception 'El comprobante no corresponde a esta reserva'; end if;
  falta := extras_debe(p_reserva) - extras_pagado(p_reserva);
  if usd > falta + 0.01 then raise exception 'Los extras pendientes son $%: no se puede cobrar más', greatest(falta, 0); end if;
  begin
    insert into pagos (reserva_id, monto, metodo, tipo, moneda, monto_original, tasa, referencia, comprobante_path, efectivo_lo_tiene)
    values (p_reserva, usd, met, 'Extras', mon, orig, tasa, ref, comp, quien);
  exception when unique_violation then
    raise exception 'Esa referencia ya está registrada en otro pago con %. Revisa que no sea el mismo pago.', met;
  end;
  return greatest(falta - usd, 0);
end $$;
revoke execute on function cobrar_extras(uuid, jsonb) from public, anon;
grant execute on function cobrar_extras(uuid, jsonb) to authenticated;

-- ---------- Lo que ve el huésped ----------
create or replace function portal_extras(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad, 'precio', precio_usd, 'total', round(cantidad * precio_usd, 2), 'fecha', creado::date) order by creado)
                       from extras where reserva_id = p_id and not anulado), '[]'),
    'total', extras_debe(p_id), 'pendiente', greatest(extras_debe(p_id) - extras_pagado(p_id), 0))
$$;
revoke all on function portal_extras(uuid) from public, anon, authenticated;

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
      'firmada', r.ficha_firmada, 'origen', r.ficha_origen,
      'de_antes', r.ficha_de is not null and r.ficha_firmada is null),
    'menu', portal_menu(p_id),
    'extras', portal_extras(p_id));
end $$;
revoke all on function portal_datos(uuid) from public, anon, authenticated;

drop trigger if exists bitacora_extras on extras;
create trigger bitacora_extras after insert or update on extras for each row
  execute function anotar_bitacora('reserva_id','nombre','cantidad','precio_usd','anulado','motivo');
drop trigger if exists bitacora_extras_precios on extras_precios;
create trigger bitacora_extras_precios after insert or update on extras_precios for each row
  execute function anotar_bitacora('nombre','tipo','precio_usd','activo');

do $$ begin
  begin alter publication supabase_realtime add table extras; exception when others then null; end;
  begin alter publication supabase_realtime add table extras_precios; exception when others then null; end;
end $$;
