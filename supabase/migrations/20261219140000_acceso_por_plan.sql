-- Acceso por plan del low ticket.
--
-- profiles.plan: el plan de Whop de una cuenta con acceso restringido.
--   'base' → Fast Roadmap + Test Builder (USD 49): Genesis AI y Brand Scraper / anuncios de GetHookd bloqueados.
--   'pro'  → + Brand Scraper y Genesis AI (USD 78): todo lo del low ticket.
--   null   → alumno completo (Lite, OS) o equipo: sin bloqueos por plan.
-- Lo escribe la función `lp` según las suscripciones activas de Whop.
--
-- Los módulos que la cuenta no tiene pasan de ocultos a visibles con candado: se ven el título,
-- el subtítulo y la portada; las clases, secciones y recursos siguen cerrados (sus políticas no cambian).

alter table public.profiles add column plan text check (plan in ('base', 'pro'));

drop policy "modules: miembros ven publicados y habilitados" on public.modules;
create policy "modules: miembros ven publicados" on public.modules
  for select to authenticated
  using ((select private.is_superadmin()) or published);

-- ¿La cuenta logueada puede usar una función paga del campus? Para chequearlo desde el servidor
-- (por ejemplo, la función de GetHookd). 'ai' = Genesis AI, 'ads' = Brand Scraper y anuncios.
create function public.can_use_feature(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_superadmin(), false)
    or coalesce((select p.plan is distinct from 'base' from public.profiles p where p.id = (select auth.uid())), false)
    and p_feature in ('ai', 'ads');
$$;

revoke execute on function public.can_use_feature(text) from public, anon;
grant execute on function public.can_use_feature(text) to authenticated;
