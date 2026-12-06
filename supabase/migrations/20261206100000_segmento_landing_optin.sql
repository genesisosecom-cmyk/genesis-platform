-- =====================================================================
-- Clase del 15/12: dos avatares (B2C · Lite y B2B · OS) con dos landings.
-- Pasos 1 y 2 del plan (campus-leads-b2b-b2c.md):
--
--   lead_launches.segment          'b2c' | 'b2b'  (qué tipo de lead es; corregible)
--   lead_launches.segment_source   'optin' | 'aplicacion' | 'manual'  (prioridad: manual > aplicacion > optin)
--   lead_launches.landing          'lite' | 'os'  (por dónde entró; queda la del primer registro)
--   lead_launches.ahorro           respuesta de la landing Lite («¿Cuánto tenés ahorrado…?»)
--
--   landing_variants               qué landing y qué avatar es cada versión (a1…b3) en cada ciclo.
--                                  El titular y la bajada NO se duplican acá: están en
--                                  landing_test_variants (test `titulares-15-12`), el catálogo
--                                  que ya usa la tabla de versiones.
--
-- ingest_optin guarda además landing, segmento y ahorro. Los ciclos viejos no cambian:
-- si el registro no trae landing/segmento/ahorro, las columnas quedan en null.
-- =====================================================================

alter table public.lead_launches
  add column segment text check (segment in ('b2c', 'b2b')),
  add column segment_source text check (segment_source in ('optin', 'aplicacion', 'manual')),
  add column landing text,
  add column ahorro text;
comment on column public.lead_launches.segment is 'Tipo de lead: b2c (Lite) o b2b (OS). Lo declara el registro, lo corrige la aplicación o el equipo (segment_source).';
comment on column public.lead_launches.landing is 'Landing por la que entró (lite, os…). Queda la del primer registro.';
comment on column public.lead_launches.ahorro is 'Respuesta de la landing Lite: cuánto tiene ahorrado para arrancar.';
create index lead_launches_launch_segment on public.lead_launches (launch_id, segment);
create index lead_launches_launch_landing on public.lead_launches (launch_id, landing);

-- ---------- Catálogo: versión → landing → avatar, por ciclo ----------
create table public.landing_variants (
  launch_id text not null references public.launches (id) on update cascade on delete cascade,
  variant text not null,
  landing text not null,
  landing_name text not null,
  target_segment text check (target_segment in ('b2c', 'b2b')),
  test_id text references public.landing_tests (id) on delete set null,
  sort int not null default 0,
  active boolean not null default true,
  primary key (launch_id, variant)
);
comment on table public.landing_variants is 'Qué landing y qué avatar es cada versión en cada ciclo. Titular y bajada: landing_test_variants (test_id, variant).';
alter table public.landing_variants enable row level security;
create policy "landing_variants: solo admin" on public.landing_variants
  for all to authenticated using ((select private.is_superadmin())) with check ((select private.is_superadmin()));
create policy "landing_variants: el equipo lee" on public.landing_variants
  for select to authenticated using ((select private.my_sdr_id()) is not null or (select private.my_closer_id()) is not null);
revoke all on public.landing_variants from anon;

-- ---------- Test de titulares del 15/12 (alimenta la tabla de versiones) ----------
insert into public.landing_tests (id, nombre, descripcion, tipo, starts_at, ends_at, stable_from) values
  ('titulares-15-12', 'Lite y OS · 3 titulares cada una',
   'Clase del 15/12. Landing A · Genesis Lite (/lite, B2C): a1, a2, a3. Landing B · Genesis OS (/os, B2B): b1, b2, b3. Cada versión se compara solo contra las de su misma landing.',
   'test', '2026-12-06 00:00-03', null, null);

insert into public.landing_test_variants (test_id, code, nombre, titular_key, titular, bajada, orden_key, orden, sort) values
  ('titulares-15-12', 'a1', 'Lite · a1 · sin perder plata en testeos', 'a1',
   'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos, sin perder plata en testeos a ciegas',
   'Los químicos se terminan y se vuelven a comprar. Te muestro cómo elegir el producto con criterio y hacer que cada cliente te compre todos los meses: eso se llama modelo de suscripción.', '', '', 1),
  ('titulares-15-12', 'a2', 'Lite · a2 · sin depender de un winner', 'a2',
   'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos y vivir del ecom sin depender de un winner',
   'Un químico se termina y hay que reponerlo. En vez de buscar clientes nuevos todos los días, hacés que el que ya te compró te vuelva a comprar solo, cada mes. Eso se llama modelo de suscripción, y te enseño a armarlo desde tu primer producto.', '', '', 2),
  ('titulares-15-12', 'a3', 'Lite · a3 · el modelo que casi nadie usa', 'a3',
   'Cómo llegar a tu primer millón por día estable con un ecommerce de químicos, con el modelo que en Argentina casi nadie usa',
   'Yo lo uso en mis marcas: 3.943 clientes me compran todos los meses y facturo $275M por mes con 40% de margen. Se llama modelo de suscripción, y te muestro paso a paso cómo aplicarlo desde tu primer producto.', '', '', 3),
  ('titulares-15-12', 'b1', 'OS · b1 · sin renovar creativos', 'b1',
   'Cómo escalar tu ecommerce de químicos a $100M por mes sin depender de renovar creativos todas las semanas',
   'Con clientes que te compran todos los meses: eso se llama modelo de suscripción. Y si ya tenés una base de clientes, ahí están tus primeros suscriptores. Te muestro el panel real de mis marcas.', '', '', 4),
  ('titulares-15-12', 'b2', 'OS · b2 · sin que el CPA te coma el margen', 'b2',
   'Cómo escalar tu ecommerce de químicos a $100M por mes sin que el CPA te coma el margen',
   'Yo tengo $50.000 de CPA y facturo $275M por mes con 40% de margen. Me cierra porque cada cliente me compra todos los meses: el modelo de suscripción. Te muestro cómo pasar tu marca sin frenar lo que hoy vendés.', '', '', 5),
  ('titulares-15-12', 'b3', 'OS · b3 · el modelo que casi nadie usa', 'b3',
   'Cómo escalar tu ecommerce de químicos a $100M por mes con el modelo que en Argentina casi nadie usa',
   'Pasé de $60M a $275M por mes con 40% de margen, con 3.943 clientes que me compran todos los meses. Se llama modelo de suscripción, y ningún mentor en Argentina te lo muestra con sus propias marcas.', '', '', 6);

insert into public.landing_variants (launch_id, variant, landing, landing_name, target_segment, test_id, sort) values
  ('clase-15-12', 'a1', 'lite', 'A · Genesis Lite', 'b2c', 'titulares-15-12', 1),
  ('clase-15-12', 'a2', 'lite', 'A · Genesis Lite', 'b2c', 'titulares-15-12', 2),
  ('clase-15-12', 'a3', 'lite', 'A · Genesis Lite', 'b2c', 'titulares-15-12', 3),
  ('clase-15-12', 'b1', 'os', 'B · Genesis OS', 'b2b', 'titulares-15-12', 4),
  ('clase-15-12', 'b2', 'os', 'B · Genesis OS', 'b2b', 'titulares-15-12', 5),
  ('clase-15-12', 'b3', 'os', 'B · Genesis OS', 'b2b', 'titulares-15-12', 6);

-- ---------- Segmento a partir de la respuesta del registro ----------
-- Lite (pregunta de ahorro) → siempre b2c. OS (inversión en Meta): menos de 100 USD/día → b2c,
-- 100 o más → b2b. «De 100 a 200 dólares» = b2b: decisión pendiente #1, con la propuesta del documento.
create or replace function private.segmento_optin(inversion text, ahorro text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when nullif(trim(ahorro), '') is not null then 'b2c'
    when inversion in ('0, todavía no tengo marca', 'Menos de 100 dólares') then 'b2c'
    when inversion in ('De 100 a 200 dólares', 'De 200 a 500 dólares', 'De 500 a 1.000 dólares', 'Más de 1.000 dólares') then 'b2b'
  end;
$$;
revoke all on function private.segmento_optin(text, text) from public, anon, authenticated;

-- ---------- ingest_optin: suma landing, segmento y ahorro ----------
create or replace function public.ingest_optin(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  e text := private.norm_email(p ->> 'email');
  ph text := private.norm_phone(p ->> 'telefono');
  nombre text := trim(coalesce(p ->> 'nombre', ''));
  launch text := private.ingest_launch(p);
  t jsonb := case when jsonb_typeof(p -> 'tracking') = 'object' then p -> 'tracking' else '{}'::jsonb end;
  inv text := nullif(trim(coalesce(p ->> 'inversion_meta', '')), '');
  ah text := nullif(trim(coalesce(p ->> 'ahorro', '')), '');
  cal boolean := private.califica(inv, p ->> 'califica');
  variante text := coalesce(nullif(p ->> 'variant', ''), nullif(t ->> 'ab', ''));
  fuente text := private.lead_source(t);
  land text;
  seg text;
  v_lead uuid;
  v_existed boolean;
  prev_count int;
  resumen text;
begin
  if launch is null then
    return jsonb_build_object('ok', false, 'error', 'Funnel o ciclo desconocido');
  end if;
  if e is null and ph is null then
    return jsonb_build_object('ok', false, 'error', 'Falta email y teléfono');
  end if;

  land := coalesce(
    nullif(lower(trim(coalesce(p ->> 'landing', ''))), ''),
    (select lv.landing from public.landing_variants lv where lv.launch_id = launch and lv.variant = variante));
  seg := coalesce(
    case when lower(trim(coalesce(p ->> 'segmento', ''))) in ('b2c', 'b2b') then lower(trim(p ->> 'segmento')) end,
    private.segmento_optin(inv, ah));

  select u.lead_id, u.existed into v_lead, v_existed from private.upsert_lead(e, ph, nombre, false) u;
  if v_existed then
    perform private.merge_contact(v_lead, launch, e, ph, 'Optin');
  end if;

  select optin_count into prev_count from public.lead_launches where lead_id = v_lead and launch_id = launch;

  insert into public.lead_launches as ll (lead_id, launch_id, optin_at, optin_count, inversion_meta, califica, variant, tracking, source,
                                          segment, segment_source, landing, ahorro)
  values (v_lead, launch, now(), 1, inv, cal, variante, t, fuente,
          seg, case when seg is not null then 'optin' end, land, ah)
  on conflict (lead_id, launch_id) do update set
    optin_at = coalesce(ll.optin_at, excluded.optin_at),
    optin_count = ll.optin_count + 1,
    inversion_meta = coalesce(excluded.inversion_meta, ll.inversion_meta),
    ahorro = coalesce(excluded.ahorro, ll.ahorro),
    califica = coalesce(excluded.califica, ll.califica),
    variant = case when ll.optin_at is null then excluded.variant else ll.variant end,
    tracking = case when ll.optin_at is null then excluded.tracking else ll.tracking end,
    source = case when ll.optin_at is null then excluded.source else ll.source end,
    landing = case when ll.optin_at is null or ll.landing is null then excluded.landing else ll.landing end,
    -- El registro solo pisa un segmento que también salió de un registro (nunca uno de la aplicación o manual).
    segment = case when coalesce(ll.segment_source, 'optin') = 'optin' then coalesce(excluded.segment, ll.segment) else ll.segment end,
    segment_source = case when coalesce(ll.segment_source, 'optin') = 'optin' then coalesce(excluded.segment_source, ll.segment_source) else ll.segment_source end,
    updated_at = now();

  if seg is not null or land is not null or ah is not null then
    resumen := ' · ' || coalesce(upper(seg), 'segmento ?')
      || ' · ' || coalesce(case land when 'lite' then 'Lite' when 'os' then 'OS' else land end, 'landing ?') || ' (' || coalesce(variante, '—') || ')'
      || ' · ' || case when ah is not null then 'ahorro ' || ah when inv is not null then 'invierte ' || inv else 'sin respuesta' end
      || ' · ' || case when cal then 'califica' when not cal then 'no califica' else 'califica ?' end
      || ' · ' || fuente;
  else
    resumen := ' · ' || coalesce(inv, 'sin inversión') || ' · ' || case when cal then 'califica' when not cal then 'no califica' else 'califica ?' end
      || ' · versión ' || coalesce(variante, '—') || ' · ' || fuente;
  end if;

  insert into public.lead_events (lead_id, launch_id, kind, summary, data)
  values (
    v_lead, launch,
    case when coalesce(prev_count, 0) > 0 then 'optin_repetido' else 'optin' end,
    case when coalesce(prev_count, 0) > 0 then 'Se registró de nuevo en la landing' else 'Se registró en la landing' end || resumen,
    jsonb_build_object('nombre', nombre, 'email', e, 'telefono', ph, 'inversion_meta', inv, 'ahorro', ah, 'califica', cal,
      'califica_enviado', p -> 'califica', 'variant', variante, 'landing', land, 'segmento', seg,
      'segmento_enviado', p -> 'segmento', 'tracking', t, 'source', fuente)
  );

  -- Todos los optins reciben SDR (si ya tenía, assign_sdr lo deja como estaba).
  if private.auto_assign_enabled() then
    perform private.assign_sdr(v_lead, launch, case when cal then 'optin calificado' else 'optin' end);
  end if;

  perform private.apply_pending(v_lead, e, ph);

  return jsonb_build_object('ok', true, 'id', v_lead, 'repetido', v_existed);
end;
$function$;
