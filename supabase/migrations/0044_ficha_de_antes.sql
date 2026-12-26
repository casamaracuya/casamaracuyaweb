-- =====================================================================
--  Casa Maracuyá · Ficha de clientes que vuelven (migración 0044)
--
--  Cuando un cliente que ya vino entra a «Mi reserva» de una estadía nueva, su ficha llega
--  llena con lo de su última estadía firmada: quiénes se quedan, contacto de emergencia,
--  vehículos, bebidas, requerimientos y mascota. Solo revisa, actualiza y firma.
--  Sus datos personales (nombre, C.I., teléfono, correo, alergias) ya eran del huésped y
--  siempre se conservaron. Nada se firma solo.
--  Se puede correr más de una vez sin problema.
-- =====================================================================

alter table reservas add column if not exists ficha_de uuid references reservas(id) on delete set null;
-- reservas se lee por columnas (0015): el equipo ve de qué estadía se copió la ficha.
grant select (ficha_de) on reservas to authenticated;

-- Copia una sola vez, y solo si la ficha de esta estadía está sin empezar.
create or replace function ficha_de_antes(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare r reservas; a reservas;
begin
  select * into r from reservas where id = p_id for update;
  if not found or r.ficha_de is not null or r.ficha_firmada is not null or coalesce(array_length(r.ficha_partes, 1), 0) > 0
     or jsonb_array_length(r.ocupantes) > 0 then return false; end if;
  select * into a from reservas
  where huesped_id = r.huesped_id and id <> r.id and ficha_firmada is not null and llegada < r.llegada
  order by llegada desc limit 1;
  if not found then return false; end if;
  update reservas set
    ocupantes = a.ocupantes,
    emergencia_nombre = a.emergencia_nombre, emergencia_parentesco = a.emergencia_parentesco, emergencia_telefono = a.emergencia_telefono,
    vehiculos = a.vehiculos, bebidas = a.bebidas, requerimientos = a.requerimientos,
    mascota_nombre = case when r.mascota then a.mascota_nombre else mascota_nombre end,
    mascota_raza = case when r.mascota then a.mascota_raza else mascota_raza end,
    ficha_de = a.id
  where id = r.id;
  return true;
end $$;
revoke all on function ficha_de_antes(uuid) from public, anon, authenticated;

create or replace function portal_datos(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r reservas; h huespedes;
begin
  select * into r from reservas where id = p_id;
  select * into h from huespedes where id = r.huesped_id;
  return jsonb_build_object(
    'ok', true,
    'reserva', jsonb_build_object(
      'codigo', r.localizador,
      'llegada', r.llegada, 'salida', r.salida, 'noches', r.salida - r.llegada,
      'plan', r.plan, 'personas', r.personas, 'bebes', r.bebes, 'mascota', r.mascota,
      'estado', r.estado, 'idioma', r.idioma,
      'comprobante', r.comprobante_token),
    'ficha', jsonb_build_object(
      'nombre', h.nombre, 'documento', portal_mascara(h.documento),
      'telefono', h.telefono, 'email', h.email, 'ciudad', h.ciudad,
      'emergencia_nombre', r.emergencia_nombre, 'emergencia_parentesco', r.emergencia_parentesco,
      'emergencia_telefono', r.emergencia_telefono,
      'hora_llegada', r.hora_llegada, 'adultos', r.adultos, 'ninos', r.ninos,
      'vehiculos', to_jsonb(r.vehiculos),
      'ocupantes', coalesce((select jsonb_agg(o || jsonb_build_object('documento', portal_mascara(o->>'documento')) order by n)
                             from jsonb_array_elements(r.ocupantes) with ordinality x(o, n)), '[]'),
      'alergias', to_jsonb(h.alergias), 'bebidas', r.bebidas, 'requerimientos', r.requerimientos,
      'motivo', r.motivo, 'mascota_nombre', r.mascota_nombre, 'mascota_raza', r.mascota_raza,
      'partes', to_jsonb(r.ficha_partes),
      'firmada', r.ficha_firmada, 'origen', r.ficha_origen,
      'de_antes', r.ficha_de is not null and r.ficha_firmada is null),
    'menu', portal_menu(p_id));
end $$;
revoke all on function portal_datos(uuid) from public, anon, authenticated;

create or replace function portal_entrar(p_codigo text, p_apellido text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  select * into x from portal_reserva(p_codigo, p_apellido);
  if (x.r).id is null then return jsonb_build_object('ok', false, 'error', x.p_error); end if;
  perform ficha_de_antes((x.r).id);
  return portal_datos((x.r).id);
end $$;
revoke all on function portal_entrar(text, text) from public;
grant execute on function portal_entrar(text, text) to anon, authenticated;
