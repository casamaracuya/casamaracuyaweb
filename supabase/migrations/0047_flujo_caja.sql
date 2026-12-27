-- =====================================================================
--  Casa Maracuyá · Flujo de caja (migración 0047)
--  Spec: docs/specs/flujo-caja.md
--
--  La proyección se calcula en el panel con lo que ya existe (saldos, reservas, nómina,
--  gastos fijos, facturas por pagar y presupuesto). Aquí solo se guarda el colchón mínimo:
--  el saldo por debajo del cual Dirección quiere un aviso. Sin colchón, el aviso es al bajar de cero.
--  Lo ven y lo cambian solo Dirección y Administración.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

create table if not exists ajustes_finanzas (
  id          uuid primary key default gen_random_uuid(),
  unico       boolean not null default true unique check (unico),
  colchon_usd numeric(12,2) check (colchon_usd is null or colchon_usd > 0),
  actualizado timestamptz not null default now()
);
alter table ajustes_finanzas enable row level security;

drop policy if exists "direccion ve ajustes de finanzas" on ajustes_finanzas;
create policy "direccion ve ajustes de finanzas" on ajustes_finanzas for select to authenticated using (tiene_algun_rol('{direccion,admin}'));
revoke insert, update, delete, truncate on ajustes_finanzas from anon, authenticated;
grant select on ajustes_finanzas to authenticated;

-- p_monto null quita el colchón.
create or replace function guardar_colchon(p_monto numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion,admin}') then raise exception 'El colchón lo manejan Dirección y Administración'; end if;
  if p_monto is not null and p_monto <= 0 then raise exception 'Escribe un monto mayor que cero, o déjalo vacío'; end if;
  update ajustes_finanzas set colchon_usd = round(p_monto, 2), actualizado = now() where unico;
  if not found then insert into ajustes_finanzas (colchon_usd) values (round(p_monto, 2)); end if;
end $$;
revoke execute on function guardar_colchon(numeric) from public, anon;
grant execute on function guardar_colchon(numeric) to authenticated;

drop trigger if exists bitacora_ajustes_finanzas on ajustes_finanzas;
create trigger bitacora_ajustes_finanzas after insert or update or delete on ajustes_finanzas for each row
  execute function anotar_bitacora('colchon_usd');

do $$ begin
  begin alter publication supabase_realtime add table ajustes_finanzas; exception when others then null; end;
end $$;
