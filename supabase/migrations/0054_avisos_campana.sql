-- 0054 · La campanita del panel: los avisos de cada persona, también dentro del panel.
--  · mis_avisos(): los avisos de los últimos 30 días que le tocan a quien pregunta (por persona o rol,
--    sin los que hizo él mismo y sin los que apagó en su perfil), con cuáles son nuevos.
--  · avisos_vistos: hasta cuándo vio la campanita cada persona (el numerito cuenta lo posterior).
--  · La cola se limpia a los 30 días (0052), así que la campanita muestra hasta un mes.

create table if not exists avisos_vistos (
  perfil_id uuid primary key references perfiles(id) on delete cascade,
  hasta     timestamptz not null default now()
);
alter table avisos_vistos enable row level security;
revoke all on avisos_vistos from anon, authenticated;

create or replace function mis_avisos(p_limite int default 40)
returns table (id uuid, tipo text, titulo text, cuerpo text, url text, creado timestamptz, nuevo boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.tipo, c.titulo, c.cuerpo, c.url, c.creado,
         c.creado > coalesce((select v.hasta from avisos_vistos v where v.perfil_id = auth.uid()), '-infinity')
  from avisos_cola c join perfiles p on p.id = auth.uid() and cardinality(p.roles) > 0
  where (c.para_perfil = p.id or (c.para_perfil is null and p.roles && c.para_roles))
    and c.excluir_perfil is distinct from p.id
    and c.creado > now() - interval '30 days'
    and (c.tipo = 'prueba' or not exists (select 1 from avisos_preferencias x where x.perfil_id = p.id and x.tipo = c.tipo and not x.activo))
  order by c.creado desc
  limit least(greatest(coalesce(p_limite, 40), 1), 100);
$$;
revoke execute on function mis_avisos(int) from public, anon;
grant execute on function mis_avisos(int) to authenticated;

create or replace function avisos_marcar_vistos() returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_equipo() then return; end if;
  insert into avisos_vistos (perfil_id, hasta) values (auth.uid(), now())
  on conflict (perfil_id) do update set hasta = now();
end $$;
revoke execute on function avisos_marcar_vistos() from public, anon;
grant execute on function avisos_marcar_vistos() to authenticated;
