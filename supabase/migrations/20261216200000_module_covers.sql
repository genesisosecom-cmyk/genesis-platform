-- Portadas de módulos: imagen opcional subida desde Admin → Contenido.
-- Si un módulo no tiene portada, el campus dibuja una generada en código (red neuronal de Genesis).
alter table public.modules add column if not exists cover_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "covers: admin sube" on storage.objects
  for insert to authenticated with check (bucket_id = 'covers' and (select private.is_superadmin()));
create policy "covers: admin actualiza" on storage.objects
  for update to authenticated using (bucket_id = 'covers' and (select private.is_superadmin()));
create policy "covers: admin borra" on storage.objects
  for delete to authenticated using (bucket_id = 'covers' and (select private.is_superadmin()));
