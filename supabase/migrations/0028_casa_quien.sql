-- =====================================================================
--  Casa Maracuyá · 0028: La casa, cada quien su estado y quién lo hizo
--
--  1. El estado de una habitación se elige (sucia, en limpieza, lista,
--     revisada) en vez de avanzar en círculo con cada toque: un toque de
--     más ya no la deja «revisada» sin que nadie la revisara.
--  2. «Revisada» es el control de Calidad: solo la marcan Calidad,
--     Operaciones y Dirección, y solo si la habitación ya está lista.
--  3. Queda quién y cuándo cambió cada habitación y cada cosa de afuera.
--  Las habitaciones ya no se cambian por fuera de fijar_estado_habitacion().
--
--  Se puede correr más de una vez sin problema.
-- =====================================================================

alter table habitaciones add column if not exists cambiado_por uuid references perfiles(id) on delete set null;
alter table habitaciones add column if not exists cambiado_en timestamptz;
alter table exteriores  add column if not exists cambiado_por uuid references perfiles(id) on delete set null;
alter table exteriores  add column if not exists cambiado_en timestamptz;

-- ---------- Quién y cuándo (también cuando se cambia desde otra función) ----------
create or replace function anotar_cambio_casa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.cambiado_por := auth.uid();
  new.cambiado_en := now();
  return new;
end $$;
revoke execute on function anotar_cambio_casa() from public, anon, authenticated;
drop trigger if exists habitaciones_quien on habitaciones;
create trigger habitaciones_quien before update of estado on habitaciones
  for each row when (old.estado is distinct from new.estado) execute function anotar_cambio_casa();
drop trigger if exists exteriores_quien on exteriores;
create trigger exteriores_quien before update of al_dia on exteriores
  for each row when (old.al_dia is distinct from new.al_dia) execute function anotar_cambio_casa();

-- ---------- Elegir el estado ----------
create or replace function fijar_estado_habitacion(p_id text, p_estado estado_hab) returns estado_hab
language plpgsql security definer set search_path = public as $$
declare actual estado_hab;
begin
  if not tiene_algun_rol('{direccion,limpieza,servicio,calidad,operaciones}') then
    raise exception 'Tu rol no cambia el estado de las habitaciones';
  end if;
  select estado into actual from habitaciones where id = p_id for update;
  if not found then raise exception 'No encuentro esa habitación'; end if;
  if p_estado = 'revisada' and actual <> 'revisada' then
    if not tiene_algun_rol('{direccion,calidad,operaciones}') then
      raise exception '«Revisada» la marca Calidad: deja la habitación en «Lista»';
    end if;
    if actual <> 'lista' then raise exception 'Primero tiene que estar lista para revisarla'; end if;
  end if;
  update habitaciones set estado = p_estado where id = p_id;
  return p_estado;
end $$;
revoke execute on function fijar_estado_habitacion(text, estado_hab) from public, anon;
grant execute on function fijar_estado_habitacion(text, estado_hab) to authenticated;

-- El toque que avanzaba en círculo sigue existiendo, pero con las mismas reglas.
create or replace function siguiente_estado_habitacion(p_id text) returns estado_hab
language plpgsql security definer set search_path = public as $$
declare e estado_hab;
begin
  select case estado when 'sucia' then 'limpiando' when 'limpiando' then 'lista' when 'lista' then 'revisada' else 'sucia' end::estado_hab
    into e from habitaciones where id = p_id;
  return fijar_estado_habitacion(p_id, e);
end $$;

-- Ya no se cambian directo: solo con la función de arriba.
drop policy if exists "limpieza mueve habitaciones" on habitaciones;
