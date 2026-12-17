-- El conjunto del tracker guarda el id del conjunto en Meta: así dos tests que usan el
-- mismo código (CJ01) en la misma cuenta publicitaria no se mezclan al traer los números.
alter table public.tb_tracker_sets add column if not exists meta_adset_id text check (meta_adset_id ~ '^\d{5,25}$');
