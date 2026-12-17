-- El equipo Genesis (superadmin) carga y actualiza el cerebro desde el admin del campus.
create policy "kb_docs: cargar el equipo" on public.kb_docs for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));

drop trigger if exists kb_docs_touch on public.kb_docs;
create trigger kb_docs_touch before update on public.kb_docs for each row execute function public.tb_touch();
