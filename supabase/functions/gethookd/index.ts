// Edge Function: biblioteca de anuncios y Brand Scraper del campus, con la API de GetHookd.
//
// Secret: GETHOOKD_API_KEY (una clave de SOLO LECTURA creada en GetHookd → API & AI Agent, scope explore:read).
// La clave nunca sale de acá: no va en las respuestas, ni en los errores, ni en los logs.
//
// POST { action: 'peek' }                                  → cuántas búsquedas y reportes le quedan hoy (gratis)
// POST { action: 'search', query?, filters?, page? }       → { ads, total, has_more }        (1 búsqueda)
// POST { action: 'brands', query }                         → { brands }                      (un anuncio por marca, cacheado)
// POST { action: 'brand', brand_id }                       → { brand, overview, funnels }    (1 reporte de marca)
// POST { action: 'funnel_ads', brand_id, url }             → { ads }                         (incluido en el reporte)
//
// Cada resultado de GetHookd cuesta 0,01 crédito, así que hay topes por alumno cada 24 horas (tabla ad_searches)
// y una caché compartida (tabla gethookd_cache): la misma consulta dentro de unas horas no gasta nada.
//
// El plan de USD 49 ('base') entra solo por los agentes del Test Builder: manda { agente, test_id } y recibe los datos
// sin imágenes ni videos (ver acceso.ts).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { acceso, sinVisuales } from './acceso.ts';

const API = 'https://app.gethookd.ai/api/v1';
const KEY = (Deno.env.get('GETHOOKD_API_KEY') ?? '').trim();
const LIMIT = 24;            // anuncios por búsqueda: 0,24 créditos
const DAILY = 15;            // búsquedas por alumno por día
const BRAND_DAILY = 5;       // reportes de marca por alumno por día
const BRAND_SEARCH_DAILY = 20; // búsquedas de marcas por alumno por día (hasta 0,20 créditos cada una)
const FUNNELS = 8;           // landings por reporte
const FUNNEL_ADS = 8;        // anuncios al abrir un funnel entero
const PER_BRAND = 3;         // que una marca sola no llene la página
const TTL_SEARCH = 6 * 3600e3;
const TTL_BRAND = 24 * 3600e3;

type Raw = Record<string, unknown>;

// ---------- Filtros: lista cerrada de valores (los de GetHookd, verificados el 16/12/2026) ----------
const set = (...v: string[]) => new Set(v);
const ALLOWED: Record<string, Set<string>> = {
  language: set('es', 'en', 'pt', 'fr', 'de', 'it', 'nl', 'pl', 'sv', 'da', 'fi', 'ro', 'cs', 'el', 'hu', 'tr', 'ar'),
  geo: set('US', 'GB', 'ES', 'PT', 'FR', 'DE', 'IT', 'NL', 'BE', 'IE', 'AT', 'LU', 'SE', 'DK', 'FI', 'PL', 'RO', 'CZ', 'GR', 'HU', 'SK', 'SI', 'HR', 'BG', 'CA', 'AU'),
  ad_format: set('video', 'image', 'carousels', 'dcos', 'dpas'),
  video_format: set('ugc', 'demo', 'motion_graphics', 'animation', 'broll', 'before_after', 'skit', 'ai_avatar', 'scrolling_text', 'podcast', 'yapper', 'vsl', 'founder_ad', 'news_style'),
  static_format: set('sale_graphic', 'product_shot', 'lifestyle', 'native', 'before_after', 'infographic_comparison', 'organic_photo', 'illustration', 'screenshot', 'social_proof_graphic', 'cartoon_meme'),
  who_in_ad: set('customer_creator', 'expert', 'founder', 'ai_person', 'mascot', 'celebrity', 'employee', 'multiple_people', 'nobody'),
  awareness: set('unaware', 'problem_aware', 'solution_aware', 'product_aware', 'ready_to_buy'),
  angle: set('benefits', 'offer', 'problem_solution', 'fear', 'dream_outcome', 'educational', 'social_proof', 'urgency', 'mechanism', 'founder_story', 'old_way_vs_new_way', 'myth_busting', 'david_vs_goliath', 'cost_of_waiting', 'new_launch', 'seasonal'),
  offer_type: set('percent_off', 'dollar_off', 'bogo_1_1', 'bogo_2_1', 'bogo_2_2', 'bogo_3_2', 'bundle', 'free_gift', 'free_shipping', 'guarantee', 'subscription', 'free_trial', 'payment_plans', 'limited_drop', 'quiz', 'none'),
  performance_scores: set('winning', 'optimized', 'growing', 'scaling', 'testing'),
  niche: set('1', '5', '11', '13', '16', '17', '19', '20', '22', '23', '26', '27', '30', '32', '34'),
  page_type: set('product_page', 'collection_page', 'listicle', 'advertorial', 'squeeze_page', 'vsl_page', 'quiz_page', 'homepage', 'blog_post', 'landing_page'),
  video_lengths: set('less_than_1_min', '1_to_3_min', '3_to_5_min', 'more_than_5_min'),
};
const SORTS: Record<string, string> = { days_active: 'desc', performance_score: 'desc', start_date: 'desc', used_count: 'desc' };

const CSV = (v: unknown, ok: Set<string>) => {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter((x) => ok.has(x));
  return list.length ? [...new Set(list)].sort().join(',') : '';
};

function searchParams(query: string, f: Raw, page: number) {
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

// ---------- Utilidades ----------
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const redact = (t: string) => (KEY ? String(t).split(KEY).join('…') : String(t));
const pick = (o: unknown, ...keys: string[]): unknown => {
  for (const k of keys) {
    const v = k.split('.').reduce<unknown>((a, p) => (a && typeof a === 'object' ? (a as Raw)[p] : undefined), o);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
};
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

class ApiError extends Error { constructor(public status: number) { super(`GetHookd ${status}`); } }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function hookd(path: string, params?: URLSearchParams): Promise<Raw> {
  // GetHookd limita cuántas búsquedas corre la cuenta a la vez: si responde 429, se espera y se reintenta.
  let res: Response | null = null;
  let out: Raw = {};
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(`${API}${path}${params ? `?${params}` : ''}`, { headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' } });
    out = (await res.json().catch(() => ({}))) as Raw;
    if (res.status !== 429) break;
    await wait(1200 * (attempt + 1));
  }
  if (!res || !res.ok || out.errors === true) {
    const status = res?.status ?? 0;
    console.error(redact(`gethookd ${status} ${path}: ${str(out.message)}`));
    throw new ApiError(status);
  }
  return out;
}
const apiMessage = (e: unknown) => {
  const s = e instanceof ApiError ? e.status : 0;
  if (s === 422 || s === 400) return 'Esa combinación de filtros no se puede buscar. Probá sacando alguno.';
  if (s === 402) return 'La biblioteca se quedó sin créditos. Avisale al equipo.';
  if (s === 429) return 'Muchas búsquedas juntas. Probá en un minuto.';
  return 'No se pudo conectar con la biblioteca. Probá de nuevo.';
};

async function sha(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Forma fija de un anuncio para el campus ----------
// Campos tal como los devuelve GetHookd (verificado con búsquedas reales, 16/12/2026).
const FORMATS: Record<string, string> = { video: 'Video', image: 'Estático', carousel: 'Carrusel', dco: 'Varias versiones', dpa: 'Catálogo', multi_images: 'Varias imágenes', multi_videos: 'Varios videos' };
function normalizeAd(a: Raw) {
  const media = ((pick(a, 'media') as Raw[] | undefined) ?? [])[0];
  const isVideo = str(pick(media, 'type')) === 'video';
  const body = str(pick(a, 'body', 'hook')).trim();
  const landing = str(pick(a, 'landing_page'));
  return {
    id: str(pick(a, 'id')),
    brandId: num(pick(a, 'brand.id')),
    brand: str(pick(a, 'brand.name')) || 'Marca',
    logo: str(pick(a, 'brand.logo_url')),
    title: str(pick(a, 'title', 'link_description')).trim().slice(0, 160),
    body: body.length > 700 ? body.slice(0, 699) + '…' : body,
    format: FORMATS[str(pick(a, 'display_format')).toLowerCase()] ?? str(pick(a, 'display_format')),
    start: str(pick(a, 'start_date')),
    days: num(pick(a, 'days_active')),
    stars: num(pick(a, 'performance_stars')),
    score: str(pick(a, 'performance_score_title')),
    used: num(pick(a, 'used_count')),
    variants: num(pick(a, 'variant_count')),
    thumb: str(pick(a, 'primary_image_url') ?? pick(media, 'thumbnail_url', 'resized_url')),
    video: isVideo ? str(pick(media, 'download_url')) : '',
    length: isVideo ? num(pick(media, 'video_length_seconds')) : null,
    link: landing,
    domain: host(landing),
    cta: str(pick(a, 'cta_text')),
    pageType: str(pick(a, 'page_type')),
    share: str(pick(a, 'share_url')),
    meta: str(pick(a, 'meta_ad_library_url')),
  };
}

// ---------- Servidor ----------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  const user = caller?.user;
  if (!user) return json({ error: 'Necesitás iniciar sesión.' }, 401);

  const body = ((await req.json().catch(() => null)) ?? {}) as Raw;
  const action = str(body.action) || (body.peek ? 'peek' : 'search');

  // El plan se lee en cada pedido: al pasar al plan completo se abre todo enseguida.
  const { data: me, error: sinPerfil } = await db.from('profiles').select('role, plan, active').eq('id', user.id).maybeSingle();
  if (sinPerfil) return json({ error: 'No se pudo revisar tu acceso. Probá de nuevo.' }, 503);
  const permiso = await acceso(me, { action, agente: str(body.agente), testId: str(body.test_id) }, async (id) => {
    const { data } = await db.from('tb_tests').select('id').eq('id', id).eq('user_id', user.id).maybeSingle();
    return Boolean(data);
  });
  if (!permiso.ok) return json({ error: permiso.error, ...(permiso.locked ? { locked: true } : {}) }, permiso.status);
  // Con el plan base, los datos salen sin imágenes ni videos. En la caché queda siempre la respuesta entera.
  const entrega = (payload: unknown) => json(permiso.soloDatos ? sinVisuales(payload) : payload);
  if (!KEY) return json({ configured: false });

  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const usedOf = async (kind: string) => {
    const { count } = await db.from('ad_searches').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('kind', kind).gte('created_at', dayAgo);
    return count ?? 0;
  };
  const openedToday = async (id: number) => {
    const { count } = await db.from('ad_searches').select('id', { count: 'exact', head: true }).eq('user_id', user.id).in('kind', ['brand', 'brand_cached']).eq('query', `marca:${id}`).gte('created_at', dayAgo);
    return (count ?? 0) > 0;
  };
  const cached = async (key: string, ttl: number) => {
    const { data } = await db.from('gethookd_cache').select('payload, created_at').eq('key', key).maybeSingle();
    return data && Date.now() - Date.parse(data.created_at) < ttl ? (data.payload as Raw) : null;
  };
  const store = (key: string, payload: unknown) => db.from('gethookd_cache').upsert({ key, payload, created_at: new Date().toISOString() });
  const log = (kind: string, query: string, results: number) => db.from('ad_searches').insert({ user_id: user.id, kind, query: query.slice(0, 200), results });

  try {
    if (action === 'peek') {
      const [s, b] = await Promise.all([usedOf('search'), usedOf('brand')]);
      return json({ remaining_today: Math.max(0, DAILY - s), daily: DAILY, brands_left: Math.max(0, BRAND_DAILY - b), brands_daily: BRAND_DAILY });
    }

    if (action === 'search') {
      const query = str(body.query).trim().slice(0, 80);
      const page = Math.min(20, Math.max(1, Math.floor(Number(body.page)) || 1));
      const { params, filters } = searchParams(query, (body.filters && typeof body.filters === 'object' ? body.filters : {}) as Raw, page);
      if (!query && !filters) return json({ error: 'Escribí qué querés buscar o elegí algún filtro.' }, 400);
      const key = 'search:' + (await sha(params.toString()));
      const used = await usedOf('search');
      const hit = await cached(key, TTL_SEARCH);
      if (hit) return entrega({ ...hit, cached: true, remaining_today: Math.max(0, DAILY - used), daily: DAILY });
      if (used >= DAILY) return json({ error: `Usaste las ${DAILY} búsquedas de hoy. Mañana se renuevan.`, remaining_today: 0, daily: DAILY }, 429);
      const out = await hookd('/explore', params);
      const rows = Array.isArray(out.data) ? (out.data as Raw[]) : [];
      const meta = (out.meta ?? {}) as Raw;
      const payload = { ads: rows.map(normalizeAd), page, total: num(meta.total), has_more: page < 20 && (meta.has_more === true || (meta.has_more == null && rows.length >= LIMIT)) };
      await Promise.all([store(key, payload), log('search', query || '(solo filtros)', rows.length)]);
      return entrega({ ...payload, remaining_today: DAILY - used - 1, daily: DAILY });
    }

    if (action === 'brands') {
      const q = str(body.query).trim().slice(0, 80);
      if (q.length < 2) return json({ brands: [] });
      const bare = q.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '');
      // Se busca en los anuncios activos (el nombre de la marca está indexado) o por el dominio al que mandan, un anuncio por marca.
      const p = new URLSearchParams({ per_page: '20', limit: '20', status: 'active', ads_per_brand_limit: '1', sort_column: 'performance_score', sort_direction: 'desc' });
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(bare)) p.set('landing_page_domain', bare.toLowerCase());
      else p.set('query', q);
      const key = 'brands:v2:' + (await sha(p.toString()));
      const hit = await cached(key, TTL_BRAND);
      if (hit) return entrega(hit);
      if ((await usedOf('brand_search')) >= BRAND_SEARCH_DAILY) return json({ error: 'Hiciste muchas búsquedas de marcas hoy. Mañana se renuevan.' }, 429);
      const out = await hookd('/explore', p);
      const seen = new Set<number>();
      const brands = (Array.isArray(out.data) ? (out.data as Raw[]) : []).map(normalizeAd)
        .filter((a) => a.brandId && !seen.has(a.brandId) && seen.add(a.brandId))
        .map((a) => ({ id: a.brandId, name: a.brand, logo: a.logo, domain: a.domain, active: null as number | null }));
      const payload = { brands };
      await Promise.all([store(key, payload), log('brand_search', q, brands.length)]);
      return entrega(payload);
    }

    if (action === 'brand' || action === 'funnel_ads') {
      const id = Math.floor(Number(body.brand_id));
      if (!(id > 0)) return json({ error: 'Falta la marca.' }, 400);

      if (action === 'funnel_ads') {
        const url = str(body.url).slice(0, 2048);
        if (!/^https?:\/\//.test(url)) return json({ error: 'Falta la página.' }, 400);
        const p = new URLSearchParams({ brand_id: String(id), landing_page_url: url, landing_page_match: 'page', status: 'active', per_page: String(FUNNEL_ADS), limit: String(FUNNEL_ADS), sort_column: 'performance_score', sort_direction: 'desc' });
        const key = 'funnel:' + (await sha(p.toString()));
        const hit = await cached(key, TTL_BRAND);
        if (hit) return entrega(hit);
        // Solo se abren los funnels de una marca que el alumno ya pidió hoy: el reporte paga esto.
        if (!(await openedToday(id))) return json({ error: 'Abrí primero el reporte de la marca.' }, 403);
        const out = await hookd('/explore', p);
        const payload = { ads: (Array.isArray(out.data) ? (out.data as Raw[]) : []).map(normalizeAd) };
        await store(key, payload);
        return entrega(payload);
      }

      const key = `brand:v3:${id}`;
      const used = await usedOf('brand');
      const hit = await cached(key, TTL_BRAND);
      if (hit) {
        // Ya está en caché: no gasta un reporte, pero se anota para habilitarle los funnels.
        if (!(await openedToday(id))) await log('brand_cached', `marca:${id}`, 0);
        return entrega({ ...hit, cached: true, brands_left: Math.max(0, BRAND_DAILY - used), brands_daily: BRAND_DAILY });
      }
      if (used >= BRAND_DAILY) return json({ error: `Usaste los ${BRAND_DAILY} reportes de marca de hoy. Mañana se renuevan.`, brands_left: 0, brands_daily: BRAND_DAILY }, 429);

      const [overview, landings] = await Promise.all([
        hookd('/ads/overview', new URLSearchParams({ brand_id: String(id), top: '8' })).catch(() => ({} as Raw)),
        hookd(`/brands/${id}/landing-pages`, new URLSearchParams({ limit: String(FUNNELS) })),
      ]);
      const scopeName = str(pick(overview, 'data.scope.brand.name'));
      const lmeta = (landings.meta ?? {}) as Raw;
      const sections = (pick(overview, 'data.sections') ?? {}) as Record<string, Raw[]>;
      const groups = (sec: string) =>
        (sections[sec] ?? []).filter((s) => s.available !== false).map((s) => ({
          by: str(s.group_by).replace(/^cls_/, ''),
          sample: num(s.sample_size),
          basis: str(s.sample_basis),
          items: ((s.groups as Raw[] | undefined) ?? []).map((g) => ({ value: str(g.value), count: num(g.count) ?? 0 })).filter((g) => g.count > 0),
        })).filter((s) => s.items.length);
      const funnels = (Array.isArray(landings.data) ? (landings.data as Raw[]) : []).map((l) => ({
        url: str(l.landing_url), path: str(l.path), ads: num(l.ad_count), share: num(l.share_pct), type: str(l.page_type),
        firstSeen: str(l.first_seen), change7d: num(l.change_7d_pct), next: str(l.next_step), preview: str(l.preview_url),
      })).filter((f) => f.url);

      // Los mejores anuncios de cada funnel vienen con el reporte, así el alumno ve el recorrido completo de una.
      // De a uno, para no chocar con el tope de búsquedas simultáneas de GetHookd.
      const withAds: (typeof funnels[number] & { top: ReturnType<typeof normalizeAd>[] })[] = [];
      for (const [i, f] of funnels.entries()) {
        if (i >= 5) { withAds.push({ ...f, top: [] }); continue; }
        const p = new URLSearchParams({ brand_id: String(id), landing_page_url: f.url, landing_page_match: 'page', status: 'active', per_page: '4', limit: '4', sort_column: 'performance_score', sort_direction: 'desc' });
        const out = await hookd('/explore', p).catch(() => ({} as Raw));
        withAds.push({ ...f, top: (Array.isArray(out.data) ? (out.data as Raw[]) : []).map(normalizeAd) });
      }
      const firstAd = withAds.find((f) => f.top.length)?.top[0];

      const payload = {
        brand: {
          id, name: scopeName || firstAd?.brand || 'Marca',
          logo: firstAd?.logo ?? '', domain: firstAd?.domain || host(funnels[0]?.url ?? ''), active: num(pick(overview, 'data.matching_ads')),
          withLanding: num(lmeta.total_ads_with_landing_page), totalFunnels: num(lmeta.total),
        },
        overview: {
          matching: num(pick(overview, 'data.matching_ads')), analyzed: num(pick(overview, 'data.analyzed_ads')),
          tiers: groups('performance_tiers')[0]?.items ?? [],
          formats: groups('formats'), offers: groups('offers'), angles: groups('angles'), personas: groups('personas'), hooks: groups('hooks'),
        },
        funnels: withAds,
      };
      await Promise.all([store(key, payload), log('brand', `marca:${id}`, funnels.length)]);
      return entrega({ ...payload, brands_left: BRAND_DAILY - used - 1, brands_daily: BRAND_DAILY });
    }

    return json({ error: 'Acción desconocida.' }, 400);
  } catch (e) {
    return json({ error: apiMessage(e) }, 502);
  }
});
