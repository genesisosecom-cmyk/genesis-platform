-- Visitas de la landing: una por persona por día y nombres de UTM limpios.
--   · La landing nueva manda tracking.vid (id del navegador), fbclid y utm_origen ('link' si los
--     parámetros vinieron en el link, 'guardado' si se reusaron los guardados en el navegador).
--   · Con vid: si ese navegador ya tuvo una visita del ciclo en el día (hora de Argentina), no se
--     vuelve a contar (se responde ok, repetida). Sin vid (landing vieja): se cuenta como antes.
--   · Con fbclid (cada clic en un anuncio trae uno distinto): el mismo clic no se cuenta dos veces
--     (pestaña nueva, pasar del navegador de Instagram a Chrome, recargar).
--   · Los UTM llegan a veces codificados dos veces («ADQUISICION+%7C+ABO…»): se guardan decodificados.

create or replace function private.utm_clean(v text)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  s text := nullif(trim(v), '');
  out bytea := ''::bytea;
  i int := 1;
  n int;
  c text;
begin
  if s is null then
    return null;
  end if;
  -- Solo si parece codificado: tiene %XX, o tiene + y ningún espacio.
  if not (s ~ '%[0-9A-Fa-f]{2}' or (position('+' in s) > 0 and position(' ' in s) = 0)) then
    return s;
  end if;
  s := replace(s, '+', ' ');
  n := length(s);
  while i <= n loop
    c := substr(s, i, 1);
    if c = '%' and substr(s, i + 1, 2) ~ '^[0-9A-Fa-f]{2}$' then
      out := out || decode(substr(s, i + 1, 2), 'hex');
      i := i + 3;
    else
      out := out || convert_to(c, 'UTF8');
      i := i + 1;
    end if;
  end loop;
  begin
    return trim(convert_from(out, 'UTF8'));
  exception when others then
    return trim(v);
  end;
end;
$$;

alter table public.landing_visit_log
  add column if not exists visitor_id text,
  add column if not exists fbclid text,
  add column if not exists utm_origen text;
comment on column public.landing_visit_log.visitor_id is 'Id del navegador que manda la landing (tracking.vid). Sirve para contar una visita por persona por día.';
comment on column public.landing_visit_log.utm_origen is 'link: los parámetros vinieron en el link · guardado: se reusaron los guardados en el navegador.';
create index if not exists landing_visit_log_visitor on public.landing_visit_log (launch_id, visitor_id, at) where visitor_id is not null;
create index if not exists landing_visit_log_fbclid on public.landing_visit_log (launch_id, fbclid) where fbclid is not null;

create or replace function public.ingest_visita(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  t jsonb := case when jsonb_typeof(p -> 'tracking') = 'object' then p -> 'tracking' else '{}'::jsonb end;
  launch text := private.ingest_launch(p);
  fuente text := private.lead_source(t);
  version text := coalesce(t ->> 'ab', '');
  vid text := nullif(left(trim(coalesce(t ->> 'vid', '')), 64), '');
  clic text := nullif(left(trim(coalesce(t ->> 'fbclid', '')), 255), '');
  hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if launch is null then
    return jsonb_build_object('ok', false, 'error', 'Funnel o ciclo desconocido');
  end if;

  -- Una visita por persona por día: el mismo navegador ya vino hoy a este ciclo.
  if vid is not null and exists (
    select 1 from public.landing_visit_log
    where launch_id = launch and visitor_id = vid
      and at >= (hoy::timestamp at time zone 'America/Argentina/Buenos_Aires')
  ) then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;
  -- El mismo clic de un anuncio ya se contó.
  if clic is not null and exists (select 1 from public.landing_visit_log where launch_id = launch and fbclid = clic) then
    return jsonb_build_object('ok', true, 'repetida', true);
  end if;

  insert into public.landing_visits as lv (launch_id, day, source, variant, visits)
  values (launch, hoy, fuente, version, 1)
  on conflict (launch_id, day, source, variant) do update set visits = lv.visits + 1;

  -- El detalle nunca puede frenar el conteo de la visita.
  begin
    insert into public.landing_visit_log (launch_id, source, variant, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ad_id, visitor_id, fbclid, utm_origen)
    values (launch, fuente, version,
      left(private.utm_clean(t ->> 'utm_source'), 200), left(private.utm_clean(t ->> 'utm_medium'), 200), left(private.utm_clean(t ->> 'utm_campaign'), 300),
      left(private.utm_clean(t ->> 'utm_content'), 300), left(private.utm_clean(t ->> 'utm_term'), 300), nullif(left(t ->> 'ad_id', 50), ''),
      vid, clic, nullif(left(t ->> 'utm_origen', 20), ''));
  exception when others then
    null;
  end;

  return jsonb_build_object('ok', true);
end;
$function$;

-- Los nombres codificados que ya llegaron en este ciclo.
update public.landing_visit_log
set utm_campaign = private.utm_clean(utm_campaign), utm_content = private.utm_clean(utm_content),
    utm_term = private.utm_clean(utm_term), utm_source = private.utm_clean(utm_source), utm_medium = private.utm_clean(utm_medium)
where launch_id = 'clase-15-12'
  and (utm_campaign is distinct from private.utm_clean(utm_campaign) or utm_content is distinct from private.utm_clean(utm_content)
    or utm_term is distinct from private.utm_clean(utm_term) or utm_source is distinct from private.utm_clean(utm_source)
    or utm_medium is distinct from private.utm_clean(utm_medium));
