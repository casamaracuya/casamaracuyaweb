-- =====================================================================
--  Casa Maracuyá · Cambiar fechas, reactivar y devolver dinero (migración 0034)
--  Especificación: docs/specs/cambiar-fechas.md
--
--  1. cambiar_fechas(): Dirección o Recepción mueven una reserva confirmada a
--     otras fechas, o reactivan una cancelada. Lo pagado sigue con la reserva.
--     Las reglas de cambio (15 días antes, máximo 2 cambios, reactivar dentro
--     de 6 meses) AVISAN pero no bloquean: queda anotado si se pasó alguna.
--  2. registrar_devolucion(): solo Dirección, solo reservas canceladas. Lo
--     devuelto deja de contar en Ingresos. El pago original no se borra.
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- 1. Historial de cambios de fecha ----------
create table if not exists cambios_fecha (
  id              uuid primary key default gen_random_uuid(),
  reserva_id      uuid not null references reservas(id) on delete cascade,
  llegada_antes   date not null,
  salida_antes    date not null,
  llegada_nueva   date not null,
  salida_nueva    date not null,
  total_antes     numeric(10,2),
  total_nuevo     numeric(10,2),
  reactivada      boolean not null default false,
  motivo          text not null,
  avisos          text[] not null default '{}',   -- menos_15_dias, mas_de_2_cambios, mas_de_6_meses
  hecho_por       uuid default auth.uid() references perfiles(id) on delete set null,
  hecho_en        timestamptz not null default now()
);
create index if not exists cambios_fecha_reserva on cambios_fecha (reserva_id, hecho_en);
alter table cambios_fecha enable row level security;
drop policy if exists "equipo lee cambios de fecha" on cambios_fecha;
create policy "equipo lee cambios de fecha" on cambios_fecha for select
  using (tiene_algun_rol('{direccion,recepcion,admin}'));
revoke insert, update, delete, truncate on cambios_fecha from anon, authenticated;
grant select on cambios_fecha to authenticated;

-- ---------- 2. Devoluciones ----------
create table if not exists devoluciones (
  id          uuid primary key default gen_random_uuid(),
  reserva_id  uuid not null references reservas(id) on delete cascade,
  monto       numeric(10,2) not null check (monto > 0),
  metodo      text not null,
  nota        text not null default '',
  fecha       date not null default current_date,
  creado_por  uuid default auth.uid() references perfiles(id) on delete set null,
  creado      timestamptz not null default now()
);
create index if not exists devoluciones_reserva on devoluciones (reserva_id);
alter table devoluciones enable row level security;
drop policy if exists "dinero lee devoluciones" on devoluciones;
create policy "dinero lee devoluciones" on devoluciones for select
  using (tiene_algun_rol('{direccion,admin,recepcion}'));
revoke insert, update, delete, truncate on devoluciones from anon, authenticated;
grant select on devoluciones to authenticated;

drop trigger if exists bitacora_cambios_fecha on cambios_fecha;
create trigger bitacora_cambios_fecha after insert or update or delete on cambios_fecha for each row
  execute function anotar_bitacora('llegada_antes','salida_antes','llegada_nueva','salida_nueva','total_antes','total_nuevo','reactivada','motivo','avisos');
drop trigger if exists bitacora_devoluciones on devoluciones;
create trigger bitacora_devoluciones after insert or update or delete on devoluciones for each row
  execute function anotar_bitacora('monto','metodo','nota','fecha','creado_por');

-- ---------- 3. Cambiar fechas o reactivar ----------
-- p_total: el total a cobrar con las fechas nuevas (null = deja el que ya tenía).
-- Devuelve { cambios, avisos, reactivada }.
create or replace function cambiar_fechas(p_reserva uuid, p_llegada date, p_salida date, p_total numeric, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r reservas; previos int; avisos text[] := '{}'; ultimo date; delta int; reactivar boolean;
begin
  if not tiene_algun_rol('{direccion,recepcion}') then
    raise exception 'Solo Dirección o Recepción pueden cambiar fechas';
  end if;
  select * into r from reservas where id = p_reserva for update;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado not in ('confirmada', 'cancelada') then
    raise exception 'Solo se cambian fechas de una reserva confirmada o cancelada';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del cambio'; end if;
  if p_llegada is null or p_salida is null or p_salida <= p_llegada then raise exception 'La salida tiene que ser después de la llegada'; end if;
  if p_llegada < current_date then raise exception 'La llegada no puede ser en el pasado'; end if;
  if p_salida - p_llegada > 60 then raise exception 'Máximo 60 noches'; end if;
  if p_total is not null and p_total < 0 then raise exception 'El total no puede ser negativo'; end if;
  if p_llegada = r.llegada and p_salida = r.salida and r.estado = 'confirmada' then raise exception 'Son las mismas fechas'; end if;
  if exists (select 1 from bloqueos b where b.desde < p_salida and p_llegada < b.hasta) then
    raise exception 'La casa está bloqueada en esas fechas';
  end if;

  reactivar := r.estado = 'cancelada';
  select count(*) into previos from cambios_fecha where reserva_id = p_reserva;
  if previos >= 2 then avisos := array_append(avisos, 'mas_de_2_cambios'); end if;
  if not reactivar and r.llegada - current_date < 15 then avisos := array_append(avisos, 'menos_15_dias'); end if;
  if reactivar then
    select max(fecha) into ultimo from pagos where reserva_id = p_reserva;
    if ultimo is not null and ultimo < current_date - 180 then avisos := array_append(avisos, 'mas_de_6_meses'); end if;
  end if;

  delta := p_llegada - r.llegada;
  begin
    update reservas set llegada = p_llegada, salida = p_salida, total = coalesce(p_total, total) where id = p_reserva;
    if reactivar then
      perform cambiar_estado(p_reserva, 'confirmada');   -- vuelve a crear las tareas de llegada
    else
      update tareas set para = greatest(current_date, para + delta)
      where reserva_id = p_reserva and not hecha and para is not null;
    end if;
  exception when exclusion_violation then
    raise exception 'Esas fechas ya están ocupadas por otra reserva';
  end;

  insert into cambios_fecha (reserva_id, llegada_antes, salida_antes, llegada_nueva, salida_nueva, total_antes, total_nuevo, reactivada, motivo, avisos)
  values (p_reserva, r.llegada, r.salida, p_llegada, p_salida, r.total, coalesce(p_total, r.total), reactivar, trim(p_motivo), avisos);

  return jsonb_build_object('cambios', previos + 1, 'avisos', to_jsonb(avisos), 'reactivada', reactivar);
end $$;
revoke execute on function cambiar_fechas(uuid, date, date, numeric, text) from public, anon;
grant execute on function cambiar_fechas(uuid, date, date, numeric, text) to authenticated;

-- ---------- 4. Devolver dinero ----------
create or replace function registrar_devolucion(p_reserva uuid, p_monto numeric, p_metodo text, p_nota text) returns numeric
language plpgsql security definer set search_path = public as $$
declare r reservas; pagado numeric; devuelto numeric;
begin
  if not tiene_algun_rol('{direccion}') then raise exception 'Solo Dirección puede registrar una devolución'; end if;
  select * into r from reservas where id = p_reserva for update;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado <> 'cancelada' then raise exception 'Solo se devuelve dinero de una reserva cancelada'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El monto tiene que ser mayor que cero'; end if;
  if coalesce(trim(p_metodo), '') = '' then raise exception 'Indica cómo se devolvió'; end if;
  select coalesce(sum(monto), 0) into pagado from pagos where reserva_id = p_reserva;
  select coalesce(sum(monto), 0) into devuelto from devoluciones where reserva_id = p_reserva;
  if p_monto > pagado - devuelto then
    raise exception 'No se puede devolver más de lo que pagó (queda %)', pagado - devuelto;
  end if;
  insert into devoluciones (reserva_id, monto, metodo, nota) values (p_reserva, p_monto, trim(p_metodo), coalesce(trim(p_nota), ''));
  return pagado - devuelto - p_monto;
end $$;
revoke execute on function registrar_devolucion(uuid, numeric, text, text) from public, anon;
grant execute on function registrar_devolucion(uuid, numeric, text, text) to authenticated;
