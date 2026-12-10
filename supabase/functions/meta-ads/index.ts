// Edge Function: métricas de Meta Ads para el panel de Métricas del campus (solo superadmin).
//
// Secrets: META_ACCESS_TOKEN y META_AD_ACCOUNT_ID (el número después de act=, con o sin «act_»).
// El token nunca sale de acá: no va en las respuestas, ni en los errores, ni en los logs
// (todo texto pasa por redact()). Las URLs de paginación de Meta llevan el token, así que
// nunca se devuelven.
//
// Acciones (POST, JSON):
//   { action: 'insights', launch, since, until, cuenta?, refresh? }  → pauta del rango + cruce con los leads
//   { action: 'creativos', cuenta?, refresh? }                       → miniaturas de los anuncios (vencen)
//
// Cuentas: las activas de public.meta_ad_accounts (si está vacía, META_AD_ACCOUNT_ID).
//   · cuenta = 'todas' (o sin `cuenta`): todas las cuentas juntas, en dólares. El gasto y los
//     presupuestos de una cuenta en pesos se dividen por el dólar USDC: la mediana del precio de
//     compra de USDC en los exchanges argentinos que lista CriptoYa (se consulta como mucho una vez
//     por hora y se guarda en meta_ad_accounts.cotizacion; si CriptoYa no responde, se usa esa).
//     Cuentan todos los registros de pauta.
//   · cuenta = id: solo esa cuenta, en su moneda y sin convertir (`moneda`, `cotizacion`). Los
//     registros que cruzan con un anuncio de OTRA cuenta no cuentan (sin_cruzar.otra_cuenta), y
//     por_dia suma los opt-ins y calificados de esa cuenta.
// Fuera de la primera cuenta solo se listan las campañas activas o con gasto en el período.
// Si una cuenta falla (p. ej. el token no tiene acceso), el resto se muestra igual y se avisa.
//
// Avatar de cada campaña (ciclos con dos landings, p. ej. la clase del 15/12): sale del final del
// nombre («… | B2C» → lite, «… | B2B» → os) o de la corrección manual en meta_campaign_avatars
// (que gana). Conjuntos y anuncios heredan el de su campaña. El gasto de una campaña cuenta entero
// para su avatar; los registros van al avatar de la landing por la que entraron
// (lead_launches.landing). Las campañas sin avatar quedan aparte y se avisan.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

const GRAPH = 'https://graph.facebook.com/v24.0';
const CACHE_MINUTES = 5;
const AR_TZ = 'America/Argentina/Buenos_Aires';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const TOKEN = (Deno.env.get('META_ACCESS_TOKEN') ?? '').trim();
const ENV_ACCOUNT = (Deno.env.get('META_AD_ACCOUNT_ID') ?? '').trim().replace(/^act_/i, '').replace(/\D/g, '');

/** Saca el token de cualquier texto (errores de Meta, de red, logs). */
function redact(text: string) {
  let t = String(text ?? '');
  if (TOKEN) t = t.split(TOKEN).join('…');
  return t.replace(/access_token=[^&\s"']+/gi, 'access_token=…');
}

class MetaError extends Error {}

/** GET a la Graph API siguiendo paging.next. Devuelve todas las filas de `data`. */
async function graphAll(path: string, params: Record<string, string>): Promise<Record<string, unknown>[]> {
  const qs = new URLSearchParams({ ...params, access_token: TOKEN });
  let url: string | null = `${GRAPH}/${path}?${qs}`;
  const rows: Record<string, unknown>[] = [];
  for (let page = 0; url && page < 50; page++) {
    let res: Response;
    try {
      res = await fetch(url);
    } catch (e) {
      throw new MetaError(redact(`No se pudo conectar con Meta: ${(e as Error).message}`));
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
      const err = body.error ?? {};
      throw new MetaError(redact(`Meta respondió ${res.status}${err.code ? ` (código ${err.code})` : ''}: ${err.message ?? 'error desconocido'}`));
    }
    rows.push(...(body.data ?? []));
    url = body.paging?.next ?? null;
  }
  return rows;
}

// ---------- Caché ----------

async function cached<T>(db: SupabaseClient, account: string, kind: string, since: string, until: string, refresh: boolean, load: () => Promise<T>): Promise<{ data: T; cache: boolean; fetched_at: string }> {
  if (!refresh) {
    const { data } = await db.from('meta_ads_cache').select('payload, fetched_at').eq('account_id', account).eq('kind', kind).eq('since', since).eq('until', until).maybeSingle();
    if (data && Date.now() - Date.parse(data.fetched_at) < CACHE_MINUTES * 60_000) return { data: data.payload as T, cache: true, fetched_at: data.fetched_at };
  }
  const fresh = await load();
  const fetched_at = new Date().toISOString();
  const { error } = await db.from('meta_ads_cache').upsert({ account_id: account, kind, since, until, payload: fresh, fetched_at });
  if (error) console.error('meta-ads: no se pudo guardar el caché:', redact(error.message));
  return { data: fresh, cache: false, fetched_at };
}

// ---------- Lectura de Meta ----------

const num = (v: unknown) => (v === undefined || v === null || v === '' ? 0 : Number(v));
const lpvOf = (actions: unknown) =>
  num((Array.isArray(actions) ? actions : []).find((a: { action_type?: string }) => a.action_type === 'landing_page_view')?.value);

interface Stats { spend: number; impressions: number; reach: number; frequency: number | null; clicks: number; lpv: number }
const stats = (r: Record<string, unknown>): Stats => ({
  spend: num(r.spend),
  impressions: num(r.impressions),
  reach: num(r.reach),
  frequency: r.frequency === undefined ? null : num(r.frequency),
  clicks: num(r.inline_link_clicks),
  lpv: lpvOf(r.actions),
});

export function entrega(s: unknown): 'Activo' | 'En revisión' | 'Rechazado' | 'Con problemas' | 'Apagado' {
  switch (String(s ?? '')) {
    case 'ACTIVE': return 'Activo';
    case 'IN_PROCESS': case 'PENDING_REVIEW': case 'PREAPPROVED': return 'En revisión';
    case 'DISAPPROVED': return 'Rechazado';
    case 'WITH_ISSUES': return 'Con problemas';
    default: return 'Apagado';
  }
}

const STATS_FIELDS = 'spend,impressions,inline_link_clicks,actions,reach,frequency';

async function loadMeta(account: string, since: string, until: string) {
  const act = `act_${account}`;
  const tr = JSON.stringify({ since, until });
  const [total, porDia, porAnuncio, anuncioDia, porConjunto, porCampana, ads, adsets, campaigns, campanaDia] = await Promise.all([
    graphAll(`${act}/insights`, { level: 'account', fields: STATS_FIELDS, time_range: tr }),
    graphAll(`${act}/insights`, { level: 'account', fields: STATS_FIELDS, time_range: tr, time_increment: '1', limit: '500' }),
    graphAll(`${act}/insights`, { level: 'ad', fields: `${STATS_FIELDS},campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name`, time_range: tr, limit: '500' }),
    graphAll(`${act}/insights`, { level: 'ad', fields: `ad_id,${STATS_FIELDS}`, time_range: tr, time_increment: '1', limit: '500' }),
    // Alcance y frecuencia no se suman entre anuncios: se piden por conjunto y por campaña.
    graphAll(`${act}/insights`, { level: 'adset', fields: `adset_id,${STATS_FIELDS}`, time_range: tr, limit: '500' }),
    graphAll(`${act}/insights`, { level: 'campaign', fields: `campaign_id,campaign_name,${STATS_FIELDS}`, time_range: tr, limit: '500' }),
    graphAll(`${act}/ads`, { fields: 'id,name,effective_status,adset_id,campaign_id', limit: '500' }),
    graphAll(`${act}/adsets`, { fields: 'id,name,effective_status,daily_budget,campaign_id', limit: '500' }),
    graphAll(`${act}/campaigns`, { fields: 'id,name,effective_status,daily_budget', limit: '500' }),
    // Serie diaria por campaña: para la serie por avatar.
    graphAll(`${act}/insights`, { level: 'campaign', fields: `campaign_id,${STATS_FIELDS}`, time_range: tr, time_increment: '1', limit: '500' }),
  ]);
  return { total, porDia, porAnuncio, anuncioDia, porConjunto, porCampana, ads, adsets, campaigns, campanaDia };
}
type MetaRaw = Awaited<ReturnType<typeof loadMeta>>;

// ---------- Cuentas ----------

interface Cuenta { id: string; nombre: string; moneda: string; cotizacion: number }
type Raw = Record<string, unknown>;

async function loadAccounts(db: SupabaseClient): Promise<Cuenta[]> {
  const { data, error } = await db.from('meta_ad_accounts').select('account_id, nombre, moneda, cotizacion').eq('activa', true).order('sort').order('account_id');
  if (error) console.error('meta-ads: no se pudieron leer las cuentas:', redact(error.message));
  const rows = (data ?? []).map((r: Raw) => ({ id: String(r.account_id), nombre: String(r.nombre ?? ''), moneda: String(r.moneda ?? 'USD'), cotizacion: Number(r.cotizacion) || 1 }));
  if (rows.length) return rows;
  return ENV_ACCOUNT ? [{ id: ENV_ACCOUNT, nombre: '', moneda: 'USD', cotizacion: 1 }] : [];
}

// ---------- Dólar USDC ----------

const USDC_URL = 'https://criptoya.com/api/usdc/ars/1';

/** Mediana del precio de compra (ask) de USDC en pesos, de los exchanges con dato de los últimos 2 días. */
export function usdcMedian(body: Record<string, { ask?: number; time?: number }>, now = Date.now()): number | null {
  const asks = Object.values(body ?? {})
    .filter((x) => x && Number(x.ask) > 0 && now - Number(x.time ?? 0) * 1000 < 2 * 86_400_000)
    .map((x) => Number(x.ask))
    .sort((a, b) => a - b);
  if (!asks.length) return null;
  const m = Math.floor(asks.length / 2);
  return asks.length % 2 ? asks[m] : (asks[m - 1] + asks[m]) / 2;
}

/** Dólar USDC en pesos, como mucho una consulta por hora (caché en meta_ads_cache). null si no hay. */
async function usdcArs(db: SupabaseClient): Promise<{ valor: number; at: string } | null> {
  const key = { account_id: 'usdc_ars', kind: 'cotizacion', since: '2000-01-01', until: '2000-01-01' };
  const { data } = await db.from('meta_ads_cache').select('payload, fetched_at').match(key).maybeSingle();
  if (data && Date.now() - Date.parse(data.fetched_at) < 60 * 60_000 && Number(data.payload?.valor) > 0) return { valor: Number(data.payload.valor), at: data.fetched_at };
  try {
    const res = await fetch(USDC_URL, { signal: AbortSignal.timeout(8000) });
    const valor = res.ok ? usdcMedian(await res.json()) : null;
    if (!valor) throw new Error(`CriptoYa respondió ${res.status}`);
    const at = new Date().toISOString();
    await db.from('meta_ads_cache').upsert({ ...key, payload: { valor, fuente: USDC_URL }, fetched_at: at });
    return { valor, at };
  } catch (e) {
    console.error('meta-ads: no se pudo leer el dólar USDC:', (e as Error).message);
    return data && Number(data.payload?.valor) > 0 ? { valor: Number(data.payload.valor), at: data.fetched_at } : null;
  }
}

/** Cuentas en pesos: cotización = dólar USDC del momento (y se guarda como respaldo). */
async function withUsdc(db: SupabaseClient, cuentas: Cuenta[]): Promise<{ cuentas: Cuenta[]; usdc: { valor: number; at: string } | null }> {
  if (!cuentas.some((c) => c.moneda === 'ARS')) return { cuentas, usdc: null };
  const usdc = await usdcArs(db);
  if (!usdc) return { cuentas, usdc: null };
  const valor = Math.round(usdc.valor * 100) / 100;
  const stale = cuentas.filter((c) => c.moneda === 'ARS' && c.cotizacion !== valor).map((c) => c.id);
  if (stale.length) await db.from('meta_ad_accounts').update({ cotizacion: valor, updated_at: new Date().toISOString() }).in('account_id', stale);
  return { cuentas: cuentas.map((c) => (c.moneda === 'ARS' ? { ...c, cotizacion: valor } : c)), usdc: { valor, at: usdc.at } };
}

/** Pasa el gasto y los presupuestos a dólares y marca cada fila con su cuenta. */
export function toUsd(raw: MetaRaw, c: Cuenta): MetaRaw {
  const out: Record<string, Raw[]> = {};
  for (const [k, rows] of Object.entries(raw)) {
    out[k] = ((rows as Raw[]) ?? []).map((r) => {
      const o: Raw = { ...r, _cuenta: c.id };
      if (c.cotizacion !== 1) {
        for (const f of ['spend', 'daily_budget']) if (o[f] !== undefined && o[f] !== null && o[f] !== '') o[f] = num(o[f]) / c.cotizacion;
      }
      return o;
    });
  }
  return out as unknown as MetaRaw;
}

/** Suma filas de insights de varias cuentas (alcance sumado: aproximado, las audiencias pueden repetirse). */
function sumRows(rows: Raw[]): Raw {
  const s = (k: string) => rows.reduce((t, r) => t + num(r[k]), 0);
  const impressions = s('impressions');
  const reach = s('reach');
  return {
    spend: s('spend'), impressions, reach, frequency: reach ? impressions / reach : undefined,
    inline_link_clicks: s('inline_link_clicks'),
    actions: [{ action_type: 'landing_page_view', value: rows.reduce((t, r) => t + lpvOf(r.actions), 0) }],
  };
}

export function mergeRaw(list: MetaRaw[]): MetaRaw {
  if (list.length === 1) return list[0];
  const cat = (k: keyof MetaRaw) => list.flatMap((r) => r[k] ?? []);
  const totals = cat('total');
  const days = new Map<string, Raw[]>();
  for (const r of cat('porDia')) days.set(String(r.date_start), [...(days.get(String(r.date_start)) ?? []), r]);
  return {
    total: totals.length ? [sumRows(totals)] : [],
    porDia: [...days].map(([d, rows]) => ({ date_start: d, ...sumRows(rows) })),
    porAnuncio: cat('porAnuncio'), anuncioDia: cat('anuncioDia'), porConjunto: cat('porConjunto'), porCampana: cat('porCampana'),
    ads: cat('ads'), adsets: cat('adsets'), campaigns: cat('campaigns'), campanaDia: cat('campanaDia'),
  };
}

/** Cuentas que no son la principal: solo campañas activas o con gasto en el período (y sus conjuntos y anuncios). */
export function trimRaw(raw: MetaRaw): MetaRaw {
  const keep = new Set(raw.porCampana.filter((r) => num(r.spend) > 0).map((r) => String(r.campaign_id)));
  for (const c of raw.campaigns) if (String(c.effective_status) === 'ACTIVE') keep.add(String(c.id));
  return {
    ...raw,
    campaigns: raw.campaigns.filter((c) => keep.has(String(c.id))),
    adsets: raw.adsets.filter((a) => keep.has(String(a.campaign_id))),
    ads: raw.ads.filter((a) => keep.has(String(a.campaign_id))),
  };
}

// 'insights2': el payload suma la serie diaria por campaña (el caché viejo no la tiene).
const metaOf = (db: SupabaseClient, account: string, since: string, until: string, refresh: boolean) =>
  cached(db, account, 'insights2', since, until, refresh, () => loadMeta(account, since, until));

// ---------- Leads de pauta y cruce con anuncios ----------

interface LeadRow {
  id: string;
  full_name: string;
  optin_at: string;
  inversion_meta: string | null;
  stage: string;
  califica: boolean | null;
  toco_grupo: boolean;
  agendo: boolean | null;
  tracking: Record<string, string> | null;
  landing: string | null;
  sales_calls: { result: string | null }[];
}

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, '');
const arDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: AR_TZ }).format(new Date(iso));

async function pautaLeads(db: SupabaseClient, launch: string, since: string, until: string) {
  // Un día de margen a cada lado (UTC vs. Argentina) y después se filtra por día de Argentina.
  const from = new Date(`${since}T00:00:00-03:00`).toISOString();
  const to = new Date(`${until}T23:59:59.999-03:00`).toISOString();
  const rows: LeadRow[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from('lead_launches')
      .select('id, optin_at, inversion_meta, stage, califica, toco_grupo, agendo, tracking, landing, lead:leads(full_name), sales_calls(result)')
      .eq('launch_id', launch)
      .eq('source', 'Anuncios de Meta')
      .is('no_cuenta_reason', null)
      .gte('optin_at', from)
      .lte('optin_at', to)
      .range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(`No se pudieron leer los leads: ${error.message}`);
    rows.push(...(data ?? []).map((r: Record<string, unknown>) => ({ ...r, full_name: (r.lead as { full_name?: string } | null)?.full_name ?? '' }) as unknown as LeadRow));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

interface AdInfo { id: string; name: string; adset_id: string; adset_name: string; campaign_id: string; campaign_name: string }

function buildMatcher(meta: MetaRaw) {
  const adsets = new Map(meta.adsets.map((a) => [String(a.id), a]));
  const campaigns = new Map(meta.campaigns.map((c) => [String(c.id), c]));
  const ads = new Map<string, AdInfo>();
  for (const a of meta.ads) {
    ads.set(String(a.id), {
      id: String(a.id), name: String(a.name ?? ''),
      adset_id: String(a.adset_id ?? ''), adset_name: String(adsets.get(String(a.adset_id))?.name ?? ''),
      campaign_id: String(a.campaign_id ?? ''), campaign_name: String(campaigns.get(String(a.campaign_id))?.name ?? ''),
    });
  }
  for (const r of meta.porAnuncio) {
    const id = String(r.ad_id);
    if (!ads.has(id)) ads.set(id, { id, name: String(r.ad_name ?? ''), adset_id: String(r.adset_id ?? ''), adset_name: String(r.adset_name ?? ''), campaign_id: String(r.campaign_id ?? ''), campaign_name: String(r.campaign_name ?? '') });
  }
  const byName = new Map<string, AdInfo[]>();
  for (const a of ads.values()) byName.set(norm(a.name), [...(byName.get(norm(a.name)) ?? []), a]);

  return (t: Record<string, string> | null): { ad: AdInfo | null; why?: 'sin_datos' | 'no_encontrado' | 'ambiguo' } => {
    const adId = String(t?.ad_id ?? '').trim();
    if (adId && ads.has(adId)) return { ad: ads.get(adId)! };
    const content = norm(t?.utm_content);
    if (!content) return { ad: null, why: adId ? 'no_encontrado' : 'sin_datos' };
    let cands = byName.get(content) ?? [];
    if (!cands.length) return { ad: null, why: 'no_encontrado' };
    const term = norm(t?.utm_term);
    if (cands.length > 1 && term) {
      const f = cands.filter((a) => norm(a.adset_name) === term || norm(a.adset_id) === term);
      if (f.length) cands = f;
    }
    const camp = norm(t?.utm_campaign);
    if (cands.length > 1 && camp) {
      const f = cands.filter((a) => norm(a.campaign_name) === camp || norm(a.campaign_id) === camp);
      if (f.length) cands = f;
    }
    return cands.length === 1 ? { ad: cands[0] } : { ad: null, why: 'ambiguo' };
  };
}

/**
 * Registros que son de OTRA cuenta: su ad_id es un anuncio de esa cuenta, o no cruzan con ningún
 * anuncio de esta cuenta y sí con uno de la otra.
 */
export function otherAccountLeads(own: MetaRaw, others: MetaRaw[], leads: LeadRow[]): Set<string> {
  const mine = buildMatcher(own);
  const theirs = others.map((o) => ({ match: buildMatcher(o), ids: new Set([...o.ads.map((a) => String(a.id)), ...o.porAnuncio.map((r) => String(r.ad_id))]) }));
  const out = new Set<string>();
  for (const l of leads) {
    const adId = String(l.tracking?.ad_id ?? '').trim();
    if (adId && theirs.some((t) => t.ids.has(adId))) { out.add(l.id); continue; }
    if (mine(l.tracking).ad) continue;
    if (theirs.some((t) => t.match(l.tracking).ad)) out.add(l.id);
  }
  return out;
}

// ---------- Armado de la respuesta ----------

interface Outcomes { optins: number; calificados: number; grupo: number; agendas: number; ventas: number }
const emptyOutcomes = (): Outcomes => ({ optins: 0, calificados: 0, grupo: 0, agendas: 0, ventas: 0 });

// ---------- Avatar de cada campaña ----------

type Avatar = 'lite' | 'os' | 'comun';
interface AvatarCfg { activo: boolean; overrides: Map<string, Avatar> }

/** Avatar por el final del nombre: «| B2C» → lite, «| B2B» → os. */
export function avatarFromName(name: string): Avatar | null {
  const m = /\|\s*(b2c|b2b)\s*$/i.exec(name.trim());
  if (!m) return null;
  return m[1].toLowerCase() === 'b2c' ? 'lite' : 'os';
}

async function avatarConfig(db: SupabaseClient, launch: string): Promise<AvatarCfg> {
  const [{ count }, { data: rows }] = await Promise.all([
    db.from('landing_variants').select('variant', { count: 'exact', head: true }).eq('launch_id', launch),
    db.from('meta_campaign_avatars').select('campaign_id, avatar'),
  ]);
  return {
    activo: (count ?? 0) > 0,
    overrides: new Map((rows ?? []).map((r: { campaign_id: string; avatar: Avatar }) => [String(r.campaign_id), r.avatar])),
  };
}

function buildInsights(meta: MetaRaw, leads: LeadRow[], cfg: AvatarCfg = { activo: false, overrides: new Map() }) {
  const match = buildMatcher(meta);
  const campName = new Map(meta.campaigns.map((c) => [String(c.id), String(c.name ?? '')]));
  for (const r of meta.porCampana) if (!campName.has(String(r.campaign_id))) campName.set(String(r.campaign_id), String(r.campaign_name ?? ''));
  const avatarOf = (campaignId: string): Avatar | null =>
    cfg.overrides.get(campaignId) ?? avatarFromName(campName.get(campaignId) ?? '');
  const avatarSource = (campaignId: string): 'manual' | 'nombre' | null =>
    cfg.overrides.has(campaignId) ? 'manual' : avatarFromName(campName.get(campaignId) ?? '') ? 'nombre' : null;
  const adStats = new Map(meta.porAnuncio.map((r) => [String(r.ad_id), stats(r)]));
  const adsetStats = new Map(meta.porConjunto.map((r) => [String(r.adset_id), stats(r)]));
  const campStats = new Map(meta.porCampana.map((r) => [String(r.campaign_id), stats(r)]));

  const out = { ad: new Map<string, Outcomes>(), adset: new Map<string, Outcomes>(), campaign: new Map<string, Outcomes>() };
  const leadsByAd = new Map<string, string[]>();
  const adDay = new Map<string, Map<string, { optins: number; calificados: number }>>();
  const sinCruzar = { ...emptyOutcomes(), motivos: { sin_datos: 0, no_encontrado: 0, ambiguo: 0 }, lead_ids: [] as string[], otra_cuenta: 0 };
  const leadInfo: Record<string, unknown> = {};
  const cruzados: string[] = [];

  for (const l of leads) {
    const o: Outcomes = {
      optins: 1,
      calificados: l.califica ? 1 : 0,
      grupo: l.toco_grupo ? 1 : 0,
      agendas: l.agendo || l.sales_calls.length ? 1 : 0,
      ventas: l.sales_calls.some((c) => c.result === 'cerro') ? 1 : 0,
    };
    leadInfo[l.id] = { nombre: l.full_name, fecha: l.optin_at, inversion: l.inversion_meta, stage: l.stage, califica: Boolean(l.califica), compro: o.ventas === 1 };
    const m = match(l.tracking);
    if (!m.ad) {
      (Object.keys(o) as (keyof Outcomes)[]).forEach((k) => (sinCruzar[k] += o[k]));
      sinCruzar.motivos[m.why!] += 1;
      sinCruzar.lead_ids.push(l.id);
      continue;
    }
    const add = (map: Map<string, Outcomes>, key: string) => {
      const cur = map.get(key) ?? emptyOutcomes();
      (Object.keys(o) as (keyof Outcomes)[]).forEach((k) => (cur[k] += o[k]));
      map.set(key, cur);
    };
    add(out.ad, m.ad.id);
    add(out.adset, m.ad.adset_id);
    add(out.campaign, m.ad.campaign_id);
    const av = avatarOf(m.ad.campaign_id);
    if (cfg.activo && l.landing && (av === 'lite' || av === 'os') && av !== l.landing) cruzados.push(l.id);
    leadsByAd.set(m.ad.id, [...(leadsByAd.get(m.ad.id) ?? []), l.id]);
    const day = arDay(l.optin_at);
    const days = adDay.get(m.ad.id) ?? new Map();
    const cur = days.get(day) ?? { optins: 0, calificados: 0 };
    cur.optins += 1;
    cur.calificados += o.calificados;
    days.set(day, cur);
    adDay.set(m.ad.id, days);
  }

  const zero: Stats = { spend: 0, impressions: 0, reach: 0, frequency: null, clicks: 0, lpv: 0 };
  const adSeries = new Map<string, Record<string, unknown>[]>();
  for (const r of meta.anuncioDia) {
    const id = String(r.ad_id);
    const day = String(r.date_start);
    const lo = adDay.get(id)?.get(day);
    adSeries.set(id, [...(adSeries.get(id) ?? []), { dia: day, ...stats(r), optins: lo?.optins ?? 0, calificados: lo?.calificados ?? 0 }]);
  }

  const campSeries = new Map<string, Record<string, unknown>[]>();
  for (const r of meta.campanaDia ?? []) {
    const id = String(r.campaign_id);
    campSeries.set(id, [...(campSeries.get(id) ?? []), { dia: String(r.date_start), ...stats(r) }]);
  }
  const campaigns = meta.campaigns.map((c) => ({
    id: String(c.id), nombre: String(c.name ?? ''), cuenta: String(c._cuenta ?? ''), entrega: entrega(c.effective_status), estado: String(c.effective_status ?? ''),
    presupuesto_diario: c.daily_budget ? num(c.daily_budget) / 100 : null,
    avatar: avatarOf(String(c.id)), avatar_fuente: avatarSource(String(c.id)),
    ...(campStats.get(String(c.id)) ?? zero), ...(out.campaign.get(String(c.id)) ?? emptyOutcomes()),
    serie_dia: (campSeries.get(String(c.id)) ?? []).sort((x, y) => String(x.dia).localeCompare(String(y.dia))),
  }));
  const adsets = meta.adsets.map((a) => ({
    id: String(a.id), nombre: String(a.name ?? ''), cuenta: String(a._cuenta ?? ''), campaign_id: String(a.campaign_id ?? ''), entrega: entrega(a.effective_status), estado: String(a.effective_status ?? ''),
    presupuesto_diario: a.daily_budget ? num(a.daily_budget) / 100 : null, avatar: avatarOf(String(a.campaign_id ?? '')),
    ...(adsetStats.get(String(a.id)) ?? zero), ...(out.adset.get(String(a.id)) ?? emptyOutcomes()),
  }));
  const ads = meta.ads.map((a) => ({
    id: String(a.id), nombre: String(a.name ?? ''), cuenta: String(a._cuenta ?? ''), adset_id: String(a.adset_id ?? ''), campaign_id: String(a.campaign_id ?? ''),
    entrega: entrega(a.effective_status), estado: String(a.effective_status ?? ''), presupuesto_diario: null, avatar: avatarOf(String(a.campaign_id ?? '')),
    ...(adStats.get(String(a.id)) ?? zero), ...(out.ad.get(String(a.id)) ?? emptyOutcomes()),
    lead_ids: leadsByAd.get(String(a.id)) ?? [],
    serie: (adSeries.get(String(a.id)) ?? []).sort((x, y) => String(x.dia).localeCompare(String(y.dia))),
  }));

  // Los estados se cuentan solo en campañas activas: las pausadas arrastran anuncios viejos rechazados o con problemas.
  const liveCampaigns = new Set(campaigns.filter((c) => c.entrega === 'Activo').map((c) => c.id));
  const live = ads.filter((a) => liveCampaigns.has(a.campaign_id));
  const count = (rows: { entrega: string }[], e: string) => rows.filter((r) => r.entrega === e).length;
  const totalOutcomes = leads.length;

  // Campañas con gasto y sin avatar (en ciclos con avatares): se avisan arriba del tablero.
  // Incluye campañas que ya no figuran en /campaigns pero tuvieron gasto en el rango.
  const sinAvatar = cfg.activo
    ? meta.porCampana
        .map((r) => ({ id: String(r.campaign_id), nombre: campName.get(String(r.campaign_id)) ?? '', spend: num(r.spend) }))
        .filter((c) => c.spend > 0 && !avatarOf(c.id))
    : [];
  return {
    avatares: cfg.activo ? { activo: true, sin_avatar: sinAvatar, cruzados } : null,
    total: {
      ...(meta.total[0] ? stats(meta.total[0]) : zero),
      optins: totalOutcomes,
      calificados: leads.filter((l) => l.califica).length,
      grupo: leads.filter((l) => l.toco_grupo).length,
    },
    por_dia: meta.porDia.map((r) => {
      const dia = String(r.date_start);
      const del = leads.filter((l) => arDay(l.optin_at) === dia);
      return { dia, ...stats(r), optins: del.length, calificados: del.filter((l) => l.califica).length };
    }).sort((a, b) => a.dia.localeCompare(b.dia)),
    estados: { activos: count(live, 'Activo'), en_revision: count(live, 'En revisión'), rechazados: count(live, 'Rechazado'), con_problemas: count(live, 'Con problemas') },
    campanas: campaigns,
    conjuntos: adsets,
    anuncios: ads,
    sin_cruzar: sinCruzar,
    leads: leadInfo,
  };
}

async function loadCreatives(account: string) {
  const rows = await graphAll(`act_${account}/ads`, {
    fields: 'id,name,campaign{name},adset{name},creative.thumbnail_width(640).thumbnail_height(640){id,thumbnail_url,image_url,video_id,object_type}',
    limit: '25',
  });
  return rows.map((r) => {
    const c = (r.creative ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id), nombre: String(r.name ?? ''),
      campana: String((r.campaign as { name?: string } | undefined)?.name ?? ''), conjunto: String((r.adset as { name?: string } | undefined)?.name ?? ''),
      miniatura: (c.thumbnail_url as string) ?? null, imagen: (c.image_url as string) ?? null,
      video_id: (c.video_id as string) ?? null, tipo: (c.object_type as string) ?? null,
    };
  });
}

// ---------- Handler ----------

const isDay = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // Solo superadmin: JWT válido + perfil superadmin activo.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return json({ error: 'No autenticado' }, 401);
  const { data: me } = await db.from('profiles').select('role, active, must_change_password').eq('id', caller.user.id).single();
  if (!me || me.role !== 'superadmin' || !me.active || me.must_change_password) return json({ error: 'Sin permisos' }, 403);

  const { cuentas, usdc } = await withUsdc(db, await loadAccounts(db));
  const falta = [!TOKEN && 'META_ACCESS_TOKEN', !cuentas.length && 'META_AD_ACCOUNT_ID'].filter(Boolean);
  if (falta.length) return json({ ok: false, falta });

  const body = await req.json().catch(() => ({}));
  const refresh = body.refresh === true;
  const todas = body.cuenta === undefined || body.cuenta === null || body.cuenta === '' || body.cuenta === 'todas';
  const pick = todas ? cuentas[0] : cuentas.find((c) => c.id === String(body.cuenta));
  if (!pick) return json({ error: 'Cuenta desconocida' }, 400);
  const principal = pick.id === cuentas[0].id;
  const lista = cuentas.map((c) => ({ id: c.id, nombre: c.nombre, moneda: c.moneda, cotizacion: c.cotizacion }));
  const errorOf = (c: Cuenta, reason: unknown) => ({ id: c.id, nombre: c.nombre, error: redact(String((reason as Error)?.message ?? 'Error desconocido')) });
  try {
    if (body.action === 'creativos') {
      const sel = todas ? cuentas : [pick];
      const res = await Promise.allSettled(sel.map((c) => cached(db, c.id, 'creativos', '2000-01-01', '2000-01-01', refresh, () => loadCreatives(c.id))));
      const ok = res.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      if (!ok.length) throw (res[0] as PromiseRejectedResult).reason;
      return json({ ok: true, cuenta: todas ? 'todas' : pick.id, cache: ok.every((x) => x.cache), actualizado: ok[0].fetched_at, creativos: ok.flatMap((x) => x.data) });
    }
    if (body.action === 'insights') {
      if (!isDay(body.since) || !isDay(body.until) || typeof body.launch !== 'string') return json({ error: 'Faltan launch, since o until (YYYY-MM-DD)' }, 400);
      if (todas) {
        // Todas las cuentas juntas, en dólares. Cuentan todos los registros de pauta.
        const [res, leads, cfg] = await Promise.all([
          Promise.allSettled(cuentas.map((c) => metaOf(db, c.id, body.since, body.until, refresh))),
          pautaLeads(db, body.launch, body.since, body.until),
          avatarConfig(db, body.launch),
        ]);
        const ok: MetaRaw[] = [];
        const fallidas: ReturnType<typeof errorOf>[] = [];
        cuentas.forEach((c, i) => {
          const x = res[i];
          if (x.status === 'fulfilled') ok.push(toUsd(i === 0 ? x.value.data : trimRaw(x.value.data), c));
          else fallidas.push(errorOf(c, x.reason));
        });
        if (!ok.length) throw (res[0] as PromiseRejectedResult).reason;
        const done = res.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
        const inRange = leads.filter((l) => { const d = arDay(l.optin_at); return d >= body.since && d <= body.until; });
        return json({
          ok: true, cuenta: 'todas', moneda: 'USD', cotizacion: 1, principal: false, cuentas: lista, cuentas_con_error: fallidas, usdc,
          desde: body.since, hasta: body.until, cache: done.every((x) => x.cache), actualizado: done.map((x) => x.fetched_at).sort()[0],
          ...buildInsights(mergeRaw(ok), inRange, cfg),
        });
      }
      const otras = cuentas.filter((c) => c.id !== pick.id);
      const [r, leads, cfg, rest] = await Promise.all([
        metaOf(db, pick.id, body.since, body.until, refresh),
        pautaLeads(db, body.launch, body.since, body.until),
        avatarConfig(db, body.launch),
        // Las otras cuentas solo sirven para saber qué registros son de ellas. Si una falla, se avisa.
        Promise.allSettled(otras.map((c) => metaOf(db, c.id, body.since, body.until, false))),
      ]);
      const own = toUsd(principal ? r.data : trimRaw(r.data), { ...pick, cotizacion: 1 });
      const othersOk = rest.flatMap((x) => (x.status === 'fulfilled' ? [x.value.data] : []));
      const fallidas = otras.flatMap((c, i) => {
        const x = rest[i];
        return x.status === 'rejected' ? [errorOf(c, x.reason)] : [];
      });
      const inRange = leads.filter((l) => { const d = arDay(l.optin_at); return d >= body.since && d <= body.until; });
      const ajenos = otherAccountLeads(own, othersOk, inRange);
      const built = buildInsights(own, inRange.filter((l) => !ajenos.has(l.id)), cfg);
      built.sin_cruzar.otra_cuenta = ajenos.size;
      return json({
        ok: true, cuenta: pick.id, moneda: pick.moneda, cotizacion: pick.cotizacion, principal, cuentas: lista, cuentas_con_error: fallidas, usdc,
        desde: body.since, hasta: body.until, cache: r.cache, actualizado: r.fetched_at, ...built,
      });
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    const msg = redact((e as Error).message);
    console.error('meta-ads:', msg);
    return json({ ok: false, error: msg }, e instanceof MetaError ? 502 : 500);
  }
});
