// Edge Function: biblioteca de anuncios del campus, con la API de GetHookd.
//
// Secret: GETHOOKD_API_KEY (una clave de SOLO LECTURA creada en GetHookd → API & AI Agent).
// La clave nunca sale de acá: no va en las respuestas, ni en los errores, ni en los logs.
//
// POST { query, limit? } → { ads: [...], remaining_today, used_credits? }
//   · Solo para usuarios con sesión.
//   · Cada búsqueda gasta créditos de GetHookd según los resultados, así que hay un tope:
//     LIMIT resultados por búsqueda y DAILY búsquedas por usuario cada 24 horas (tabla ad_searches).
//   · Sin la clave configurada responde { configured: false } y el campus muestra los ejemplos.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const API = 'https://app.gethookd.ai/api/v1';
const KEY = (Deno.env.get('GETHOOKD_API_KEY') ?? '').trim();
const LIMIT = 12;
const DAILY = 40; // cada anuncio cuesta 0,01 crédito: una búsqueda de 12 sale 0,12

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
  const query = String(body.query ?? '').trim().slice(0, 80);
  if (!query) return json({ error: 'Escribí qué querés buscar.' }, 400);
  const limit = Math.min(LIMIT, Math.max(1, Number(body.limit) || LIMIT));

  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await db.from('ad_searches').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  const used = count ?? 0;
  if (used >= DAILY) return json({ error: `Llegaste a las ${DAILY} búsquedas de hoy. Mañana se renuevan.`, remaining_today: 0 }, 429);

  let res: Response;
  try {
    res = await fetch(`${API}/explore?${new URLSearchParams({ query, limit: String(limit) })}`, {
      headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' },
    });
  } catch (e) {
    return json({ error: redact(`No se pudo conectar con la biblioteca: ${(e as Error).message}`) }, 502);
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.errors) {
    const msg = res.status === 402 ? 'La biblioteca se quedó sin créditos. Avisale al equipo.' : res.status === 429 ? 'Muchas búsquedas juntas. Probá en un minuto.' : `La biblioteca respondió ${res.status}.`;
    console.error(redact(`gethookd ${res.status}: ${out.message ?? ''}`));
    return json({ error: msg }, 502);
  }
  await db.from('ad_searches').insert({ user_id: user.id, query, results: Array.isArray(out.data) ? out.data.length : 0 });
  const ads = (Array.isArray(out.data) ? out.data : []).map((a: Raw) => normalize(a));
  return json({ ads, remaining_today: DAILY - used - 1, used_credits: out.used_credits ?? null });
});
