-- Wins y casos de éxito de los clientes, con capturas para marketing.
--  · Win: un primer resultado concreto (primera venta, producto validado, primer mes con ganancia).
--  · Caso de éxito: el resultado grande que sirve como testimonio.
-- Solo los admins los ven y los cargan. Las capturas van a un bucket privado («wins»).

create table public.client_wins (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  kind text not null check (kind in ('win', 'caso_exito')),
  title text not null check (length(trim(title)) > 0),
  description text,
  achieved_on date not null default current_date,
  amount numeric(14, 2) check (amount >= 0),
  currency text not null default 'USD',
  source text check (source in ('discord', 'escalafy', 'whatsapp', 'llamada', 'otro')),
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index client_wins_client_idx on public.client_wins (client_id, achieved_on desc);

-- Capturas de cada win: ruta <client_id>/<win_id>/<archivo> en el bucket «wins».
create table public.client_win_images (
  id uuid primary key default gen_random_uuid(),
  win_id uuid not null references public.client_wins (id) on delete cascade,
  path text not null unique,
  caption text,
  created_at timestamptz not null default now()
);
create index client_win_images_win_idx on public.client_win_images (win_id);

-- Permiso del cliente para usar su caso en marketing, y si ya grabó el testimonio.
alter table public.clients
  add column marketing_consent boolean not null default false,
  add column testimonial_recorded boolean not null default false;

alter table public.client_wins enable row level security;
alter table public.client_win_images enable row level security;

create policy "client_wins: admin" on public.client_wins
  for all to authenticated
  using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "client_win_images: admin" on public.client_win_images
  for all to authenticated
  using ((select private.is_superadmin())) with check ((select private.is_superadmin()));

-- Quién lo cargó y cuándo se tocó por última vez.
create function private.client_wins_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
    new.created_by_name := private.actor_name();
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger client_wins_stamp before insert or update on public.client_wins
  for each row execute function private.client_wins_stamp();

-- Bucket privado de capturas (hasta 20 MB por archivo, solo imágenes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wins', 'wins', false, 20971520, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic']);

create policy "wins: admin sube" on storage.objects
  for insert to authenticated with check (bucket_id = 'wins' and (select private.is_superadmin()));
create policy "wins: admin ve" on storage.objects
  for select to authenticated using (bucket_id = 'wins' and (select private.is_superadmin()));
create policy "wins: admin borra" on storage.objects
  for delete to authenticated using (bucket_id = 'wins' and (select private.is_superadmin()));

alter publication supabase_realtime add table public.client_wins;
