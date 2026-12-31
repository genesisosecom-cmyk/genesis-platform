-- Deshace 20270101000000_contenido_calendario.sql. Las piezas y el pipeline quedan como están: se pierde el proceso,
-- el ritmo y las fechas cambiadas a mano desde el calendario.
drop function public.content_hueco_abrir(text, text, date, text, timestamptz, text);
drop function public.content_proceso_guardar(text, jsonb);
drop table public.content_tareas, public.content_huecos, public.content_proceso, public.content_ritmo;
