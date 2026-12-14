-- =====================================================================
-- Acceso por módulo: un cliente puede ver solo algunos módulos del campus.
--
-- Por defecto nada cambia: modules_restricted = false → ve todo lo publicado.
-- Si el admin lo activa, el cliente ve solo los módulos que estén en
-- member_module_access. El filtro está en RLS, así que tampoco se puede
-- llegar a un módulo, sus clases, secciones o recursos con el link directo.
-- =====================================================================

alter table public.profiles
  add column modules_restricted boolean not null default false;

create table public.member_module_access (
  user_id uuid not null references public.profiles (id) on delete cascade,
  module_id text not null references public.modules (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, module_id)
);
create index member_module_access_module_idx on public.member_module_access (module_id);

alter table public.member_module_access enable row level security;

create policy "member_module_access: ver el propio o admin" on public.member_module_access
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_superadmin()));
create policy "member_module_access: admin escribe" on public.member_module_access
  for all to authenticated
  using ((select private.is_superadmin())) with check ((select private.is_superadmin()));

-- ¿El usuario logueado puede ver este módulo? (además de que esté publicado)
create function private.can_see_module(p_module_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_superadmin(), false)
    or not coalesce((select modules_restricted from public.profiles where id = (select auth.uid())), false)
    or exists (
      select 1 from public.member_module_access
      where user_id = (select auth.uid()) and module_id = p_module_id
    );
$$;

-- ---------- Políticas de lectura del contenido ----------
drop policy "modules: miembros ven publicados" on public.modules;
create policy "modules: miembros ven publicados y habilitados" on public.modules
  for select to authenticated
  using ((select private.is_superadmin()) or (published and private.can_see_module(id)));

drop policy "lessons: miembros ven publicadas" on public.lessons;
create policy "lessons: miembros ven publicadas de módulos habilitados" on public.lessons
  for select to authenticated
  using ((select private.is_superadmin()) or (published and private.can_see_module(module_id)));

drop policy "module_sections: miembros ven las de módulos publicados" on public.module_sections;
create policy "module_sections: miembros ven las de módulos habilitados" on public.module_sections
  for select to authenticated
  using (
    (select private.is_superadmin())
    or exists (select 1 from public.modules m where m.id = module_id and m.published and private.can_see_module(m.id))
  );

drop policy "lesson_resources: miembros ven los de lecciones publicadas" on public.lesson_resources;
create policy "lesson_resources: miembros ven los de clases habilitadas" on public.lesson_resources
  for select to authenticated
  using (
    (select private.is_superadmin())
    or exists (
      select 1 from public.lessons l
      where l.id = lesson_id and l.published and private.can_see_module(l.module_id)
    )
  );

-- Los archivos de las clases (prefijo lessons/ del bucket toolbox) se descargan
-- solo si el recurso que los usa es visible para el usuario. El resto del baúl
-- de herramientas sigue abierto a cualquier usuario logueado.
drop policy "toolbox: miembros descargan" on storage.objects;
create policy "toolbox: miembros descargan" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'toolbox'
    and (
      name not like 'lessons/%'
      or (select private.is_superadmin())
      or exists (select 1 from public.lesson_resources r where r.file_path = name)
    )
  );

-- ---------- Guardar el acceso de un usuario (todo junto) ----------
create function public.set_module_access(p_user_id uuid, p_restricted boolean, p_module_ids text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.is_superadmin(), false) then
    raise exception 'Solo un admin puede cambiar el acceso a los módulos';
  end if;

  update public.profiles set modules_restricted = p_restricted where id = p_user_id;
  if not found then raise exception 'El usuario no existe'; end if;

  delete from public.member_module_access where user_id = p_user_id;
  if p_restricted then
    insert into public.member_module_access (user_id, module_id)
    select p_user_id, m.id from public.modules m where m.id = any (coalesce(p_module_ids, '{}'));
  end if;
end;
$$;

revoke execute on function public.set_module_access(uuid, boolean, text[]) from public, anon;
grant execute on function public.set_module_access(uuid, boolean, text[]) to authenticated;
