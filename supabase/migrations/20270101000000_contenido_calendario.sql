-- =====================================================================
-- Contenido · calendario de tareas: qué le toca cada día a Manu y qué al
-- equipo.
--
-- Las tareas NO se guardan una por una: salen del proceso (qué pasos hay,
-- quién hace cada uno y cuántos días antes de la subida) y del pipeline (en
-- qué paso está cada pieza). Así no hay que cargar nada dos veces.
--
-- 1. content_ritmo: cada cuánto sale cada formato.
-- 2. content_proceso: los pasos de cada formato. Se editan desde el admin.
-- 3. content_huecos: los días en que el ritmo pide una pieza. Guarda solo los
--    que se cargaron desde el calendario o se saltearon.
-- 4. content_tareas: solo las excepciones (otra fecha, otro responsable, o
--    un paso que no está en el pipeline y se marca a mano).
--
-- No cambia content_pieces ni content_pipeline.
-- Vuelta atrás: supabase/vuelta-atras/20270101000000_contenido_calendario.sql
-- =====================================================================

-- ---------- 1. Ritmo ----------
create table public.content_ritmo (
  grupo text primary key check (grupo in ('youtube', 'reel', 'historias', 'trial_reel')),
  activo boolean not null default true,
  dias smallint[] check (dias is null or (cardinality(dias) between 1 and 7 and dias <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[])),  -- 1 = lunes
  cada smallint check (cada between 1 and 60),
  -- Desde cuándo cuenta: no se piden pasos de antes de esta fecha. Con "cada", también es el día del que se cuenta.
  desde date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  propuesto boolean not null default true,   -- valores propuestos, sin confirmar por el equipo
  updated_at timestamptz not null default now(),
  constraint content_ritmo_uno check ((dias is null) <> (cada is null))
);

-- ---------- 2. Proceso ----------
create table public.content_proceso (
  grupo text not null references public.content_ritmo (grupo) on delete cascade,
  paso text not null check (paso ~ '^[a-z0-9-]{1,40}$'),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  -- El paso del pipeline que cumple. Null = se marca a mano. "tema" = el tema del día de los trial reels.
  etapa text check (etapa in ('idea', 'packaging', 'preproduccion', 'grabacion', 'edicion', 'subida', 'tema')),
  quien text not null check (quien in ('manu', 'equipo')),
  dias_antes smallint not null check (dias_antes between 0 and 60),
  orden smallint not null default 0,
  primary key (grupo, paso),
  unique (grupo, etapa)
);

-- ---------- 3. Huecos ----------
create table public.content_huecos (
  grupo text not null references public.content_ritmo (grupo) on delete cascade,
  dia date not null,
  piece_id uuid unique references public.content_pieces (id) on delete set null,
  saltado boolean not null default false,
  primary key (grupo, dia)
);

-- ---------- 4. Excepciones ----------
create table public.content_tareas (
  id uuid primary key default gen_random_uuid(),
  piece_id uuid references public.content_pieces (id) on delete cascade,
  grupo text references public.content_ritmo (grupo) on delete cascade,   -- sin pieza: el hueco de ese día
  dia date,
  paso text not null,
  fecha date,
  quien text check (quien in ('manu', 'equipo')),
  hecha_en timestamptz,
  updated_at timestamptz not null default now(),
  constraint content_tareas_de check ((piece_id is not null and grupo is null and dia is null) or (piece_id is null and grupo is not null and dia is not null)),
  unique (piece_id, paso),
  unique (grupo, dia, paso)
);

create trigger content_ritmo_touch before update on public.content_ritmo for each row execute function private.touch_updated_at();
create trigger content_tareas_touch before update on public.content_tareas for each row execute function private.touch_updated_at();

-- ---------- Cargar la pieza de un hueco ----------
/**
 * Crea la pieza que pedía el ritmo ese día y le pasa lo que ya se había cambiado en sus tareas, todo junto o nada.
 * Si el hueco ya tiene pieza, devuelve esa. Corre con los permisos de quien la llama.
 */
create function public.content_hueco_abrir(p_funnel text, p_grupo text, p_dia date, p_titulo text, p_sale timestamptz, p_fuente text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_grupo not in ('youtube', 'reel', 'historias') then raise exception 'Ese formato no se carga desde el calendario.'; end if;
  if coalesce(trim(p_titulo), '') = '' then raise exception 'Escribí la idea.'; end if;
  insert into public.content_huecos (grupo, dia) values (p_grupo, p_dia) on conflict (grupo, dia) do nothing;
  select piece_id into v_id from public.content_huecos where grupo = p_grupo and dia = p_dia for update;
  -- Una descartada no ocupa el lugar: se carga otra.
  if exists (select 1 from public.content_pieces where id = v_id and status <> 'descartado') then return v_id; end if;

  insert into public.content_pieces (funnel_id, title, format, publish_at, status, job)
    values (p_funnel, trim(p_titulo), p_grupo, p_sale, 'idea', case when p_grupo = 'youtube' then 'nutricion' else 'atraccion' end)
    returning id into v_id;
  update public.content_huecos set piece_id = v_id, saltado = false where grupo = p_grupo and dia = p_dia;

  -- El día de grabación y el de edición viven en el pipeline.
  insert into public.content_pipeline (piece_id, idea_source, record_on, edit_due)
  select v_id, p_fuente,
    max(t.fecha) filter (where s.etapa = 'grabacion'),
    max(t.fecha) filter (where s.etapa = 'edicion')
  from public.content_tareas t join public.content_proceso s on s.grupo = t.grupo and s.paso = t.paso
  where t.grupo = p_grupo and t.dia = p_dia;
  update public.content_tareas set piece_id = v_id, grupo = null, dia = null,
      fecha = case when paso in (select s.paso from public.content_proceso s where s.grupo = p_grupo and s.etapa in ('grabacion', 'edicion', 'subida')) then null else fecha end
    where grupo = p_grupo and dia = p_dia;
  return v_id;
end;
$$;

-- ---------- Guardar el proceso ----------
/** {activo, dias, cada, pasos: [{paso, nombre, etapa, quien, dias_antes}]}. Guardar lo deja confirmado. */
create function public.content_proceso_guardar(p_grupo text, p jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if jsonb_array_length(coalesce(p -> 'pasos', '[]')) = 0 then raise exception 'Dejá por lo menos un paso.'; end if;
  update public.content_ritmo r set
    dias = case when jsonb_typeof(p -> 'dias') = 'array' then (select array_agg(x::smallint order by x::smallint) from jsonb_array_elements_text(p -> 'dias') x) end,
    cada = (p ->> 'cada')::smallint,
    -- Si estaba apagado, o cambió cada cuántos días va, se empieza a contar desde hoy.
    desde = case when not r.activo or (p ->> 'cada')::smallint is distinct from r.cada then v_hoy else r.desde end,
    activo = coalesce((p ->> 'activo')::boolean, true),
    propuesto = false
  where r.grupo = p_grupo;
  if not found then raise exception 'No se guardó: tu usuario no puede cambiar el proceso.'; end if;
  delete from public.content_proceso where grupo = p_grupo;
  insert into public.content_proceso (grupo, paso, nombre, etapa, quien, dias_antes, orden)
  select p_grupo, x.v ->> 'paso', trim(x.v ->> 'nombre'), x.v ->> 'etapa', x.v ->> 'quien', (x.v ->> 'dias_antes')::smallint, x.n
  from jsonb_array_elements(p -> 'pasos') with ordinality as x(v, n);
end;
$$;

-- ---------- Permisos: igual que content_pipeline, solo superadmin ----------
alter table public.content_ritmo enable row level security;
alter table public.content_proceso enable row level security;
alter table public.content_huecos enable row level security;
alter table public.content_tareas enable row level security;
create policy "content_ritmo: solo admin" on public.content_ritmo for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "content_proceso: solo admin" on public.content_proceso for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "content_huecos: solo admin" on public.content_huecos for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "content_tareas: solo admin" on public.content_tareas for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
revoke all on public.content_ritmo, public.content_proceso, public.content_huecos, public.content_tareas from anon, authenticated;
grant select, insert, update, delete on public.content_ritmo, public.content_proceso, public.content_huecos, public.content_tareas to authenticated;
revoke execute on function public.content_hueco_abrir(text, text, date, text, timestamptz, text), public.content_proceso_guardar(text, jsonb) from public, anon;
grant execute on function public.content_hueco_abrir(text, text, date, text, timestamptz, text), public.content_proceso_guardar(text, jsonb) to authenticated;

-- ---------- Lo propuesto ----------
-- Los pasos de YouTube y cada cuánto sale cada formato los definió el equipo (28/12/2026 y tablero de diciembre); martes y
-- viernes sale del plan de contenido del 01/12. Quién hace cada paso, los días antes y los pasos de reels e
-- historias son una propuesta: quedan marcados así hasta que alguien los guarde.
insert into public.content_ritmo (grupo, dias, cada) values
  ('youtube', array[2, 5]::smallint[], null), ('reel', null, 2), ('historias', null, 1), ('trial_reel', null, 1);
insert into public.content_proceso (grupo, paso, nombre, etapa, quien, dias_antes, orden) values
  ('youtube', 'idea', 'Sacar la idea', 'idea', 'equipo', 11, 1),
  ('youtube', 'packaging', '3 títulos y 3 miniaturas', 'packaging', 'equipo', 8, 2),
  ('youtube', 'preproduccion', 'Preproducción', 'preproduccion', 'equipo', 7, 3),
  ('youtube', 'grabacion', 'Grabar', 'grabacion', 'manu', 4, 4),
  ('youtube', 'edicion', 'Editar', 'edicion', 'equipo', 1, 5),
  ('youtube', 'subida', 'Subir', 'subida', 'equipo', 0, 6),
  ('reel', 'idea', 'Sacar la idea', 'idea', 'equipo', 5, 1),
  ('reel', 'preproduccion', 'Escribir el guion', 'preproduccion', 'equipo', 4, 2),
  ('reel', 'grabacion', 'Grabar', 'grabacion', 'manu', 3, 3),
  ('reel', 'edicion', 'Editar', 'edicion', 'equipo', 1, 4),
  ('reel', 'subida', 'Subir', 'subida', 'equipo', 0, 5),
  ('historias', 'idea', 'Definir qué se cuenta', 'idea', 'equipo', 1, 1),
  ('historias', 'grabacion', 'Grabar y subir', 'grabacion', 'manu', 0, 2),
  ('historias', 'whatsapp', 'Historia que manda a WhatsApp', null, 'equipo', 0, 3),
  ('trial_reel', 'tema', 'Elegir el tema', 'tema', 'equipo', 1, 1);
