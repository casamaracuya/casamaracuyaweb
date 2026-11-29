-- =====================================================================
--  Casa Maracuyá · 0026: la cotización guarda todo para volver a abrirla
--
--  Para abrir una cotización por su código en el Presupuesto y que salga igual,
--  ahora también se guardan:
--    · bebes: los bebés menores de 3 años que no pagan (0 a 2)
--    · notas: las notas tal como salieron en el PDF (vacío = las automáticas)
--    · basada_en: de cuál cotización viene cuando se modificó una
--  Una cotización nunca se cambia: al modificarla sale otra con código nuevo,
--  porque el cliente ya tiene el PDF de la anterior.
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

alter table cotizaciones add column if not exists bebes int not null default 0;
alter table cotizaciones add column if not exists notas text;
alter table cotizaciones add column if not exists basada_en uuid references cotizaciones(id) on delete set null;
do $$ begin
  alter table cotizaciones add constraint cotizaciones_bebes check (bebes between 0 and 2);
exception when duplicate_object then null; end $$;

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
  return jsonb_build_object('codigo', c.codigo, 'vence', c.vence);
end $$;
revoke execute on function guardar_cotizacion(jsonb) from public, anon;
grant execute on function guardar_cotizacion(jsonb) to authenticated;
