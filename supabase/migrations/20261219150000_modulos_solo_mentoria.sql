-- Módulos solo para la mentoría (Lite y OS): a las cuentas que no los tienen no se les muestran,
-- ni siquiera con candado. El resto de los módulos que no tienen se siguen viendo con candado.
-- Día cero es el primero: bienvenida, reglas y herramientas de la mentoría.

alter table public.modules add column mentoria_only boolean not null default false;
update public.modules set mentoria_only = true where id = '0de6c54c-f0dc-4101-be8e-c1bc89b4861c';

drop policy "modules: miembros ven publicados" on public.modules;
create policy "modules: miembros ven publicados" on public.modules
  for select to authenticated
  using ((select private.is_superadmin()) or (published and (not mentoria_only or private.can_see_module(id))));

-- Las cuentas del low ticket ya no tienen Día cero.
delete from public.member_module_access a
using public.profiles p
where a.user_id = p.id and p.plan is not null and a.module_id = '0de6c54c-f0dc-4101-be8e-c1bc89b4861c';
