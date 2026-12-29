-- 0057 · No duplicar reservas al reintentar.
-- Cuando un cobro quedaba esperando aprobación, la reserva quedaba en «conversación», que no ocupaba las
-- fechas; al volver a intentarlo se creaba otra reserva igual para la misma persona (pasó con dos iguales
-- el mismo día). Ahora, si la misma persona ya tiene una reserva o solicitud viva que se cruza con esas
-- fechas, se avisa y no se crea otra.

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

  -- 0057: no duplicar. Si esta persona ya tiene una reserva o solicitud viva que se cruza con esas fechas
  -- (por ejemplo, una que quedó esperando aprobación y se volvió a intentar), no se crea otra.
  if h is not null and exists (select 1 from reservas x where x.huesped_id = h and x.id <> p_id
       and x.estado in ('nueva','conversacion','pre','confirmada','casa') and x.llegada < sal and lleg < x.salida) then
    raise exception 'Esta persona ya tiene una reserva para esas fechas (%). Ábrela y registra ahí el pago; si espera aprobación, está en Control › Cobros por aprobar',
      (select to_char(x.llegada, 'DD/MM') || ' al ' || to_char(x.salida, 'DD/MM') from reservas x where x.huesped_id = h and x.id <> p_id
         and x.estado in ('nueva','conversacion','pre','confirmada','casa') and x.llegada < sal and lleg < x.salida order by x.creado limit 1);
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
