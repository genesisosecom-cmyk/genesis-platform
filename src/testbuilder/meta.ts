// Meta del alumno, leído con su token desde la app de escritorio (el token no pasa por acá).
// Trae el estado de la cuenta y los números por anuncio y por día para el tracker.
import { listSteps, upsertTrackerDays, upsertTrackerSet } from './api';
import { desktopMeta } from './desktop';
import { parseName } from './tracker';

type Action = { action_type: string; value: string };
type Paged<T> = { data?: T[]; paging?: { cursors?: { after?: string }; next?: string } };

function meta() {
  const m = desktopMeta();
  if (!m) throw new Error('La conexión con Meta corre en la app de escritorio de Genesis. Abrí el campus desde la app.');
  return m;
}

async function account() {
  const st = await meta().status();
  if (!st.connected) throw new Error('Meta no está conectado. Está en Configuración, en el tutorial del token.');
  if (!st.adAccount) throw new Error('Falta elegir la cuenta publicitaria en Configuración.');
  return st.adAccount;
}

/** Todas las páginas de un listado de la Graph API (hasta un tope). */
async function all<T>(path: string, params: Record<string, unknown>, max = 5000): Promise<T[]> {
  const out: T[] = [];
  let after: string | undefined;
  for (let i = 0; i < 40 && out.length < max; i++) {
    const r = (await meta().get(path, { ...params, ...(after ? { after } : {}) })) as Paged<T>;
    out.push(...(r.data ?? []));
    after = r.paging?.next ? r.paging.cursors?.after : undefined;
    if (!after) break;
  }
  return out;
}

export async function metaAccounts() {
  return all<{ id: string; name: string; currency: string; account_status: number }>('me/adaccounts', { fields: 'id,name,currency,account_status', limit: 50 }, 200);
}

/** Estado de la cuenta: nombre, moneda, si está activa, píxeles y páginas que puede promocionar. */
export async function metaOverview() {
  const st = await meta().status();
  if (!st.connected) return { conectado: false };
  if (!st.adAccount) return { conectado: true, usuario: st.user?.name, cuenta: null, aviso: 'Falta elegir la cuenta publicitaria.' };
  const act = st.adAccount;
  const [acc, pixels, pages] = await Promise.all([
    meta().get(act, { fields: 'name,currency,account_status,disable_reason,spend_cap,amount_spent,timezone_name' }) as Promise<Record<string, unknown>>,
    all<{ id: string; name: string; last_fired_time?: string }>(`${act}/adspixels`, { fields: 'id,name,last_fired_time', limit: 25 }, 50).catch(() => []),
    all<{ id: string; name: string }>(`${act}/promote_pages`, { fields: 'id,name', limit: 50 }, 100).catch(() => []),
  ]);
  return {
    conectado: true, usuario: st.user?.name, cuenta: { id: act, nombre: acc.name, moneda: acc.currency, activa: acc.account_status === 1, zona_horaria: acc.timezone_name },
    pixeles: pixels.map((p) => ({ id: p.id, nombre: p.name, ultimo_evento: p.last_fired_time ?? null })),
    paginas: pages.map((p) => ({ id: p.id, nombre: p.name })),
  };
}

// Un mismo evento llega con varios nombres: se toma el primero que aparezca para no contar dos veces.
const PICK: Record<string, string[]> = {
  purchase: ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase'],
  cart: ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'],
  checkout: ['omni_initiated_checkout', 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'],
  visit: ['landing_page_view', 'omni_landing_page_view'],
  view3s: ['video_view'],
};
const pick = (list: Action[] | undefined, key: keyof typeof PICK) => {
  for (const t of PICK[key]) {
    const a = list?.find((x) => x.action_type === t);
    if (a) return Number(a.value) || 0;
  }
  return 0;
};

type InsightRow = {
  date_start: string; adset_name: string; adset_id: string; ad_name: string; ad_id: string; spend: string;
  impressions: string; reach: string; inline_link_clicks?: string; actions?: Action[]; action_values?: Action[];
  video_thruplay_watched_actions?: Action[];
};

/**
 * Trae de Meta los conjuntos con nombre de Genesis (CJ01 | P1A1O1 | fecha) y sus números por anuncio y por día,
 * y los guarda en el tracker. Montos en dólares: si la cuenta factura en otra moneda, se pasan con el dólar de la Oferta.
 */
export async function syncMetaToTracker(testId: string, days = 30) {
  const act = await account();
  const acc = (await meta().get(act, { fields: 'currency' })) as { currency?: string };
  const currency = acc.currency ?? 'USD';
  let rate = 1;
  if (currency !== 'USD') {
    const oferta = (await listSteps(testId)).find((s) => s.step === 'oferta');
    const dolar = Number((oferta?.output?.datos as { dolar?: unknown } | undefined)?.dolar);
    if (!Number.isFinite(dolar) || dolar <= 0) throw new Error(`Tu cuenta factura en ${currency}. Para pasar el gasto a dólares hace falta el dólar que usó la Oferta.`);
    rate = 1 / dolar;
  }
  const until = new Date();
  const since = new Date(until.getTime() - (Math.min(Math.max(days, 1), 90) - 1) * 86_400_000);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);

  const [rows, adsets, ads] = await Promise.all([
    all<InsightRow>(`${act}/insights`, {
      level: 'ad', time_increment: 1, time_range: { since: ymd(since), until: ymd(until) }, limit: 500,
      fields: 'date_start,adset_name,adset_id,ad_name,ad_id,spend,impressions,reach,inline_link_clicks,actions,action_values,video_thruplay_watched_actions',
    }),
    all<{ id: string; name: string; effective_status: string; start_time?: string; created_time?: string; daily_budget?: string }>(`${act}/adsets`, { fields: 'id,name,effective_status,start_time,created_time,daily_budget', limit: 200 }, 2000),
    all<{ id: string; name: string; effective_status: string }>(`${act}/ads`, { fields: 'id,name,effective_status', limit: 500 }, 5000),
  ]);

  const adActive = new Map(ads.map((a) => [a.id, a.effective_status === 'ACTIVE']));
  let skipped = 0;
  const seenSets = new Set<string>();
  for (const s of adsets) {
    const p = parseName(s.name);
    if (!p.set) continue;
    if (!rows.some((r) => r.adset_id === s.id) && s.effective_status !== 'ACTIVE') continue;
    seenSets.add(p.set);
    const budget = s.daily_budget ? (Number(s.daily_budget) / 100) * rate : null;
    await upsertTrackerSet(testId, {
      code: p.set, name: s.name.slice(0, 200), ...(p.concept ? { concept: p.concept } : {}),
      active: s.effective_status === 'ACTIVE', launched_on: (s.start_time ?? s.created_time ?? '').slice(0, 10) || null,
      daily_budget_usd: budget == null ? null : Math.round(budget * 100) / 100,
    });
  }
  const out = [];
  for (const r of rows) {
    const set = parseName(r.adset_name).set;
    if (!set || !seenSets.has(set)) { skipped++; continue; }
    const ad = parseName(r.ad_name).ad ?? `ID${r.ad_id.slice(-6)}`;
    out.push({
      set_code: set, ad_code: ad, ad_name: r.ad_name.slice(0, 200), day: r.date_start,
      spend_usd: Math.round(Number(r.spend) * rate * 100) / 100, sales: pick(r.actions, 'purchase'),
      revenue: Math.round(pick(r.action_values, 'purchase') * rate * 100) / 100, impressions: Number(r.impressions) || 0,
      reach: Number(r.reach) || 0, link_clicks: Number(r.inline_link_clicks) || 0, views_3s: pick(r.actions, 'view3s'),
      thruplays: Number(r.video_thruplay_watched_actions?.[0]?.value) || 0, visits: pick(r.actions, 'visit'),
      carts: pick(r.actions, 'cart'), checkouts: pick(r.actions, 'checkout'), ad_active: adActive.get(r.ad_id) ?? null,
    });
  }
  for (let i = 0; i < out.length; i += 300) await upsertTrackerDays(testId, out.slice(i, i + 300));
  return { conjuntos: seenSets.size, filas: out.length, sin_nombre_genesis: skipped, moneda: currency, desde: ymd(since), hasta: ymd(until) };
}
