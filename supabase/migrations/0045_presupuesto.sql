-- =====================================================================
--  Casa Maracuyá · Presupuesto mensual por categoría (migración 0045)
--  Spec: docs/specs/presupuesto.md
--
--  presupuestos   cuánto quiere gastar Dirección al mes en cada categoría madre, en dólares.
--                 mes = null vale para todos los meses; con mes, manda solo ese mes.
--  Lo ven y lo cambian solo Dirección y Administración. Quien anota un gasto recibe solo
--  si con ese gasto la categoría va bien, cerca del límite o se pasa (sin cifras).
--  Se puede correr más de una vez sin problema.
-- =====================================================================

create table if not exists presupuestos (
  id          uuid primary key default gen_random_uuid(),
  categoria   text not null references categorias_gasto(clave) on delete cascade,
  mes         date check (mes is null or extract(day from mes) = 1),
  monto_usd   numeric(12,2) not null check (monto_usd > 0),
  actualizado timestamptz not null default now()
);
create unique index if not exists presupuestos_unico on presupuestos (categoria, coalesce(mes, date '1900-01-01'));
alter table presupuestos enable row level security;

drop policy if exists "direccion ve presupuestos" on presupuestos;
create policy "direccion ve presupuestos" on presupuestos for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
revoke insert, update, delete, truncate on presupuestos from anon, authenticated;
grant select on presupuestos to authenticated;

-- El presupuesto que vale para una categoría en un mes: el del mes, o el general.
create or replace function presupuesto_de(p_cat text, p_mes date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select monto_usd from presupuestos where categoria = p_cat and mes = date_trunc('month', p_mes)::date),
    (select monto_usd from presupuestos where categoria = p_cat and mes is null))
$$;
revoke all on function presupuesto_de(text, date) from public, anon, authenticated;

-- Lo gastado en el mes en una categoría madre (sus subcategorías incluidas), en dólares.
create or replace function gastado_mes(p_cat text, p_mes date) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(m.monto_usd), 0) from movimientos m join categorias_gasto c on c.clave = m.categoria
  where m.tipo = 'gasto' and coalesce(c.padre, c.clave) = p_cat
    and m.fecha >= date_trunc('month', p_mes)::date and m.fecha < (date_trunc('month', p_mes) + interval '1 month')::date
$$;
revoke all on function gastado_mes(text, date) from public, anon, authenticated;

-- p_mes null = todos los meses.
create or replace function guardar_presupuesto(p_categoria text, p_monto numeric, p_mes date) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_mes)::date;
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'El presupuesto lo manejan Dirección y Administración'; end if;
  if not exists (select 1 from categorias_gasto where clave = p_categoria and padre is null and activa) then raise exception 'Categoría no encontrada'; end if;
  if p_monto is null or p_monto <= 0 then raise exception 'Escribe un monto mayor que cero'; end if;
  update presupuestos set monto_usd = round(p_monto, 2), actualizado = now()
  where categoria = p_categoria and mes is not distinct from m;
  if not found then insert into presupuestos (categoria, mes, monto_usd) values (p_categoria, m, round(p_monto, 2)); end if;
end $$;
revoke execute on function guardar_presupuesto(text, numeric, date) from public, anon;
grant execute on function guardar_presupuesto(text, numeric, date) to authenticated;

create or replace function quitar_presupuesto(p_categoria text, p_mes date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'El presupuesto lo manejan Dirección y Administración'; end if;
  delete from presupuestos where categoria = p_categoria and mes is not distinct from date_trunc('month', p_mes)::date;
end $$;
revoke execute on function quitar_presupuesto(text, date) from public, anon;
grant execute on function quitar_presupuesto(text, date) to authenticated;

-- Antes de guardar un gasto: ¿con este monto la categoría va bien, cerca del límite o se pasa?
-- A todo el equipo le dice el estado; las cifras, solo a Dirección y Administración.
create or replace function presupuesto_aviso(p_categoria text, p_monto_usd numeric, p_fecha date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare madre text; b numeric; g numeric; tot numeric; est text;
begin
  if not es_equipo() then raise exception 'Sin acceso'; end if;
  select coalesce(padre, clave) into madre from categorias_gasto where clave = p_categoria;
  if madre is null then return jsonb_build_object('estado', 'sin'); end if;
  b := presupuesto_de(madre, coalesce(p_fecha, current_date));
  if b is null then return jsonb_build_object('estado', 'sin'); end if;
  g := gastado_mes(madre, coalesce(p_fecha, current_date));
  tot := g + greatest(coalesce(p_monto_usd, 0), 0);
  est := case when tot > b then 'pasa' when tot >= b * 0.8 then 'cerca' else 'ok' end;
  if tiene_algun_rol('{direccion,admin}') then
    return jsonb_build_object('estado', est, 'presupuesto', b, 'gastado', g, 'con_este', tot, 'exceso', greatest(tot - b, 0));
  end if;
  return jsonb_build_object('estado', est);
end $$;
revoke execute on function presupuesto_aviso(text, numeric, date) from public, anon;
grant execute on function presupuesto_aviso(text, numeric, date) to authenticated;

drop trigger if exists bitacora_presupuestos on presupuestos;
create trigger bitacora_presupuestos after insert or update or delete on presupuestos for each row
  execute function anotar_bitacora('categoria','mes','monto_usd');

do $$ begin
  begin alter publication supabase_realtime add table presupuestos; exception when others then null; end;
end $$;
