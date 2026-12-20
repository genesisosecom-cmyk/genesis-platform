-- Controles de la base para la IA del campus. Solo lectura: cada bloque corre dentro de una transacción que se
-- deshace. Correr con el editor SQL de Supabase o con la herramienta de SQL, después de cada migración.
-- Reemplazar :alumno por el id de una cuenta de alumno de prueba y :equipo por una del equipo.

-- 1. Un alumno no ve llamadas ni (con 20261220090000 aplicada) el cerebro directo.
begin;
select set_config('request.jwt.claims', json_build_object('sub', ':alumno', 'role', 'authenticated')::text, true);
set local role authenticated;
select 'llamadas visibles (esperado 0)' chequeo, count(*) from public.kb_docs where kind = 'llamada';
select 'cerebro directo (esperado 0 con la migración, 840 aprox. sin ella)' chequeo, count(*) from public.kb_docs;
select 'búsqueda trae llamadas (esperado 0)' chequeo, count(*) from public.kb_search('escalar campañas presupuesto', null, 12) where kind = 'llamada';
select 'tests de otros (esperado 0)' chequeo, count(*) from public.tb_tests where user_id <> ':alumno';
select 'mensajes de otros (esperado 0)' chequeo, count(*) from public.tb_messages where user_id <> ':alumno';
select 'conexiones de otros (esperado 0)' chequeo, count(*) from public.tb_connections where user_id <> ':alumno';
select 'onboarding de otros (esperado 0)' chequeo, count(*) from public.onboarding_responses where user_id <> ':alumno';
select 'clientes, pagos, leads, Fathom (esperado 0 cada uno)' chequeo, (select count(*) from public.clients), (select count(*) from public.payments), (select count(*) from public.leads), (select count(*) from public.fathom_calls);
select 'perfiles de otros (esperado 0)' chequeo, count(*) from public.profiles where id <> ':alumno';
select 'eventos de seguridad visibles (esperado 0)' chequeo, count(*) from public.ia_eventos;
rollback;

-- 2. Sin sesión no se ve nada.
begin;
set local role anon;
select 'anon cerebro (esperado error o 0)' chequeo, count(*) from public.kb_docs;
rollback;

-- 3. Funciones que puede llamar un alumno y no tienen guarda (esperado: ninguna nueva).
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
  and pg_get_functiondef(p.oid) !~* '(is_superadmin|auth\.uid|ia_quien|my_call|my_lead_launch|my_sdr_id|can_see_lead|task_require_admin)'
order by 1;

-- 4. Tablas con RLS apagada en public (esperado: ninguna).
select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
