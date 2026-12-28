-- 0052 · Avisos al teléfono del equipo (spec docs/specs/avisos-telefono.md)
--
--  · El panel se instala como app; cada teléfono que acepta avisos queda en avisos_suscripciones.
--  · avisos_dispositivos: qué teléfonos tienen el panel instalado y con avisos (no se vuelve a invitar).
--  · avisos_cola: la llenan triggers (solicitudes, pagos, fichas, menús, tareas…) y el resumen de las 7 am.
--  · Cada minuto pg_cron llama a la función enviar-avisos (pg_net), que envía y marca lo enviado.
--  · Las llaves de los avisos (VAPID) las crea la propia función la primera vez y quedan en avisos_config,
--    que nadie del equipo puede leer. La dirección de la función la guarda el panel al abrirlo Dirección o Administración.
--  · Los avisos nunca llevan teléfonos, montos ni datos privados: el nombre del huésped y el motivo.

-- ---------- Configuración (solo la leen la base y la función con la llave de servicio) ----------
create table if not exists avisos_config (
  id            int primary key default 1 check (id = 1),
  url           text,
  clave         text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_publica text,
  vapid_privada text
);
insert into avisos_config (id) values (1) on conflict do nothing;
alter table avisos_config enable row level security;
revoke all on avisos_config from anon, authenticated;

-- ---------- Teléfonos con avisos activados ----------
create table if not exists avisos_suscripciones (
  id        uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references perfiles(id) on delete cascade,
  endpoint  text not null unique,
  p256dh    text not null,
  auth      text not null,
  equipo    text not null default '',
  creado    timestamptz not null default now(),
  ultimo_ok timestamptz
);
alter table avisos_suscripciones enable row level security;
drop policy if exists "suscripciones propias" on avisos_suscripciones;
create policy "suscripciones propias" on avisos_suscripciones for select to authenticated using (perfil_id = auth.uid());
revoke insert, update, delete on avisos_suscripciones from anon, authenticated;

-- ---------- Dónde está instalado el panel ----------
create table if not exists avisos_dispositivos (
  id         uuid primary key default gen_random_uuid(),
  perfil_id  uuid not null references perfiles(id) on delete cascade,
  equipo     text not null,
  plataforma text not null default 'otro' check (plataforma in ('ios', 'android', 'otro')),
  movil      boolean not null default false,
  instalada  boolean not null default false,
  avisos     boolean not null default false,
  visto      timestamptz not null default now(),
  unique (perfil_id, equipo)
);
alter table avisos_dispositivos enable row level security;
drop policy if exists "dispositivos propios o jefes" on avisos_dispositivos;
create policy "dispositivos propios o jefes" on avisos_dispositivos for select to authenticated
  using (perfil_id = auth.uid() or tiene_algun_rol('{direccion,admin}'));
revoke insert, update, delete on avisos_dispositivos from anon, authenticated;

-- ---------- Avisos que cada persona apagó ----------
create table if not exists avisos_preferencias (
  perfil_id uuid not null references perfiles(id) on delete cascade,
  tipo      text not null,
  activo    boolean not null default true,
  primary key (perfil_id, tipo)
);
alter table avisos_preferencias enable row level security;
drop policy if exists "preferencias propias" on avisos_preferencias;
create policy "preferencias propias" on avisos_preferencias for select to authenticated using (perfil_id = auth.uid());
revoke insert, update, delete on avisos_preferencias from anon, authenticated;

-- ---------- La cola ----------
create table if not exists avisos_cola (
  id             uuid primary key default gen_random_uuid(),
  tipo           text not null,
  para_roles     rol_equipo[] not null default '{}',
  para_perfil    uuid references perfiles(id) on delete cascade,
  excluir_perfil uuid,
  titulo         text not null,
  cuerpo         text not null default '',
  url            text not null default '/admin',
  creado         timestamptz not null default now(),
  enviado        timestamptz,
  intentos       int not null default 0
);
create index if not exists avisos_cola_pend on avisos_cola (creado) where enviado is null;
alter table avisos_cola enable row level security;
revoke all on avisos_cola from anon, authenticated;

-- Tipos que existen (para las preferencias del perfil).
create or replace function avisos_tipos() returns text[] language sql immutable as $$
  select array['solicitud','confirmada','pago','aprobacion','ficha','menu_elegido','menu_por_aprobar',
               'menu_resuelto','tarea','dano','resumen','extras','factura'];
$$;

-- ---------- Ayudas ----------
create or replace function aviso_fechas(a date, b date) returns text language sql immutable as $$
  select extract(day from a)::int || case when extract(month from a) = extract(month from b) then '' else ' ' ||
    (array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'])[extract(month from a)::int] end
    || '–' || extract(day from b)::int || ' ' ||
    (array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'])[extract(month from b)::int];
$$;

create or replace function encolar_aviso(p_tipo text, p_roles rol_equipo[], p_perfil uuid, p_titulo text, p_cuerpo text, p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into avisos_cola (tipo, para_roles, para_perfil, excluir_perfil, titulo, cuerpo, url)
  values (p_tipo, coalesce(p_roles, '{}'), p_perfil, case when p_tipo = 'prueba' then null else auth.uid() end,
          left(p_titulo, 120), left(coalesce(p_cuerpo, ''), 240), coalesce(p_url, '/admin'));
end $$;
revoke execute on function encolar_aviso(text, rol_equipo[], uuid, text, text, text) from public, anon, authenticated;

create or replace function aviso_huesped(p_reserva uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(split_part(trim(h.nombre), ' ', 1), ''), 'el huésped') from reservas r join huespedes h on h.id = r.huesped_id where r.id = p_reserva;
$$;
revoke execute on function aviso_huesped(uuid) from public, anon, authenticated;

-- ---------- Triggers ----------
create or replace function avisos_reservas() returns trigger language plpgsql security definer set search_path = public as $$
declare n text := aviso_huesped(new.id); f text := aviso_fechas(new.llegada, new.salida);
begin
  if tg_op = 'INSERT' and new.estado = 'nueva' then
    perform encolar_aviso('solicitud', '{recepcion,direccion}', null, 'Nueva solicitud: ' || n,
      f || ' · ' || new.personas || ' personas', '/admin/reservas?res=' || new.id);
  elsif tg_op = 'UPDATE' and new.estado = 'confirmada' and old.estado is distinct from 'confirmada'
        and old.estado not in ('casa', 'finalizada') then
    perform encolar_aviso('confirmada', '{direccion,recepcion}', null, 'Reserva confirmada: ' || n, f, '/admin/reservas?res=' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists avisos_reservas on reservas;
create trigger avisos_reservas after insert or update of estado on reservas for each row execute function avisos_reservas();

create or replace function avisos_pagos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform encolar_aviso('pago', '{direccion,recepcion}', null,
    case when new.tipo = 'Extras' then 'Extras cobrados: ' else 'Pago registrado: ' end || aviso_huesped(new.reserva_id),
    new.metodo, '/admin/reservas?res=' || new.reserva_id);
  return new;
end $$;
drop trigger if exists avisos_pagos on pagos;
create trigger avisos_pagos after insert on pagos for each row execute function avisos_pagos();

create or replace function avisos_aprobaciones() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform encolar_aviso('aprobacion', '{direccion,admin}', null, 'Cobro por aprobar: ' || aviso_huesped(new.reserva_id),
    'No coincide con la cotización. Revisa y aprueba o rechaza', '/admin/reservas?res=' || new.reserva_id);
  return new;
end $$;
drop trigger if exists avisos_aprobaciones on aprobaciones;
create trigger avisos_aprobaciones after insert on aprobaciones for each row execute function avisos_aprobaciones();

create or replace function avisos_fichas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform encolar_aviso('ficha', '{recepcion,cocina}', null, aviso_huesped(new.reserva_id) || ' firmó la ficha',
    'Ya puedes ver sus datos, alergias y gustos', '/admin/reservas?res=' || new.reserva_id);
  return new;
end $$;
drop trigger if exists avisos_fichas on fichas_firmas;
create trigger avisos_fichas after insert on fichas_firmas for each row execute function avisos_fichas();

create or replace function avisos_menu_elegido() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.elegido is not null and new.elegido is distinct from old.elegido then
    perform encolar_aviso('menu_elegido', '{cocina}', null, aviso_huesped(new.reserva_id) || ' eligió su menú',
      initcap(new.comida::text) || ' del ' || extract(day from new.fecha)::int || ' · las compras ya se recalcularon', '/admin/cocina');
  end if;
  return new;
end $$;
drop trigger if exists avisos_menu_elegido on menu_plan;
create trigger avisos_menu_elegido after update of elegido on menu_plan for each row execute function avisos_menu_elegido();

create or replace function avisos_menus() returns trigger language plpgsql security definer set search_path = public as $$
declare n text := aviso_huesped(new.reserva_id);
begin
  if new.estado is not distinct from old.estado then return new; end if;
  if new.estado = 'por_aprobar' then
    perform encolar_aviso('menu_por_aprobar', '{direccion}', null, 'Menú por aprobar: ' || n, 'Cocina lo envió para tu revisión', '/admin/reservas?res=' || new.reserva_id);
  elsif new.estado in ('aprobado', 'devuelto') then
    perform encolar_aviso('menu_resuelto', '{cocina}', null,
      case when new.estado = 'aprobado' then 'Dirección aprobó el menú de ' else 'Dirección devolvió el menú de ' end || n,
      case when new.estado = 'devuelto' then left(coalesce(nullif(new.nota_direccion, ''), 'Revisa la nota'), 160) else 'Ya puedes preparar las compras' end, '/admin/cocina');
  end if;
  return new;
end $$;
drop trigger if exists avisos_menus on menus;
create trigger avisos_menus after update of estado on menus for each row execute function avisos_menus();

create or replace function avisos_tareas() returns trigger language plpgsql security definer set search_path = public as $$
declare cuando text := case when new.para = current_date then 'Para hoy' when new.para = current_date + 1 then 'Para mañana'
                            else 'Para el ' || extract(day from new.para)::int end || case when new.hora <> '' then ', ' || new.hora else '' end;
begin
  if new.hecha then return new; end if;
  if tg_op = 'INSERT' and new.dano then
    perform encolar_aviso('dano', '{mantenimiento,operaciones,direccion}', null, 'Daño reportado: ' || new.titulo, cuando, '/admin/tareas');
  elsif tg_op = 'INSERT' or new.asignada_a is distinct from old.asignada_a then
    if new.asignada_a is not null then
      perform encolar_aviso('tarea', '{}', new.asignada_a, 'Tarea para ti: ' || new.titulo, cuando, '/admin/tareas');
    elsif tg_op = 'INSERT' then
      perform encolar_aviso('tarea', array[new.area::text]::rol_equipo[], null, 'Nueva tarea: ' || new.titulo, cuando, '/admin/tareas');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists avisos_tareas on tareas;
create trigger avisos_tareas after insert or update of asignada_a on tareas for each row execute function avisos_tareas();

-- ---------- Resumen de las 7 am (Caracas) ----------
create or replace function avisos_resumen_dia(p_dia date default (now() at time zone 'America/Caracas')::date)
returns int language plpgsql security definer set search_path = public as $$
declare p record; llegan text; salen text; nt int; partes text[]; k int := 0; r record; f numeric;
begin
  select string_agg(aviso_huesped(id), ', ') into llegan from reservas where llegada = p_dia and estado in ('confirmada', 'casa');
  select string_agg(aviso_huesped(id), ', ') into salen from reservas where salida = p_dia and estado in ('casa', 'confirmada');
  for p in select id, roles from perfiles where cardinality(roles) > 0 loop
    partes := '{}';
    if p.roles && '{direccion,recepcion,operaciones,limpieza,cocina,servicio,calidad}'::rol_equipo[] then
      if llegan is not null then partes := partes || ('Llega ' || llegan); end if;
      if salen is not null then partes := partes || ('Sale ' || salen); end if;
    end if;
    select count(*) into nt from tareas t where not t.hecha and t.para <= p_dia
      and (t.asignada_a = p.id or (t.asignada_a is null and t.area::text = any (p.roles::text[])));
    if nt > 0 then partes := partes || (nt || case when nt = 1 then ' tarea' else ' tareas' end || ' para hoy'); end if;
    if cardinality(partes) > 0 then
      insert into avisos_cola (tipo, para_perfil, titulo, cuerpo, url) values ('resumen', p.id, 'Hoy en Casa Maracuyá', array_to_string(partes, ' · '), '/admin');
      k := k + 1;
    end if;
  end loop;
  -- Extras por cobrar de quien sale hoy (si existe la cuenta de extras, 0051).
  if to_regprocedure('extras_debe(uuid)') is not null then
    for r in select id from reservas where salida = p_dia and estado in ('casa', 'confirmada') loop
      execute 'select extras_debe($1) - extras_pagado($1)' into f using r.id;
      if f > 0 then
        insert into avisos_cola (tipo, para_roles, titulo, cuerpo, url)
        values ('extras', '{recepcion}', 'Cobrar extras de ' || aviso_huesped(r.id), 'Sale hoy: cóbralos antes de cerrar la cuenta', '/admin/reservas?res=' || r.id);
        k := k + 1;
      end if;
    end loop;
  end if;
  -- Facturas por pagar que vencen hoy o mañana.
  select count(*) into nt from cuentas_pagar where estado in ('pendiente', 'abonada') and vence between p_dia and p_dia + 1;
  if nt > 0 then
    insert into avisos_cola (tipo, para_roles, titulo, cuerpo, url)
    values ('factura', '{direccion,admin}', nt || case when nt = 1 then ' factura vence' else ' facturas vencen' end || ' hoy o mañana', 'Revísalas en Gastos › Por pagar', '/admin/gastos');
    k := k + 1;
  end if;
  return k;
end $$;
revoke execute on function avisos_resumen_dia(date) from public, anon, authenticated;

-- ---------- Lo que usa el panel ----------
create or replace function avisos_llave_publica() returns text language sql stable security definer set search_path = public as $$
  select vapid_publica from avisos_config where id = 1 and es_equipo();
$$;
revoke execute on function avisos_llave_publica() from public, anon;
grant execute on function avisos_llave_publica() to authenticated;

create or replace function guardar_suscripcion(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare e text := trim(coalesce(p->>'endpoint', ''));
begin
  if not es_equipo() then raise exception 'Solo el equipo puede activar avisos'; end if;
  if e !~ '^https://' or length(e) > 1000 then raise exception 'Suscripción no válida'; end if;
  if coalesce(p->>'p256dh', '') = '' or coalesce(p->>'auth', '') = '' then raise exception 'Suscripción no válida'; end if;
  insert into avisos_suscripciones (perfil_id, endpoint, p256dh, auth, equipo)
  values (auth.uid(), e, left(p->>'p256dh', 200), left(p->>'auth', 100), left(coalesce(p->>'equipo', ''), 80))
  on conflict (endpoint) do update set perfil_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, equipo = excluded.equipo;
end $$;
revoke execute on function guardar_suscripcion(jsonb) from public, anon;
grant execute on function guardar_suscripcion(jsonb) to authenticated;

create or replace function borrar_suscripcion(p_endpoint text) returns void language sql security definer set search_path = public as $$
  delete from avisos_suscripciones where endpoint = p_endpoint and perfil_id = auth.uid();
$$;
revoke execute on function borrar_suscripcion(text) from public, anon;
grant execute on function borrar_suscripcion(text) to authenticated;

-- El panel lo llama al abrir: instalada = abierto desde el ícono; una vez instalada, queda instalada.
create or replace function marcar_dispositivo(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare eq text := left(trim(coalesce(p->>'equipo', '')), 80);
        pl text := case when p->>'plataforma' in ('ios', 'android') then p->>'plataforma' else 'otro' end;
begin
  if not es_equipo() then return; end if;
  if eq = '' then raise exception 'Falta el equipo'; end if;
  insert into avisos_dispositivos (perfil_id, equipo, plataforma, movil, instalada, avisos)
  values (auth.uid(), eq, pl, coalesce((p->>'movil')::boolean, false), coalesce((p->>'instalada')::boolean, false), coalesce((p->>'avisos')::boolean, false))
  on conflict (perfil_id, equipo) do update set plataforma = excluded.plataforma, movil = excluded.movil,
    instalada = avisos_dispositivos.instalada or excluded.instalada,
    avisos = case when p ? 'avisos' then excluded.avisos else avisos_dispositivos.avisos end, visto = now();
end $$;
revoke execute on function marcar_dispositivo(jsonb) from public, anon;
grant execute on function marcar_dispositivo(jsonb) to authenticated;

create or replace function guardar_preferencia_aviso(p_tipo text, p_activo boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_equipo() then raise exception 'Solo el equipo'; end if;
  if not (p_tipo = any (avisos_tipos())) then raise exception 'Ese aviso no existe'; end if;
  insert into avisos_preferencias (perfil_id, tipo, activo) values (auth.uid(), p_tipo, p_activo)
  on conflict (perfil_id, tipo) do update set activo = excluded.activo;
end $$;
revoke execute on function guardar_preferencia_aviso(text, boolean) from public, anon;
grant execute on function guardar_preferencia_aviso(text, boolean) to authenticated;

create or replace function aviso_prueba() returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_equipo() then raise exception 'Solo el equipo'; end if;
  if (select count(*) from avisos_cola where tipo = 'prueba' and para_perfil = auth.uid() and creado > now() - interval '1 minute') >= 3 then
    raise exception 'Espera un minuto antes de pedir otro aviso de prueba';
  end if;
  perform encolar_aviso('prueba', '{}', auth.uid(), 'Aviso de prueba', 'Si ves esto, los avisos de Casa Maracuyá ya llegan a este teléfono', '/admin');
end $$;
revoke execute on function aviso_prueba() from public, anon;
grant execute on function aviso_prueba() to authenticated;

-- ---------- Lo que usa la función enviar-avisos (llave de servicio) ----------
-- A quién va cada aviso pendiente: por persona o por rol, sin quien hizo la acción y sin los apagados.
create or replace function avisos_a_enviar(p_limite int default 300)
returns table (aviso_id uuid, endpoint text, p256dh text, auth text, titulo text, cuerpo text, url text, tipo text)
language sql stable security definer set search_path = public as $$
  select c.id, s.endpoint, s.p256dh, s.auth, c.titulo, c.cuerpo, c.url, c.tipo
  from avisos_cola c
  join perfiles p on (c.para_perfil = p.id or (c.para_perfil is null and p.roles && c.para_roles)) and cardinality(p.roles) > 0
  join avisos_suscripciones s on s.perfil_id = p.id
  where c.enviado is null and c.intentos < 3 and c.creado > now() - interval '1 day'
    and p.id is distinct from c.excluir_perfil
    and (c.tipo = 'prueba' or not exists (select 1 from avisos_preferencias x where x.perfil_id = p.id and x.tipo = c.tipo and not x.activo))
  order by c.creado
  limit p_limite;
$$;

-- Marca lo procesado hasta p_corte: lo fallido suma un intento; los teléfonos que ya no existen se borran.
create or replace function avisos_marcar(p_corte timestamptz, p_fallidos uuid[], p_ok text[], p_vencidas text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from avisos_suscripciones where endpoint = any (coalesce(p_vencidas, '{}'));
  update avisos_suscripciones set ultimo_ok = now() where endpoint = any (coalesce(p_ok, '{}'));
  update avisos_cola set intentos = intentos + 1 where enviado is null and id = any (coalesce(p_fallidos, '{}'));
  update avisos_cola set enviado = now() where enviado is null and creado <= p_corte and not (id = any (coalesce(p_fallidos, '{}')));
  update avisos_cola set enviado = now() where enviado is null and (intentos >= 3 or creado < now() - interval '1 day');
  delete from avisos_cola where enviado < now() - interval '30 days';
end $$;

create or replace function avisos_guardar_llaves(p_publica text, p_privada text) returns void language sql security definer set search_path = public as $$
  update avisos_config set vapid_publica = p_publica, vapid_privada = p_privada where id = 1 and vapid_publica is null;
$$;

revoke execute on function avisos_a_enviar(int) from public, anon, authenticated;
revoke execute on function avisos_marcar(timestamptz, uuid[], text[], text[]) from public, anon, authenticated;
revoke execute on function avisos_guardar_llaves(text, text) from public, anon, authenticated;
do $$ begin
  grant select on avisos_config to service_role;
  grant execute on function avisos_a_enviar(int) to service_role;
  grant execute on function avisos_marcar(timestamptz, uuid[], text[], text[]) to service_role;
  grant execute on function avisos_guardar_llaves(text, text) to service_role;
exception when undefined_object then null; end $$;

-- Para configurarla a mano desde el editor SQL, si hiciera falta.
create or replace function avisos_configurar(p_url text) returns void language sql security definer set search_path = public as $$
  update avisos_config set url = p_url where id = 1;
$$;
revoke execute on function avisos_configurar(text) from public, anon, authenticated;

-- El panel de Dirección o Administración la guarda al abrir (la dirección de Supabase que ya usa el panel).
create or replace function avisos_configurar_desde_panel(p_url text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tiene_algun_rol('{direccion,admin}') then return; end if;
  if p_url !~ '^https://[a-z0-9.-]+/functions/v1/enviar-avisos$' then raise exception 'Dirección no válida'; end if;
  update avisos_config set url = p_url where id = 1 and url is distinct from p_url;
end $$;
revoke execute on function avisos_configurar_desde_panel(text) from public, anon;
grant execute on function avisos_configurar_desde_panel(text) to authenticated;

-- ---------- Despachar: pg_cron cada minuto llama a la función (si hay algo que enviar o faltan las llaves) ----------
create or replace function avisos_despachar() returns void language plpgsql security definer set search_path = public as $$
declare c avisos_config;
begin
  select * into c from avisos_config where id = 1;
  if c.url is null then return; end if;
  if c.vapid_publica is not null and not exists (select 1 from avisos_cola where enviado is null) then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 20000)'
    using c.url, jsonb_build_object('Content-Type', 'application/json', 'x-avisos-clave', c.clave);
end $$;
revoke execute on function avisos_despachar() from public, anon, authenticated;

do $$ begin
  begin create extension if not exists pg_net; exception when others then raise notice 'pg_net no disponible: actívalo en Database › Extensions'; end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('avisos-enviar', '* * * * *', 'select public.avisos_despachar()');
    perform cron.schedule('avisos-resumen', '0 11 * * *', 'select public.avisos_resumen_dia()');  -- 7:00 am Caracas
  end if;
end $$;
