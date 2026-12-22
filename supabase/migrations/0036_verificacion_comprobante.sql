-- =====================================================================
--  Casa Maracuyá · Nota de verificación del comprobante (migración 0036)
--
--  Quien cobra escribe el monto y la referencia; el panel lee el comprobante
--  (función leer-comprobante) y compara. Si no coincide, el pago se registra
--  igual, pero queda con su nota: «No coincide con el comprobante: …».
--  Es la misma aplicar_pago de 0035, guardando además esa nota.
--  Se puede correr más de una vez sin problema.
-- =====================================================================
alter table pagos add column if not exists verificacion text not null default '';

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
    insert into pagos (reserva_id, monto, metodo, tipo, moneda, monto_original, tasa, referencia, comprobante_path, efectivo_lo_tiene, cotizacion_id, creado_por, verificacion)
    values (p_reserva, usd, met, case when r.pagado > 0 then 'Pago final' else 'Pago' end, mon, orig, tasa, ref, comp, quien, p_cot,
            coalesce(nullif(p->>'cobrado_por','')::uuid, auth.uid()), left(trim(coalesce(p->>'verificacion','')), 400));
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
