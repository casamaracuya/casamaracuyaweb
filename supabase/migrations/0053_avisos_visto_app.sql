-- 0053 · Avisos: saber cuándo se abrió el panel desde el ícono por última vez.
-- Si alguien borra la app de su teléfono, el panel no se entera. Con esta fecha, si pasan 14 días sin
-- abrirla desde el ícono, se le vuelve a invitar a instalarla (en Android, además, el navegador avisa
-- en el momento si la app no está instalada).
alter table avisos_dispositivos add column if not exists visto_app timestamptz;
update avisos_dispositivos set visto_app = visto where instalada and visto_app is null;

create or replace function marcar_dispositivo(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare eq text := left(trim(coalesce(p->>'equipo', '')), 80);
        pl text := case when p->>'plataforma' in ('ios', 'android') then p->>'plataforma' else 'otro' end;
        app boolean := coalesce((p->>'instalada')::boolean, false);
begin
  if not es_equipo() then return; end if;
  if eq = '' then raise exception 'Falta el equipo'; end if;
  insert into avisos_dispositivos (perfil_id, equipo, plataforma, movil, instalada, avisos, visto_app)
  values (auth.uid(), eq, pl, coalesce((p->>'movil')::boolean, false), app, coalesce((p->>'avisos')::boolean, false), case when app then now() end)
  on conflict (perfil_id, equipo) do update set plataforma = excluded.plataforma, movil = excluded.movil,
    instalada = avisos_dispositivos.instalada or excluded.instalada,
    avisos = case when p ? 'avisos' then excluded.avisos else avisos_dispositivos.avisos end,
    visto_app = case when app then now() else avisos_dispositivos.visto_app end, visto = now();
end $$;
revoke execute on function marcar_dispositivo(jsonb) from public, anon;
grant execute on function marcar_dispositivo(jsonb) to authenticated;
