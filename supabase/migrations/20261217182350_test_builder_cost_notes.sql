-- Las notas internas de la cotización (laboratorio, mínimos, plazos) no las ve el alumno:
-- salen de tb_costs a una tabla que solo lee el equipo.
create table if not exists public.tb_cost_notes (
  test_id uuid primary key references public.tb_tests (id) on delete cascade,
  notes text not null default '' check (char_length(notes) <= 4000),
  updated_at timestamptz not null default now()
);
alter table public.tb_cost_notes enable row level security;
create policy "tb_cost_notes: solo el equipo" on public.tb_cost_notes for all to authenticated
  using ((select private.is_superadmin()))
  with check ((select private.is_superadmin()));
drop trigger if exists tb_cost_notes_touch on public.tb_cost_notes;
create trigger tb_cost_notes_touch before update on public.tb_cost_notes for each row execute function public.tb_touch();

-- Si había notas cargadas, pasan a la tabla nueva antes de borrar la columna.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tb_costs' and column_name = 'notes') then
    insert into public.tb_cost_notes (test_id, notes)
      select test_id, notes from public.tb_costs where notes <> ''
      on conflict (test_id) do update set notes = excluded.notes;
  end if;
end $$;
alter table public.tb_costs drop column if exists notes;
