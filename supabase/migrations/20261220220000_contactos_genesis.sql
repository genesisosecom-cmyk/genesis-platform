-- Contactos que brinda Genesis (contador, laboratorio, importador, logística, INPI, SENASA, ANMAT).
-- El alumno ve la lista sin los datos; los datos le llegan recién al tocar Reclamar, y cada
-- reclamo queda registrado (alumno, contacto, fecha y hora). Solo agrega cosas nuevas:
-- no toca tablas ni funciones que ya existen.

create table if not exists public.genesis_contactos (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  nombre text not null,
  descripcion text not null default '',
  orden int not null default 0,
  activo boolean not null default true,
  -- Lo que se entrega al reclamar (nunca llega al navegador antes).
  contacto_nombre text not null default '',
  telefono text not null default '',
  email text not null default '',
  direccion text not null default '',
  notas text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

create table if not exists public.genesis_contactos_reclamos (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  contacto_id text not null references public.genesis_contactos(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, contacto_id)
);
create index if not exists genesis_contactos_reclamos_fecha on public.genesis_contactos_reclamos (created_at desc);

alter table public.genesis_contactos enable row level security;
alter table public.genesis_contactos_reclamos enable row level security;

-- Directo a las tablas: solo el equipo. Los alumnos pasan por las dos funciones de abajo.
create policy "genesis_contactos: equipo" on public.genesis_contactos
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "genesis_contactos_reclamos: equipo lee" on public.genesis_contactos_reclamos
  for select to authenticated using ((select private.is_superadmin()));

revoke all on public.genesis_contactos, public.genesis_contactos_reclamos from anon;

create or replace function private.genesis_contacto_datos(c public.genesis_contactos)
returns boolean language sql immutable set search_path = '' as $$
  select (c.telefono <> '' or c.email <> '' or c.direccion <> '');
$$;

-- La lista para el alumno: nombre y para qué sirve cada uno. Los datos vienen solo en los que ya reclamó.
create or replace function public.contactos_lista()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id = uid and p.active) then
    raise exception 'Iniciá sesión para ver los contactos';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'nombre', c.nombre, 'descripcion', c.descripcion,
      'disponible', private.genesis_contacto_datos(c),
      'reclamado_at', r.created_at,
      'datos', case when r.id is not null then jsonb_build_object(
        'contacto_nombre', c.contacto_nombre, 'telefono', c.telefono, 'email', c.email,
        'direccion', c.direccion, 'notas', c.notas) end
    ) order by c.orden, c.nombre)
    from public.genesis_contactos c
    left join public.genesis_contactos_reclamos r on r.contacto_id = c.id and r.user_id = uid
    where c.activo
  ), '[]'::jsonb);
end $$;

-- Reclamar: registra quién pidió qué y cuándo (la primera vez) y devuelve los datos.
create or replace function public.contactos_reclamar(p_contacto text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  c public.genesis_contactos;
  cuando timestamptz;
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id = uid and p.active) then
    raise exception 'Iniciá sesión para reclamar un contacto';
  end if;
  select * into c from public.genesis_contactos where id = p_contacto and activo;
  if not found then raise exception 'Ese contacto no existe'; end if;
  if not private.genesis_contacto_datos(c) then
    raise exception 'El equipo todavía está cargando este contacto';
  end if;
  insert into public.genesis_contactos_reclamos (user_id, contacto_id) values (uid, c.id)
    on conflict (user_id, contacto_id) do nothing;
  select r.created_at into cuando from public.genesis_contactos_reclamos r where r.user_id = uid and r.contacto_id = c.id;
  return jsonb_build_object('id', c.id, 'reclamado_at', cuando, 'datos', jsonb_build_object(
    'contacto_nombre', c.contacto_nombre, 'telefono', c.telefono, 'email', c.email,
    'direccion', c.direccion, 'notas', c.notas));
end $$;

revoke execute on function public.contactos_lista() from public, anon;
revoke execute on function public.contactos_reclamar(text) from public, anon;
grant execute on function public.contactos_lista() to authenticated;
grant execute on function public.contactos_reclamar(text) to authenticated;
revoke execute on function private.genesis_contacto_datos(public.genesis_contactos) from public, anon, authenticated;

-- Los 7 contactos, sin datos: el equipo los carga desde el admin (Campus > Contactos).
-- Los datos no van en este archivo porque el repositorio es público.
insert into public.genesis_contactos (id, nombre, descripcion, orden) values
  ('contador', 'Contador', 'Te da de alta en el monotributo y te acompaña con la facturación.', 1),
  ('laboratorio', 'Laboratorio', 'Fabrica tu producto y te pasa la cotización.', 2),
  ('importador', 'Importador', 'Para traer producto o materia prima de afuera.', 3),
  ('logistica', 'Logística propia Genesis', 'Recibe tu stock y despacha tus pedidos.', 4),
  ('inpi', 'INPI', 'Para registrar el nombre de tu marca.', 5),
  ('senasa', 'SENASA', 'Para los trámites ante SENASA.', 6),
  ('anmat', 'ANMAT', 'Para los trámites ante ANMAT.', 7)
on conflict (id) do nothing;
