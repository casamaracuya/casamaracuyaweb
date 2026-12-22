-- =====================================================================
--  Casa Maracuyá · Reservar con abono, varios pagos y bolívares (migración 0035)
--  Especificación: docs/specs/abonos.md
--
--  1. La reserva se confirma con el primer abono (lo normal es el 70 %). El
--     saldo queda pendiente sin límite y vence 7 días antes de la llegada:
--     10 días antes, Recepción tiene la tarea «Cobrar saldo». Al completar el
--     100 % esa tarea se marca sola como hecha.
--  2. «Reserva pagada» acepta varios pagos a la vez y el correo es opcional.
--  3. Vuelven Pago móvil y Efectivo Bs, a la tasa BCV del euro.
--  4. Tabla «tasas»: la tasa del euro de cada día (la trae el panel del BCV).
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- ---------- Tarea de cobrar el saldo ----------
-- Crea (o actualiza) la tarea «Cobrar saldo» de una reserva con saldo pendiente, o la
-- marca hecha si ya está pagada completa. Uso interno.
create or replace function tarea_saldo(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r reservas; g text; falta numeric; t uuid;
begin
  select * into r from reservas where id = p_reserva;
  if not found then return; end if;
  falta := greatest(coalesce(r.total, 0) - coalesce(r.pagado, 0), 0);
  select id into t from tareas where reserva_id = p_reserva and titulo like 'Cobrar saldo%' and not hecha limit 1;
  if falta <= 0 or r.estado not in ('confirmada','casa') then
    if t is not null then update tareas set hecha = true where id = t; end if;
    return;
  end if;
  select nombre into g from huespedes where id = r.huesped_id;
  if t is null then
    insert into tareas (area, titulo, reserva_id, para)
    values ('recepcion', format('Cobrar saldo de $%s a %s (vence el %s)', round(falta), coalesce(g, 'el huésped'), to_char(r.llegada - 7, 'DD/MM')),
            p_reserva, greatest(current_date, r.llegada - 10));
  else
    update tareas set titulo = format('Cobrar saldo de $%s a %s (vence el %s)', round(falta), coalesce(g, 'el huésped'), to_char(r.llegada - 7, 'DD/MM')),
                      para = greatest(current_date, r.llegada - 10)
    where id = t;
  end if;
end $$;
revoke execute on function tarea_saldo(uuid) from public, anon, authenticated;

-- Si cambian las fechas o el total de una reserva, la tarea del saldo se ajusta sola.
create or replace function saldo_al_cambiar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.llegada, new.total, new.pagado, new.estado) is distinct from (old.llegada, old.total, old.pagado, old.estado) then
    perform tarea_saldo(new.id);
  end if;
  return null;
end $$;
revoke execute on function saldo_al_cambiar() from public, anon, authenticated;
drop trigger if exists saldo_reserva on reservas;
-- Se revisa al final de la operación (diferido): así, si cambiar_fechas también mueve las tareas,
-- la del saldo queda siempre 10 días antes de la llegada nueva.
create constraint trigger saldo_reserva after update of llegada, total, pagado, estado on reservas
  deferrable initially deferred for each row execute function saldo_al_cambiar();

-- ---------- Tasa BCV del euro ----------
create table if not exists tasas (
  fecha       date primary key,
  eur         numeric(14,4) not null check (eur > 0),
  usd         numeric(14,4),
  fuente      text not null default 'bcv',      -- bcv, bcv.today o manual
  actualizada timestamptz not null default now(),
  puesta_por  uuid references perfiles(id) on delete set null
);
alter table tasas enable row level security;
drop policy if exists "equipo lee tasas" on tasas;
create policy "equipo lee tasas" on tasas for select using (tiene_algun_rol('{direccion,admin,recepcion}'));
revoke insert, update, delete, truncate on tasas from anon, authenticated;
grant select on tasas to authenticated;

-- Dirección o Administración corrigen la tasa del día a mano (si el BCV no respondió).
create or replace function fijar_tasa(p_eur numeric, p_fecha date default current_date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'Solo Dirección o Administración cambian la tasa'; end if;
  if p_eur is null or p_eur <= 0 then raise exception 'Escribe una tasa válida'; end if;
  insert into tasas (fecha, eur, fuente, puesta_por) values (p_fecha, p_eur, 'manual', auth.uid())
  on conflict (fecha) do update set eur = excluded.eur, fuente = 'manual', actualizada = now(), puesta_por = auth.uid();
end $$;
revoke execute on function fijar_tasa(numeric, date) from public, anon;
grant execute on function fijar_tasa(numeric, date) to authenticated;

-- ---------- Aplicar un pago: confirma con el primer abono ----------
create or replace function aplicar_pago(p_reserva uuid, p jsonb, p_cot uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r reservas;
    met   text := trim(coalesce(p->>'metodo',''));
  mon   text := coalesce(nullif(p->>'moneda',''), 'USD');
  orig  numeric := nullif(p->>'monto_original','')::numeric;
  tasa  numeric := nullif(p->>'tasa','')::numeric;
  usd   numeric := nullif(p->>'monto','')::numeric;
  ref   text := left(trim(coalesce(p->>'referencia','')), 80);
  comp  text := trim(coalesce(p->>'comprobante',''));
  quien text := left(trim(coalesce(p->>'efectivo_lo_tiene','')), 80);
  tot   numeric := nullif(p->>'total','')::numeric;
  efectivo boolean := met like 'Efectivo%';
  nuevo_pagado numeric; confirma boolean := false;
begin
  select * into r from reservas where id = p_reserva for update;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado in ('rechazada','vencida','cancelada') then raise exception 'Esta solicitud ya está cerrada. Revisa las fechas y créala de nuevo'; end if;
  if met in ('Pago móvil','Efectivo Bs') then mon := 'Bs'; end if;
  if met in ('Zelle','Binance (USDT)','Efectivo USD') then mon := 'USD'; end if;
  if mon = 'Bs' then usd := round(orig / tasa, 2); else orig := usd; tasa := null; end if;
  if efectivo then ref := ''; end if;

  if tot is not null then update reservas set total = tot where id = p_reserva; r.total := tot; end if;
  if p_cot is not null then
    update reservas set cotizacion_id = p_cot where id = p_reserva;
    update cotizaciones set reserva_id = p_reserva where id = p_cot and reserva_id is null;
  end if;

  begin
    insert into pagos (reserva_id, monto, metodo, tipo, moneda, monto_original, tasa, referencia, comprobante_path, efectivo_lo_tiene, cotizacion_id, creado_por)
    values (p_reserva, usd, met, case when r.pagado > 0 then 'Pago final' else 'Pago' end, mon, orig, tasa, ref, comp, quien, p_cot,
            coalesce(nullif(p->>'cobrado_por','')::uuid, auth.uid()));
  exception when unique_violation then
    raise exception 'Esa referencia ya está registrada en otro pago con %. Revisa que no sea el mismo pago.', met;
  end;

  nuevo_pagado := r.pagado + usd;
  update reservas set pagado = nuevo_pagado,
    concepto = coalesce(nullif(left(trim(coalesce(p->>'concepto','')), 200), ''), concepto)
  where id = p_reserva;
  -- 0035: la reserva se confirma con el primer abono, sea del monto que sea (lo normal es el 70 %).
  -- El saldo queda pendiente hasta completar el 100 %, y vence 7 días antes de la llegada.
  if r.estado in ('nueva','conversacion','pre') and nuevo_pagado > 0 then
    perform cambiar_estado(p_reserva, 'confirmada'); confirma := true;
  end if;
  select * into r from reservas where id = p_reserva;
  if r.estado in ('confirmada','casa') then perform tarea_saldo(p_reserva); end if;
  select * into r from reservas where id = p_reserva;
  return jsonb_build_object('confirmada', confirma, 'localizador', r.localizador,
    'pagado', r.pagado, 'total', r.total, 'falta', greatest(r.total - r.pagado, 0),
    'saldo_vence', case when r.total > r.pagado then r.llegada - 7 end);
end $$;
revoke execute on function aplicar_pago(uuid, jsonb, uuid) from public, anon, authenticated;

-- ---------- Registrar un pago: vuelven Pago móvil y Efectivo Bs (tasa BCV del euro) ----------
create or replace function registrar_pago(p_reserva uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r reservas; c cotizaciones;
  metodos constant text[] := '{Zelle,"Binance (USDT)","Efectivo USD","Pago móvil","Efectivo Bs"}';
  met  text := trim(coalesce(p->>'metodo',''));
  mon  text := coalesce(nullif(p->>'moneda',''), 'USD');
  orig numeric := nullif(p->>'monto_original','')::numeric;
  tasa numeric := nullif(p->>'tasa','')::numeric;
  usd  numeric := nullif(p->>'monto','')::numeric;
  ref  text := trim(coalesce(p->>'referencia',''));
  comp text := trim(coalesce(p->>'comprobante',''));
  quien text := trim(coalesce(p->>'efectivo_lo_tiene',''));
  tot  numeric := nullif(p->>'total','')::numeric;
  cod  text := upper(regexp_replace(coalesce(p->>'cotizacion',''), '\s', '', 'g'));
  mot  text := left(trim(coalesce(p->>'motivo','')), 500);
  efectivo boolean := met like 'Efectivo%';
  dif text[] := '{}'; det text[] := '{}'; cot_total numeric; a uuid;
begin
  if not tiene_algun_rol('{direccion,admin,recepcion}') then raise exception 'Tu rol no puede registrar pagos'; end if;
  -- «cobrado_por» solo lo pone esta función al dejar un cobro en espera; nunca se acepta del panel.
  p := p - 'cobrado_por';
  select * into r from reservas where id = p_reserva;
  if not found then raise exception 'Reserva no encontrada'; end if;
  if r.estado in ('rechazada','vencida','cancelada') then raise exception 'Esta solicitud ya está cerrada. Revisa las fechas y créala de nuevo'; end if;

  -- Los datos del pago
  if not (met = any(metodos)) then raise exception 'Elige cómo pagó'; end if;
  if met in ('Pago móvil','Efectivo Bs') then mon := 'Bs'; end if;
  if met in ('Zelle','Binance (USDT)','Efectivo USD') then mon := 'USD'; end if;
  if mon = 'Bs' then
    if orig is null or orig <= 0 then raise exception 'Escribe el monto en bolívares'; end if;
    if tasa is null or tasa <= 0 then raise exception 'Escribe la tasa del día (Bs. por cada euro, BCV)'; end if;
    usd := round(orig / tasa, 2);
  end if;
  if usd is null or usd <= 0 then raise exception 'El monto tiene que ser mayor que cero'; end if;
  if not efectivo and length(ref) < 4 then raise exception 'Escribe la referencia del pago'; end if;
  if efectivo and length(quien) < 2 then raise exception 'Anota quién tiene el dinero en efectivo'; end if;
  if comp = '' then raise exception '%', case when efectivo then 'Sube la foto del recibo firmado por el cliente' else 'Sube el comprobante del pago' end; end if;
  if comp not like p_reserva::text || '/%' then raise exception 'El comprobante no corresponde a esta reserva'; end if;
  if not efectivo and exists (select 1 from pagos where lower(metodo) = lower(met) and upper(regexp_replace(referencia, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(ref, '[^A-Za-z0-9]', '', 'g'))) then
    raise exception 'Esa referencia ya está registrada en otro pago con %. Revisa que no sea el mismo pago.', met;
  end if;
  if not efectivo and exists (select 1 from aprobaciones where estado = 'pendiente' and lower(pago->>'metodo') = lower(met)
      and upper(regexp_replace(coalesce(pago->>'referencia',''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(ref, '[^A-Za-z0-9]', '', 'g'))) then
    raise exception 'Esa referencia ya está en un cobro que espera aprobación';
  end if;

  -- La cotización
  if cod = '' and r.cotizacion_id is not null then select * into c from cotizaciones where id = r.cotizacion_id;
  elsif cod <> '' then
    select * into c from cotizaciones where codigo = cod;
    if not found then raise exception 'No existe la cotización %. Revisa el código', cod; end if;
  end if;
  if c.id is null then
    dif := array_append(dif, 'sin_cotizacion'); det := array_append(det, 'No tiene cotización');
  else
    if c.vence < current_date and r.cotizacion_id is distinct from c.id then dif := array_append(dif, 'vencida'); det := array_append(det, format('La cotización %s venció el %s', c.codigo, to_char(c.vence, 'DD/MM'))); end if;
    if c.llegada is not null and (c.llegada <> r.llegada or c.salida <> r.salida) then
      dif := array_append(dif, 'fechas'); det := array_append(det, format('La cotización es del %s al %s', to_char(c.llegada, 'DD/MM'), to_char(c.salida, 'DD/MM')));
    end if;
    -- 0025: también las personas. Una cotización para 6 no sirve para cobrarle a un grupo de 8.
    if c.personas is not null and c.personas <> r.personas then
      dif := array_append(dif, 'personas'); det := array_append(det, format('La cotización es para %s personas y la reserva para %s', c.personas, r.personas));
    end if;
    cot_total := nullif(c.totales->>(r.plan::text), '')::numeric;
    if cot_total is null then dif := array_append(dif, 'paquete'); det := array_append(det, format('La cotización no incluye el plan %s', r.plan));
    else
      if tot is not null and tot <> cot_total then dif := array_append(dif, 'monto'); det := array_append(det, format('El total cotizado es $%s y se puso $%s', cot_total, tot)); end if;
      tot := coalesce(tot, cot_total);
      if r.pagado + usd > cot_total then dif := array_append(dif, 'monto'); det := array_append(det, format('Con este pago se cobraría $%s, más que los $%s cotizados', r.pagado + usd, cot_total)); end if;
    end if;
  end if;

  if cardinality(dif) = 0 then
    return aplicar_pago(p_reserva, p || jsonb_build_object('total', tot), c.id);
  end if;

  -- Algo no coincide: queda en espera.
  if length(mot) < 5 then raise exception 'El cobro no coincide con la cotización (%). Escribe el motivo para pedir la aprobación', array_to_string(det, '; '); end if;
  insert into aprobaciones (reserva_id, cotizacion_id, pago, diferencias, detalle, motivo)
  values (p_reserva, c.id, p || jsonb_build_object('total', tot, 'cobrado_por', auth.uid()), dif, array_to_string(det, '. '), mot)
  returning id into a;
  return jsonb_build_object('pendiente', true, 'aprobacion', a, 'diferencias', dif, 'detalle', array_to_string(det, '. '));
end $$;
revoke execute on function registrar_pago(uuid, jsonb) from public, anon;
grant execute on function registrar_pago(uuid, jsonb) to authenticated;

-- ---------- Reserva pagada: varios pagos y correo opcional ----------
create or replace function crear_reserva_pagada(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  nom  text := left(regexp_replace(trim(coalesce(p->>'nombre','')), '\s+', ' ', 'g'), 120);
  tel  text := left(trim(coalesce(p->>'telefono','')), 40);
  mail text := lower(left(trim(coalesce(p->>'email','')), 160));
  n    text := right(regexp_replace(tel, '\D', '', 'g'), 10);
  lleg date := nullif(p->>'llegada','')::date;
  sal  date := nullif(p->>'salida','')::date;
  per  int  := coalesce(nullif(p->>'personas','')::int, 0);
  h uuid; res jsonb; pg jsonb; n_ok int := 0; pend int := 0; rr reservas;
begin
  if not tiene_algun_rol('{direccion,admin,recepcion}') then raise exception 'Tu rol no puede registrar reservas pagadas'; end if;
  if length(nom) < 2 then raise exception 'Escribe el nombre del cliente'; end if;
  if length(n) < 7 then raise exception 'Escribe el WhatsApp del cliente'; end if;
  -- 0035: el correo ya no es obligatorio. Si se escribe, tiene que ser válido.
  if mail <> '' and mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Revisa el correo: no parece válido (o déjalo vacío)'; end if;
  if lleg is null or sal is null then raise exception 'Elige la fecha de llegada y la de salida'; end if;
  if sal <= lleg then raise exception 'La salida tiene que ser después de la llegada'; end if;
  if lleg < current_date then raise exception 'La llegada no puede ser en el pasado'; end if;
  if per < 1 or per > 12 then raise exception 'Las personas van de 1 a 12'; end if;
  if exists (select 1 from reservas where id = p_id) then raise exception 'Esta reserva ya se guardó'; end if;
  if exists (select 1 from bloqueos b where b.desde < sal and lleg < b.hasta) then raise exception 'La casa está bloqueada en esas fechas'; end if;
  if exists (select 1 from reservas r where r.estado in ('pre','confirmada','casa') and r.llegada < sal and lleg < r.salida) then
    raise exception 'Esas fechas ya están ocupadas por otra reserva. Revisa el calendario';
  end if;

  -- El mismo cliente no se duplica: se busca por teléfono y luego por correo.
  select id into h from huespedes where tel_norm = n order by creado limit 1;
  if h is null and mail <> '' then select id into h from huespedes where lower(email) = mail order by creado limit 1; end if;
  if h is null then
    insert into huespedes (nombre, telefono, email) values (nom, tel, mail) returning id into h;
  else
    update huespedes set email = case when coalesce(email, '') = '' then mail else email end,
                         telefono = case when coalesce(telefono, '') = '' then tel else telefono end
    where id = h;
  end if;

  insert into reservas (id, huesped_id, plan, personas, mascota, llegada, salida, estado, canal, idioma, notas)
  values (p_id, h, (p->>'plan')::plan_estadia, per, coalesce((p->>'mascota')::boolean, false), lleg, sal, 'conversacion',
          left(coalesce(nullif(p->>'canal',''), 'WhatsApp'), 40), case when p->>'idioma' = 'en' then 'en' else 'es' end,
          left(coalesce(p->>'notas',''), 1000));

  -- 0035: uno o varios pagos (p->'pagos'), cada uno con su método, monto, referencia y comprobante.
  -- Si no viene la lista, el pago va en p mismo, como antes. Con el primer abono la reserva se confirma.
  if jsonb_typeof(p->'pagos') = 'array' and jsonb_array_length(p->'pagos') > 0 then
    if jsonb_array_length(p->'pagos') > 20 then raise exception 'Máximo 20 pagos a la vez'; end if;
    for pg in select value from jsonb_array_elements(p->'pagos') loop
      -- Cada pago lleva los datos comunes (cotización, total, motivo) y los suyos propios.
      res := registrar_pago(p_id, (p - 'pagos') || pg);
      n_ok := n_ok + 1;
      if coalesce((res->>'pendiente')::boolean, false) then pend := pend + 1; end if;
    end loop;
  else
    res := registrar_pago(p_id, p);
    if coalesce((res->>'pendiente')::boolean, false) then pend := 1; end if;
  end if;
  select * into rr from reservas where id = p_id;
  return coalesce(res, '{}') || jsonb_build_object('id', p_id, 'pendientes', pend, 'confirmada', rr.estado = 'confirmada',
    'localizador', rr.localizador, 'pagado', rr.pagado, 'total', rr.total, 'falta', greatest(rr.total - rr.pagado, 0),
    'saldo_vence', case when rr.total > rr.pagado then rr.llegada - 7 end);
end $$;
revoke execute on function crear_reserva_pagada(uuid, jsonb) from public, anon;
grant execute on function crear_reserva_pagada(uuid, jsonb) to authenticated;

-- Las reservas ya confirmadas que deben saldo reciben su tarea.
do $$ declare x uuid; begin
  for x in select id from reservas where estado in ('confirmada','casa') and total > pagado loop perform tarea_saldo(x); end loop;
end $$;
