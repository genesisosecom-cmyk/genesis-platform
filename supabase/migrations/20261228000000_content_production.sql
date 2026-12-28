-- =====================================================================
-- Contenido · lo que hace falta para producir cada pieza.
-- Una tabla nueva, una fila por pieza: concepto, títulos, miniaturas,
-- guion, link de Drive y la programación. No cambia content_pieces ni lo
-- que ya está cargado. La usan el admin y Poppy Genesis.
-- =====================================================================

create table public.content_production (
  piece_id uuid primary key references public.content_pieces (id) on delete cascade,
  concept text not null default '',              -- de qué va, en palabras del equipo
  titles jsonb not null default '[]'::jsonb,      -- [{texto, porque, favorito}]
  thumbnails jsonb not null default '[]'::jsonb,  -- [{titulo, idea, texto, prompt, foto, revisar}]
  script jsonb not null default '[]'::jsonb,      -- [{tiempo, titulo, guion, bullets, pantalla, edicion}]
  drive_url text check (drive_url is null or drive_url ~ '^https://(drive|docs)\.google\.com/'),
  publication jsonb,                              -- lo programado con Zernio: cuentas, fecha, estado, falla
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint content_production_listas check (
    jsonb_typeof(titles) = 'array' and jsonb_typeof(thumbnails) = 'array' and jsonb_typeof(script) = 'array'
    and (publication is null or jsonb_typeof(publication) = 'object')
  )
);

-- Mismo permiso de escritura que content_pieces: solo superadmin. El equipo de ventas no la ve.
alter table public.content_production enable row level security;
create policy "content_production: solo admin" on public.content_production
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
revoke all on public.content_production from anon;
grant select, insert, update, delete on public.content_production to authenticated;

create trigger content_production_touch before update on public.content_production
  for each row execute function private.touch_updated_at();
