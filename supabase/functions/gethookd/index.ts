// Edge Function: biblioteca de anuncios del campus, con la API de GetHookd.
//
// Secret: GETHOOKD_API_KEY (una clave de SOLO LECTURA creada en GetHookd → API & AI Agent).
// La clave nunca sale de acá: no va en las respuestas, ni en los errores, ni en los logs.
//
// POST { query?, filters?, page? } → { ads: [...], remaining_today, has_more }
// POST { peek: true } → { remaining_today } (no busca ni gasta créditos)
//   · Solo para usuarios con sesión.
//   · Cada búsqueda gasta créditos de GetHookd según los resultados, así que hay un tope:
//     LIMIT resultados por búsqueda y DAILY búsquedas por usuario cada 24 horas (tabla ad_searches).
//   · Sin la clave configurada responde { configured: false } y el campus muestra los ejemplos.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const API = 'https://app.gethookd.ai/api/v1';
const KEY = (Deno.env.get('GETHOOKD_API_KEY') ?? '').trim();
const LIMIT = 24;
const DAILY = 15; // cada anuncio cuesta 0,01 crédito: una búsqueda de 24 sale 0,24
const PER_BRAND = 2; // que una marca sola no llene la página

// Filtros que acepta el campus, con su lista cerrada de valores (los de GetHookd, verificados el 16/12/2026).
// Lo que no está en la lista se descarta, así nunca se manda a GetHookd algo que el alumno inventó.
const CSV = (v: unknown, ok: Set<string>) => {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter((x) => ok.has(x));
  return list.length ? [...new Set(list)].join(',') : '';
};
const set = (...v: string[]) => new Set(v);
const ALLOWED: Record<string, Set<string>> = {
  language: set('es', 'en', 'pt'),
  geo: set('US', 'ES', 'GB', 'PT', 'FR', 'DE', 'IT'),
  ad_format: set('video', 'image', 'carousels'),
  video_format: set('ugc', 'demo', 'motion_graphics', 'animation', 'broll', 'before_after', 'skit', 'ai_avatar', 'scrolling_text', 'podcast', 'yapper', 'vsl', 'founder_ad', 'news_style'),
  static_format: set('sale_graphic', 'product_shot', 'lifestyle', 'native', 'before_after', 'infographic_comparison', 'organic_photo', 'illustration', 'screenshot', 'social_proof_graphic', 'cartoon_meme'),
  who_in_ad: set('customer_creator', 'expert', 'founder', 'ai_person', 'mascot', 'celebrity', 'employee', 'multiple_people', 'nobody'),
  awareness: set('unaware', 'problem_aware', 'solution_aware', 'product_aware', 'ready_to_buy'),
  angle: set('benefits', 'offer', 'problem_solution', 'fear', 'dream_outcome', 'educational', 'social_proof', 'urgency', 'mechanism', 'founder_story', 'old_way_vs_new_way', 'myth_busting', 'david_vs_goliath', 'cost_of_waiting', 'new_launch', 'seasonal'),
  offer_type: set('percent_off', 'dollar_off', 'bogo_1_1', 'bogo_2_1', 'bundle', 'free_gift', 'free_shipping', 'guarantee', 'subscription', 'free_trial', 'payment_plans', 'limited_drop', 'quiz', 'none'),
  performance_scores: set('winning', 'optimized', 'growing', 'scaling', 'testing'),
  niche: set('1', '5', '11', '13', '16', '17', '19', '20', '22', '23', '26', '27', '30', '32', '34'),
};
const SORTS: Record<string, string> = { days_active: 'desc', performance_score: 'desc', start_date: 'desc', used_count: 'desc' };

function buildParams(query: string, f: Raw, page: number) {
  const p = new URLSearchParams({ per_page: String(LIMIT), limit: String(LIMIT), page: String(page), status: 'active', ads_per_brand_limit: String(PER_BRAND) });
  if (query) p.set('query', query);
  let filters = 0;
  for (const [k, ok] of Object.entries(ALLOWED)) {
    const v = CSV(f[k], ok);
    if (v) { p.set(k, v); filters++; }
  }
  if (f.is_drama === true) { p.set('is_drama', 'true'); filters++; }
  const run = Math.floor(Number(f.run_time));
  if (run > 0 && run <= 365) { p.set('run_time', String(run)); filters++; }
  const since = Math.floor(Number(f.launched_days));
  if (since > 0 && since <= 365) { p.set('started_after', new Date(Date.now() - since * 86400000).toISOString().slice(0, 10)); filters++; }
  const sort = String(f.sort ?? '');
  if (SORTS[sort]) { p.set('sort_column', sort); p.set('sort_direction', SORTS[sort]); }
  return { params: p, filters };
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const redact = (t: string) => (KEY ? String(t).split(KEY).join('…') : String(t));

type Raw = Record<string, unknown>;
const pick = (o: Raw | undefined, ...keys: string[]): unknown => {
  for (const k of keys) {
    const v = k.split('.').reduce<unknown>((a, p) => (a && typeof a === 'object' ? (a as Raw)[p] : undefined), o);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const daysSince = (d: unknown) => {
  const t = Date.parse(str(d));
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 86400000)) : null;
};

/** Lleva cada anuncio de GetHookd a una forma fija para el campus (los nombres de campo varían). */
// Campos tal como los devuelve GetHookd (verificado con una búsqueda real, 16/12/2026):
// id, title, body, hook, landing_page, start_date, days_active, display_format, countries[],
// primary_image_url, brand.name, media[].type y media[].thumbnail_url. Se dejan nombres alternativos por si cambian.
const FORMATS: Record<string, string> = { video: 'Video', image: 'Estático', carousel: 'Carrusel', dco: 'Varias versiones', dpa: 'Catálogo' };
function normalize(a: Raw) {
  const media = (pick(a, 'media', 'creatives', 'assets') as Raw[] | undefined)?.[0];
  const days = Number(pick(a, 'days_active', 'days_running', 'running_days', 'active_days')) || daysSince(pick(a, 'start_date', 'started_at', 'first_seen', 'created_at'));
  const copy = str(pick(a, 'hook', 'title', 'headline', 'body', 'ad_copy', 'text', 'copy')).replace(/\s+/g, ' ').trim();
  const kind = str(pick(media, 'type') ?? pick(a, 'asset_type', 'display_format', 'format', 'media_type')).toLowerCase();
  return {
    id: str(pick(a, 'id', 'ad_id')),
    brand: str(pick(a, 'brand.name', 'brand_name', 'page_name', 'advertiser.name', 'advertiser_name')) || 'Marca',
    hook: copy.length > 140 ? copy.slice(0, 139) + '…' : copy,
    format: FORMATS[kind] ?? kind,
    score: str(pick(a, 'performance_score_title')),
    share: str(pick(a, 'share_url', 'meta_ad_library_url')),
    market: str(pick(a, 'countries.0', 'country', 'market')),
    niche: str(pick(a, 'niche', 'category', 'niches.0')),
    days: days ?? null,
    thumb: str(pick(a, 'primary_image_url', 'thumbnail_url', 'image_url', 'preview_url') ?? pick(media, 'thumbnail_url', 'resized_url', 'url')),
    video: str(pick(a, 'video_url') ?? (kind === 'video' ? pick(media, 'download_url') : undefined)),
    link: str(pick(a, 'landing_page', 'landing_page_url', 'link_url', 'landing_url')),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  const user = caller?.user;
  if (!user) return json({ error: 'Necesitás iniciar sesión.' }, 401);
  if (!KEY) return json({ configured: false });

  const body = await req.json().catch(() => ({}));
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db.from('ad_searches').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  const used = count ?? 0;
  if (body.peek) return json({ remaining_today: Math.max(0, DAILY - used), daily: DAILY });

  const query = String(body.query ?? '').trim().slice(0, 80);
  const page = Math.min(10, Math.max(1, Math.floor(Number(body.page)) || 1));
  const { params, filters } = buildParams(query, (body.filters && typeof body.filters === 'object' ? body.filters : {}) as Raw, page);
  if (!query && !filters) return json({ error: 'Escribí qué querés buscar o elegí algún filtro.' }, 400);
  if (used >= DAILY) return json({ error: `Llegaste a las ${DAILY} búsquedas de hoy. Mañana se renuevan.`, remaining_today: 0 }, 429);

  let res: Response;
  try {
    res = await fetch(`${API}/explore?${params}`, {
      headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' },
    });
  } catch (e) {
    return json({ error: redact(`No se pudo conectar con la biblioteca: ${(e as Error).message}`) }, 502);
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.errors) {
    const msg = res.status === 422 ? 'Esa combinación de filtros no se puede buscar. Probá sacando alguno.' : res.status === 402 ? 'La biblioteca se quedó sin créditos. Avisale al equipo.' : res.status === 429 ? 'Muchas búsquedas juntas. Probá en un minuto.' : `La biblioteca respondió ${res.status}.`;
    console.error(redact(`gethookd ${res.status}: ${out.message ?? ''}`));
    return json({ error: msg }, 502);
  }
  const rows = Array.isArray(out.data) ? out.data : [];
  await db.from('ad_searches').insert({ user_id: user.id, query: query || '(solo filtros)', results: rows.length });
  const ads = rows.map((a: Raw) => normalize(a));
  const hasMore = out.meta?.has_more ?? rows.length >= LIMIT;
  return json({ ads, page, has_more: page < 10 && !!hasMore, remaining_today: DAILY - used - 1, daily: DAILY });
});
