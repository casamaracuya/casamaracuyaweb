-- =====================================================================
--  Casa Maracuyá · 0031 · La cotización completa en la web
--
--  La cotización corta (una hoja) lleva un QR a su versión completa en
--  casa-maracuya.com/cotizacion?c=<id>. El enlace usa el id interno de la
--  cotización (imposible de adivinar), no el código COT-XXXX.
--
--  1. guardar_cotizacion ahora devuelve también el id, para armar el QR.
--  2. cotizacion_publica(id): lo que ve el cliente en esa página. Solo lo de
--     la cotización (nombre, fechas, personas, precios y notas), nada más.
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

-- p: nombre, llegada?, salida?, noches, personas, bebes?, notas?, basada_en? (código), totales {esencial?, plena?}, detalle, reserva_id?
create or replace function guardar_cotizacion(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cotizaciones; k text; v numeric; base uuid;
begin
  if not tiene_algun_rol('{direccion,admin,recepcion}') then raise exception 'Tu rol no puede hacer cotizaciones'; end if;
  if length(trim(coalesce(p->>'nombre',''))) < 2 then raise exception 'Escribe para quién es la cotización'; end if;
  if coalesce(nullif(p->>'noches','')::int, 0) < 1 then raise exception 'Revisa las noches de la cotización'; end if;
  if jsonb_typeof(p->'totales') <> 'object' or (select count(*) from jsonb_object_keys(p->'totales')) = 0 then raise exception 'La cotización no tiene total'; end if;
  for k, v in select key, value::numeric from jsonb_each_text(p->'totales') loop
    if k not in ('esencial','plena') then raise exception 'Paquete desconocido: %', k; end if;
    if v is null or v <= 0 then raise exception 'Falta el precio de alguna noche'; end if;
  end loop;
  if coalesce(nullif(p->>'bebes','')::int, 0) not between 0 and 2 then
    raise exception 'Hasta 2 bebés menores de 3 años no pagan; del tercero en adelante van en personas';
  end if;
  if nullif(p->>'basada_en','') is not null then
    select id into base from cotizaciones where codigo = upper(p->>'basada_en');
  end if;
  insert into cotizaciones (codigo, nombre, llegada, salida, noches, personas, bebes, notas, basada_en, totales, detalle, reserva_id)
  values (nuevo_codigo_cotizacion(), left(trim(p->>'nombre'), 120), nullif(p->>'llegada','')::date, nullif(p->>'salida','')::date,
          (p->>'noches')::int, nullif(p->>'personas','')::int,
          coalesce(nullif(p->>'bebes','')::int, 0), nullif(left(p->>'notas', 4000), ''), base, p->'totales', coalesce(p->'detalle', '[]'),
          nullif(p->>'reserva_id','')::uuid)
  returning * into c;
  return jsonb_build_object('id', c.id, 'codigo', c.codigo, 'vence', c.vence);
end $$;
revoke execute on function guardar_cotizacion(jsonb) from public, anon;
grant execute on function guardar_cotizacion(jsonb) to authenticated;

create or replace function cotizacion_publica(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('codigo', codigo, 'nombre', nombre, 'llegada', llegada, 'salida', salida,
    'noches', noches, 'personas', personas, 'bebes', bebes, 'totales', totales, 'detalle', detalle,
    'notas', notas, 'emitida', creada::date, 'vence', vence, 'vencida', vence < current_date)
  from cotizaciones where id = p_id;
$$;
revoke execute on function cotizacion_publica(uuid) from public;
grant execute on function cotizacion_publica(uuid) to anon, authenticated;
