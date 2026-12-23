-- =====================================================================
--  Casa Maracuyá · Nómina y gastos fijos (migración 0040)
--  Spec: docs/specs/nomina.md
--
--  nomina_personas   quién cobra sueldo (con o sin usuario del panel), en dólares,
--                    quincenal, mensual o semanal.
--  nomina_prestamos  préstamos (por cuotas) y adelantos (de una vez). Salen de una cuenta
--                    de la casa como movimiento «prestamo»: no es gasto, el dinero vuelve.
--  nomina_pagos      un pago por persona y período: sueldo − descuentos ± ajuste = neto.
--                    El neto se registra como gasto «Sueldos» con su comprobante (0038).
--  gastos_fijos      internet, luz, gas…: día del mes, monto aproximado y la persona
--                    responsable de pagarlo. movimientos.gasto_fijo_id + mes_fijo marcan
--                    qué mes quedó pagado.
--  Solo Dirección y Administración ven la nómina. Cada gasto fijo lo ve también su responsable.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Movimiento «prestamo» ----------
alter table movimientos drop constraint if exists movimientos_tipo_check;
alter table movimientos add constraint movimientos_tipo_check
  check (tipo in ('gasto', 'asignacion', 'devolucion', 'inyeccion', 'cambio', 'ajuste', 'prestamo'));

-- ---------- 2. Tablas ----------
create table if not exists nomina_personas (
  id         uuid primary key default gen_random_uuid(),
  perfil_id  uuid references perfiles(id) on delete set null,
  nombre     text not null check (length(trim(nombre)) between 2 and 60),
  cargo      text not null default '',
  sueldo_usd numeric(10,2) not null check (sueldo_usd >= 0),
  frecuencia text not null default 'quincenal' check (frecuencia in ('quincenal', 'mensual', 'semanal')),
  desde      date not null default current_date,
  activo     boolean not null default true,
  creado     timestamptz not null default now()
);
create unique index if not exists nomina_perfil_unico on nomina_personas (perfil_id) where perfil_id is not null and activo;

create table if not exists nomina_prestamos (
  id               uuid primary key default gen_random_uuid(),
  persona_id       uuid not null references nomina_personas(id) on delete restrict,
  tipo             text not null check (tipo in ('prestamo', 'adelanto')),
  monto            numeric(10,2) not null check (monto > 0),     -- en dólares
  cuota            numeric(10,2) not null check (cuota > 0),     -- lo que se descuenta por pago
  saldo            numeric(10,2) not null check (saldo >= 0),
  nota             text not null default '',
  movimiento_id    uuid references movimientos(id) on delete restrict,
  creado_por       uuid default auth.uid() references perfiles(id) on delete set null,
  creado           timestamptz not null default now()
);

create table if not exists nomina_pagos (
  id             uuid primary key default gen_random_uuid(),
  persona_id     uuid not null references nomina_personas(id) on delete restrict,
  periodo_desde  date not null,
  periodo_hasta  date not null check (periodo_hasta >= periodo_desde),
  sueldo         numeric(10,2) not null,
  descuentos     jsonb not null default '[]',
  ajuste         numeric(10,2) not null default 0,
  motivo         text not null default '',
  neto_usd       numeric(10,2) not null check (neto_usd > 0),
  movimiento_id  uuid not null references movimientos(id) on delete restrict,
  creado_por     uuid default auth.uid() references perfiles(id) on delete set null,
  creado         timestamptz not null default now(),
  unique (persona_id, periodo_desde)
);

create table if not exists gastos_fijos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null check (length(trim(nombre)) between 2 and 60),
  categoria   text not null references categorias_gasto(clave) on delete restrict,
  monto_aprox numeric(16,2) check (monto_aprox > 0),
  moneda      text not null default 'USD' check (moneda in ('USD', 'VES')),
  dia_mes     int not null check (dia_mes between 1 and 28),
  responsable uuid references perfiles(id) on delete set null,
  activo      boolean not null default true,
  creado      timestamptz not null default now()
);
alter table movimientos add column if not exists gasto_fijo_id uuid references gastos_fijos(id) on delete restrict;
alter table movimientos add column if not exists mes_fijo text check (mes_fijo ~ '^\d{4}-\d{2}$');
create unique index if not exists movimientos_fijo_mes on movimientos (gasto_fijo_id, mes_fijo) where gasto_fijo_id is not null;

alter table nomina_personas enable row level security;
alter table nomina_prestamos enable row level security;
alter table nomina_pagos enable row level security;
alter table gastos_fijos enable row level security;

drop policy if exists "ve nomina" on nomina_personas;
create policy "ve nomina" on nomina_personas for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
drop policy if exists "ve prestamos" on nomina_prestamos;
create policy "ve prestamos" on nomina_prestamos for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
drop policy if exists "ve pagos nomina" on nomina_pagos;
create policy "ve pagos nomina" on nomina_pagos for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
drop policy if exists "ve gastos fijos" on gastos_fijos;
create policy "ve gastos fijos" on gastos_fijos for select to authenticated using (tiene_algun_rol('{direccion,admin}') or responsable = auth.uid());
revoke insert, update, delete, truncate on nomina_personas, nomina_prestamos, nomina_pagos, gastos_fijos from anon, authenticated;
grant select on nomina_personas, nomina_prestamos, nomina_pagos, gastos_fijos to authenticated;

-- ---------- 3. Personas ----------
-- p: { id?, perfil_id, nombre, cargo, sueldo_usd, frecuencia, desde, activo }
create or replace function guardar_persona(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid; per uuid := nullif(p->>'perfil_id', '')::uuid; n text := trim(coalesce(p->>'nombre', ''));
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración manejan la nómina'; end if;
  if n = '' and per is not null then select nombre into n from perfiles where id = per; end if;
  if v is null then
    insert into nomina_personas (perfil_id, nombre, cargo, sueldo_usd, frecuencia, desde)
    values (per, n, trim(coalesce(p->>'cargo', '')), (p->>'sueldo_usd')::numeric, coalesce(p->>'frecuencia', 'quincenal'), coalesce(nullif(p->>'desde', '')::date, current_date))
    returning id into v;
  else
    update nomina_personas set perfil_id = per, nombre = n, cargo = trim(coalesce(p->>'cargo', cargo)),
      sueldo_usd = coalesce(nullif(p->>'sueldo_usd', '')::numeric, sueldo_usd), frecuencia = coalesce(p->>'frecuencia', frecuencia),
      activo = coalesce((p->>'activo')::boolean, activo)
    where id = v;
    if not found then raise exception 'Persona no encontrada'; end if;
  end if;
  return v;
exception when unique_violation then raise exception 'Esa persona ya está en la nómina';
end $$;
revoke execute on function guardar_persona(jsonb) from public, anon;
grant execute on function guardar_persona(jsonb) to authenticated;

-- ---------- 4. Préstamo o adelanto ----------
-- p: { persona_id, tipo, monto (USD), cuota, caja_origen, fecha, tasa?, nota, comprobante_path }
create or replace function dar_prestamo(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare per nomina_personas; c cajas; m numeric := nullif(p->>'monto', '')::numeric; cu numeric; t text := coalesce(p->>'tipo', 'prestamo');
  f date := coalesce(nullif(p->>'fecha', '')::date, current_date); tz numeric := nullif(p->>'tasa', '')::numeric; foto text := coalesce(p->>'comprobante_path', '');
  mv uuid; v uuid; enCaja numeric;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración dan préstamos'; end if;
  select * into per from nomina_personas where id = (p->>'persona_id')::uuid and activo;
  if not found then raise exception 'Persona no encontrada'; end if;
  if t not in ('prestamo', 'adelanto') then raise exception 'Tipo no válido'; end if;
  if m is null or m <= 0 then raise exception 'El monto tiene que ser mayor que cero'; end if;
  cu := case when t = 'adelanto' then m else coalesce(nullif(p->>'cuota', '')::numeric, m) end;
  if cu <= 0 or cu > m then raise exception 'La cuota tiene que estar entre 0 y el monto'; end if;
  if length(foto) < 6 or split_part(foto, '/', 1) <> auth.uid()::text then raise exception 'Falta el comprobante'; end if;
  select * into c from cajas where id = (p->>'caja_origen')::uuid and activa and tipo = 'casa';
  if not found then raise exception 'Elige la cuenta de la casa de donde sale'; end if;
  if c.moneda = 'VES' then
    if tz is null then select t2.usd into tz from tasas t2 where t2.fecha <= f and t2.usd is not null order by t2.fecha desc limit 1; end if;
    if tz is null or tz <= 0 then raise exception 'Falta la tasa BCV del dólar de ese día'; end if;
    enCaja := round(m * tz, 2);
  else enCaja := m; tz := null; end if;
  insert into movimientos (tipo, fecha, caja_origen, monto, tasa, monto_usd, concepto, comprobante_path)
  values ('prestamo', f, c.id, enCaja, tz, m, (case when t = 'adelanto' then 'Adelanto a ' else 'Préstamo a ' end) || per.nombre, foto)
  returning id into mv;
  insert into nomina_prestamos (persona_id, tipo, monto, cuota, saldo, nota, movimiento_id)
  values (per.id, t, m, cu, m, left(trim(coalesce(p->>'nota', '')), 200), mv) returning id into v;
  return v;
end $$;
revoke execute on function dar_prestamo(jsonb) from public, anon;
grant execute on function dar_prestamo(jsonb) to authenticated;

-- Sueldo de un período según la frecuencia.
create or replace function sueldo_periodo(per nomina_personas) returns numeric
language sql immutable as $$
  select round(case per.frecuencia when 'quincenal' then per.sueldo_usd / 2 when 'semanal' then per.sueldo_usd * 12 / 52 else per.sueldo_usd end, 2)
$$;

-- ---------- 5. Pagar la nómina ----------
-- p: { persona_id, desde, hasta, descuentos: [{prestamo_id, monto}], ajuste, motivo,
--      caja_origen, fecha, tasa?, comprobante_path, verificacion? }
create or replace function pagar_nomina(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare per nomina_personas; c cajas; d jsonb; pr nomina_prestamos; s numeric; desc_total numeric := 0; aj numeric := coalesce(nullif(p->>'ajuste', '')::numeric, 0);
  neto numeric; f date := coalesce(nullif(p->>'fecha', '')::date, current_date); tz numeric := nullif(p->>'tasa', '')::numeric; mv uuid; v uuid; lista jsonb := '[]'; enCaja numeric; dm numeric;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración pagan la nómina'; end if;
  select * into per from nomina_personas where id = (p->>'persona_id')::uuid;
  if not found then raise exception 'Persona no encontrada'; end if;
  if nullif(p->>'desde', '') is null or nullif(p->>'hasta', '') is null or (p->>'hasta')::date < (p->>'desde')::date then raise exception 'Período no válido'; end if;
  if exists (select 1 from nomina_pagos where persona_id = per.id and periodo_desde = (p->>'desde')::date) then raise exception 'Ese período ya está pagado'; end if;
  if aj <> 0 and length(trim(coalesce(p->>'motivo', ''))) < 3 then raise exception 'Escribe el motivo del ajuste'; end if;
  s := sueldo_periodo(per);
  for d in select * from jsonb_array_elements(coalesce(p->'descuentos', '[]')) loop
    dm := nullif(d->>'monto', '')::numeric;
    if dm is null or dm <= 0 then continue; end if;
    select * into pr from nomina_prestamos where id = (d->>'prestamo_id')::uuid and persona_id = per.id for update;
    if not found then raise exception 'Préstamo no encontrado'; end if;
    if dm > pr.saldo then raise exception 'El descuento pasa de lo que debe (%)', pr.saldo; end if;
    update nomina_prestamos set saldo = saldo - dm where id = pr.id;
    desc_total := desc_total + dm;
    lista := lista || jsonb_build_object('prestamo_id', pr.id, 'tipo', pr.tipo, 'monto', dm);
  end loop;
  neto := s - desc_total + aj;
  if neto <= 0 then raise exception 'El neto a pagar queda en % : revisa los descuentos', neto; end if;
  select * into c from cajas where id = (p->>'caja_origen')::uuid and activa;
  if not found then raise exception 'Elige la cuenta de donde sale'; end if;
  if c.moneda = 'VES' then
    if tz is null then select t2.usd into tz from tasas t2 where t2.fecha <= f and t2.usd is not null order by t2.fecha desc limit 1; end if;
    if tz is null or tz <= 0 then raise exception 'Falta la tasa BCV del dólar de ese día'; end if;
    enCaja := round(neto * tz, 2);
  else enCaja := neto; tz := null; end if;
  mv := registrar_movimiento(jsonb_build_object('tipo', 'gasto', 'fecha', f, 'caja_origen', c.id, 'monto', enCaja, 'tasa', tz, 'categoria', 'sueldos',
    'concepto', 'Sueldo de ' || per.nombre || ' (' || to_char((p->>'desde')::date, 'DD/MM') || ' al ' || to_char((p->>'hasta')::date, 'DD/MM') || ')',
    'comprobante_path', p->>'comprobante_path', 'verificacion', coalesce(p->>'verificacion', '')));
  insert into nomina_pagos (persona_id, periodo_desde, periodo_hasta, sueldo, descuentos, ajuste, motivo, neto_usd, movimiento_id)
  values (per.id, (p->>'desde')::date, (p->>'hasta')::date, s, lista, aj, left(trim(coalesce(p->>'motivo', '')), 200), neto, mv)
  returning id into v;
  return v;
end $$;
revoke execute on function pagar_nomina(jsonb) from public, anon;
grant execute on function pagar_nomina(jsonb) to authenticated;

-- ---------- 6. Gastos fijos ----------
-- p: { id?, nombre, categoria, monto_aprox, moneda, dia_mes, responsable, activo }
create or replace function guardar_gasto_fijo(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p->>'id', '')::uuid;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración agregan gastos fijos'; end if;
  if v is null then
    insert into gastos_fijos (nombre, categoria, monto_aprox, moneda, dia_mes, responsable)
    values (trim(coalesce(p->>'nombre', '')), p->>'categoria', nullif(p->>'monto_aprox', '')::numeric, coalesce(p->>'moneda', 'USD'),
            (p->>'dia_mes')::int, nullif(p->>'responsable', '')::uuid)
    returning id into v;
  else
    update gastos_fijos set nombre = coalesce(nullif(trim(p->>'nombre'), ''), nombre), categoria = coalesce(p->>'categoria', categoria),
      monto_aprox = case when p ? 'monto_aprox' then nullif(p->>'monto_aprox', '')::numeric else monto_aprox end,
      moneda = coalesce(p->>'moneda', moneda), dia_mes = coalesce(nullif(p->>'dia_mes', '')::int, dia_mes),
      responsable = case when p ? 'responsable' then nullif(p->>'responsable', '')::uuid else responsable end,
      activo = coalesce((p->>'activo')::boolean, activo)
    where id = v;
    if not found then raise exception 'Gasto fijo no encontrado'; end if;
  end if;
  return v;
end $$;
revoke execute on function guardar_gasto_fijo(jsonb) from public, anon;
grant execute on function guardar_gasto_fijo(jsonb) to authenticated;

-- Pagar un gasto fijo: el gasto (0038) y la marca del mes, en un paso. Lo puede pagar su responsable.
-- p: lo mismo que registrar_movimiento, más gasto_fijo_id y mes (AAAA-MM).
create or replace function pagar_gasto_fijo(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g gastos_fijos; v uuid; mes text := p->>'mes';
begin
  select * into g from gastos_fijos where id = (p->>'gasto_fijo_id')::uuid and activo;
  if not found then raise exception 'Gasto fijo no encontrado'; end if;
  if not (tiene_algun_rol('{direccion,admin}') or g.responsable = auth.uid()) then raise exception 'Este gasto fijo no está a tu cargo'; end if;
  if mes is null or mes !~ '^\d{4}-\d{2}$' then raise exception 'Mes no válido'; end if;
  if exists (select 1 from movimientos where gasto_fijo_id = g.id and mes_fijo = mes) then raise exception 'Ese mes ya está pagado'; end if;
  v := registrar_movimiento((p - 'gasto_fijo_id' - 'mes') || jsonb_build_object('tipo', 'gasto', 'categoria', coalesce(nullif(p->>'categoria', ''), g.categoria),
    'concepto', coalesce(nullif(p->>'concepto', ''), g.nombre)));
  update movimientos set gasto_fijo_id = g.id, mes_fijo = mes where id = v;
  return v;
end $$;
revoke execute on function pagar_gasto_fijo(jsonb) from public, anon;
grant execute on function pagar_gasto_fijo(jsonb) to authenticated;

-- ---------- 7. Bitácora ----------
drop trigger if exists bitacora_nomina_personas on nomina_personas;
create trigger bitacora_nomina_personas after insert or update on nomina_personas for each row
  execute function anotar_bitacora('perfil_id','nombre','cargo','sueldo_usd','frecuencia','activo');
drop trigger if exists bitacora_nomina_prestamos on nomina_prestamos;
create trigger bitacora_nomina_prestamos after insert or update on nomina_prestamos for each row
  execute function anotar_bitacora('persona_id','tipo','monto','cuota','saldo','movimiento_id');
drop trigger if exists bitacora_nomina_pagos on nomina_pagos;
create trigger bitacora_nomina_pagos after insert on nomina_pagos for each row
  execute function anotar_bitacora('persona_id','periodo_desde','periodo_hasta','sueldo','descuentos','ajuste','motivo','neto_usd','movimiento_id');
drop trigger if exists bitacora_gastos_fijos on gastos_fijos;
create trigger bitacora_gastos_fijos after insert or update on gastos_fijos for each row
  execute function anotar_bitacora('nombre','categoria','monto_aprox','moneda','dia_mes','responsable','activo');
