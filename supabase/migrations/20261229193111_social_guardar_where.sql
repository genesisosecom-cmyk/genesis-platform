-- PostgREST rechaza los UPDATE sin WHERE: la sincronización de Zernio fallaba al guardar.
do $$
declare d text := pg_get_functiondef('public.social_guardar(jsonb)'::regprocedure); n text;
begin
  n := replace(d, 'update public.social_sync set started_at = now();', 'update public.social_sync set started_at = now() where id;');
  n := replace(n, 'started_at = null;', 'started_at = null where id;');
  if (length(n) - length(d)) <> 27 then raise exception 'La función no es la esperada (%).', length(n) - length(d); end if;
  execute n;
end $$;
