// El tracker del Test Builder: suma los números por conjunto, da el veredicto con las reglas
// de la Fábrica (1 CPA de equilibrio por día durante 4 días) y marca los KPIs de Argentina.
// Fuente: cerebro de Genesis, fabrica-de-creativos/07 (secciones 7 y 8) y el contraste del 17/12.
// El tracker solo propone: el alumno confirma ganador o no ganador, y apaga o escala.

export type DayRow = {
  set_code: string; ad_code: string; ad_name: string; day: string;
  spend_usd: number; sales: number; revenue: number; impressions: number; reach: number;
  link_clicks: number; views_3s: number; thruplays: number; visits: number; carts: number; checkouts: number;
  ad_active: boolean | null;
};
export type SetRow = {
  code: string; concept: string; name: string; launched_on: string | null; active: boolean;
  daily_budget_usd: number | null; confirmed: 'ganador' | 'no_ganador' | null; notes: string;
  meta_adset_id?: string | null;
};

export type Verdict =
  | 'escalar' | 'apagar' | 'ganador' | 'aprendiendo' | 'sin_datos'
  | 'ganador_apagado' | 'perdedor' | 'inconcluso';

export const VERDICT: Record<Verdict, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  escalar: { label: 'Escalar +20 %', tone: 'ok' },
  apagar: { label: 'Apagar', tone: 'bad' },
  ganador: { label: 'Ganador, se mantiene', tone: 'ok' },
  aprendiendo: { label: 'Aprendiendo, no se toca', tone: 'muted' },
  sin_datos: { label: 'Sin datos', tone: 'muted' },
  ganador_apagado: { label: 'Ganador apagado', tone: 'warn' },
  perdedor: { label: 'Perdedor', tone: 'muted' },
  inconcluso: { label: 'Inconcluso', tone: 'muted' },
};

/** Los KPIs de referencia de Argentina (video del 4/12) y la alerta de frecuencia del tracker de Manu. */
export const KPI = {
  hook: { min: 0.3, label: 'Hook rate', fmt: 'pct' },
  cpc: { max: 0.5, label: 'CPC saliente', fmt: 'usd' },
  costPerVisit: { max: 0.7, label: 'Costo por visita', fmt: 'usd' },
  effectiveTraffic: { min: 0.8, label: 'Tráfico efectivo', fmt: 'pct' },
  cartRate: { min: 0.1, label: 'Agregar al carrito', fmt: 'pct' },
  checkoutRate: { min: 0.5, label: 'Inicio de pago', fmt: 'pct' },
  purchaseRate: { min: 0.3, label: 'Compra', fmt: 'pct' },
  frequency: { max: 2.5, label: 'Frecuencia', fmt: 'num' },
} as const;
export type KpiKey = keyof typeof KPI;

export type Metrics = {
  spend: number; sales: number; revenue: number; impressions: number; reach: number;
  cpa: number | null; roas: number | null; cpm: number | null; frequency: number | null;
  hook: number | null; hold: number | null; ctr: number | null; cpc: number | null;
  visits: number; costPerVisit: number | null; effectiveTraffic: number | null;
  cartRate: number | null; checkoutRate: number | null; purchaseRate: number | null;
};

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function metrics(rows: DayRow[]): Metrics {
  const t = rows.reduce(
    (a, r) => {
      a.spend += Number(r.spend_usd) || 0; a.sales += r.sales; a.revenue += Number(r.revenue) || 0;
      a.impressions += r.impressions; a.reach += r.reach; a.clicks += r.link_clicks; a.v3 += r.views_3s;
      a.thru += r.thruplays; a.visits += r.visits; a.carts += r.carts; a.checkouts += r.checkouts;
      return a;
    },
    { spend: 0, sales: 0, revenue: 0, impressions: 0, reach: 0, clicks: 0, v3: 0, thru: 0, visits: 0, carts: 0, checkouts: 0 },
  );
  return {
    spend: t.spend, sales: t.sales, revenue: t.revenue, impressions: t.impressions, reach: t.reach,
    cpa: div(t.spend, t.sales), roas: div(t.revenue, t.spend), cpm: t.impressions ? (t.spend * 1000) / t.impressions : null,
    // El alcance no se suma entre días: con varios días la frecuencia sale aproximada.
    frequency: div(t.impressions, t.reach), hook: div(t.v3, t.impressions), hold: div(t.thru, t.impressions),
    ctr: div(t.clicks, t.impressions), cpc: div(t.spend, t.clicks), visits: t.visits, costPerVisit: div(t.spend, t.visits),
    effectiveTraffic: div(t.visits, t.clicks), cartRate: div(t.carts, t.visits), checkoutRate: div(t.checkouts, t.carts),
    purchaseRate: div(t.sales, t.checkouts),
  };
}

/** Qué KPIs están fuera de la referencia (solo los que tienen dato). */
export function kpiFlags(m: Metrics) {
  const out: { key: KpiKey; value: number }[] = [];
  for (const key of Object.keys(KPI) as KpiKey[]) {
    const v = m[key];
    if (v == null) continue;
    const k = KPI[key] as { min?: number; max?: number };
    if ((k.min != null && v < k.min) || (k.max != null && v > k.max)) out.push({ key, value: v });
  }
  return out;
}

/** Qué iterar, según dónde se corta el embudo del anuncio (solo con las referencias que da el método). */
export function iterateHint(m: Metrics): string | null {
  if (m.hook != null && m.hook < KPI.hook.min) return 'Hook bajo: iterar el hook';
  if (m.cpc != null && m.cpc > KPI.cpc.max) return 'Hook bien y clics caros: mirar hold y CTR para elegir entre iterar el cuerpo o el cierre y la oferta';
  if (m.cartRate != null && m.cartRate < KPI.cartRate.min) return 'Clics bien y pocos carritos: revisar la página';
  return null;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export type SetResult = {
  set: SetRow;
  /** Números de la ventana elegida (solo para mostrar). */
  metrics: Metrics;
  /** Números de toda la vida del conjunto (con estos se decide). */
  total: Metrics;
  last7: Metrics; day: number; verdict: Verdict; reason: string;
  alerts: string[]; ads: { code: string; name: string; metrics: Metrics; winner: boolean; hint: string | null }[];
};

/** Filas que cuentan para el conjunto: las de cada anuncio y, en los días sin anuncios, la del conjunto. */
function setBase(rows: DayRow[], code: string) {
  const setRows = rows.filter((r) => r.set_code === code);
  const adDays = new Set(setRows.filter((r) => r.ad_code).map((r) => r.day));
  return setRows.filter((r) => (r.ad_code ? true : !adDays.has(r.day)));
}

/**
 * Veredicto de un conjunto con las reglas del modelo nuevo (nombre con el concepto, CJ01 | P1A1O1 | fecha).
 * be = CPA de equilibrio en dólares. Decide siempre con toda la vida del conjunto; `from` solo
 * recorta lo que se muestra.
 */
export function judgeSet(set: SetRow, rows: DayRow[], be: number, today: string, from?: string): SetResult {
  const base = setBase(rows, set.code);
  const adRows = base.filter((r) => r.ad_code);
  const shown = from ? base.filter((r) => r.day >= from) : base;
  const m = metrics(base);
  const days = [...new Set(base.map((r) => r.day))].sort();
  const start = set.launched_on ?? days[0] ?? today;
  const lastDay = days.at(-1) ?? today;
  const day = Math.max(1, dayDiff(start, lastDay > today ? today : lastDay) + 1);
  const weekFrom = new Date(Date.parse(today) - 6 * 86_400_000).toISOString().slice(0, 10);
  const last7 = metrics(base.filter((r) => r.day >= weekFrom));
  const cpa = m.cpa;
  const okCpa = cpa != null && cpa <= be;
  const alerts: string[] = [];
  let verdict: Verdict, reason: string;

  if (!base.length) { verdict = 'sin_datos'; reason = 'Todavía no hay números cargados.'; }
  else if (!set.active) {
    if (okCpa) { verdict = 'ganador_apagado'; reason = 'Está apagado con CPA debajo del equilibrio: ¿vale la pena volver a prenderlo o iterarlo?'; }
    else if (day < 4 || m.spend < 4 * be) { verdict = 'inconcluso'; reason = 'Se apagó antes de poder decidir.'; }
    else { verdict = 'perdedor'; reason = m.sales ? 'Terminó con CPA arriba del equilibrio.' : 'Terminó sin ventas.'; }
  } else if (m.sales >= 5 && okCpa) {
    verdict = 'escalar'; reason = `Ganador temprano: ${m.sales} ventas con CPA debajo del equilibrio. Propongo subir el presupuesto 20 %.`;
  } else if (day <= 3) {
    verdict = 'aprendiendo'; reason = `Día ${day} de 4: no se toca.`;
  } else if (m.spend < 4 * be) {
    // "Se espera al gasto": sin sus 4 CPA de equilibrio gastados, sigue aprendiendo.
    verdict = 'aprendiendo'; reason = `Gastó USD ${m.spend.toFixed(0)} de los USD ${(4 * be).toFixed(0)} que necesita para decidir.`;
  } else if (!m.sales || !okCpa) {
    verdict = 'apagar'; reason = m.sales ? 'No ganador: CPA arriba del equilibrio. Propongo apagarlo.' : 'No ganador: sin ventas. Propongo apagarlo.';
  } else if (!last7.sales || (last7.cpa != null && last7.cpa <= be)) {
    verdict = 'escalar'; reason = 'Ganador: CPA debajo del equilibrio y la última semana también. Propongo subir el presupuesto 20 %.';
  } else {
    verdict = 'ganador'; reason = 'Ganador, pero la última semana viene arriba del equilibrio: se mantiene sin escalar.';
  }

  // Anuncios (con la ventana elegida)
  const byAd = new Map<string, DayRow[]>();
  for (const r of shown.filter((x) => x.ad_code)) byAd.set(r.ad_code, [...(byAd.get(r.ad_code) ?? []), r]);
  const ads = [...byAd.entries()].map(([code, rs]) => {
    const am = metrics(rs);
    return { code, name: rs.find((r) => r.ad_name)?.ad_name ?? code, metrics: am, winner: am.spend >= 200 && am.cpa != null && am.cpa <= be, hint: iterateHint(am) };
  }).sort((a, b) => b.metrics.spend - a.metrics.spend);

  if (m.frequency != null && m.frequency > KPI.frequency.max) alerts.push(`Frecuencia ${m.frequency.toFixed(1)}: arriba de 2,5.`);
  // El 80 % se mira con toda la vida del conjunto
  const life = new Map<string, number>();
  for (const r of adRows) life.set(r.ad_code, (life.get(r.ad_code) ?? 0) + (Number(r.spend_usd) || 0));
  const top = [...life.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top && m.spend > 0 && top[1] / m.spend > 0.8 && !okCpa && m.spend >= be) {
    alerts.push(`${top[0]} se lleva el ${Math.round((top[1] / m.spend) * 100)} % del gasto con el conjunto en pérdida: apagar ese anuncio.`);
  }
  if (set.active && adRows.length) {
    const lastDay = [...new Set(adRows.map((r) => r.day))].sort().at(-1);
    const on = new Set(adRows.filter((r) => r.day === lastDay && r.ad_active !== false).map((r) => r.ad_code));
    if (on.size < 6) alerts.push(`Tiene ${on.size} anuncios prendidos: el framework pide 6 por conjunto.`);
  }
  return { set, metrics: from ? metrics(shown) : m, total: m, last7, day, verdict, reason, alerts, ads };
}

const ORDER: Verdict[] = ['escalar', 'apagar', 'ganador', 'aprendiendo', 'sin_datos', 'ganador_apagado', 'perdedor', 'inconcluso'];

export function judgeAll(sets: SetRow[], rows: DayRow[], be: number, today: string, from?: string) {
  const results = sets.map((s) => judgeSet(s, rows, be, today, from))
    .sort((a, b) => Number(b.set.active) - Number(a.set.active) || ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || b.metrics.spend - a.metrics.spend);
  const total = results.reduce((a, r) => a + r.metrics.spend, 0);
  const lost = results.filter((r) => ['apagar', 'perdedor'].includes(r.verdict) || r.set.confirmed === 'no_ganador').reduce((a, r) => a + r.metrics.spend, 0);
  const judged = results.filter((r) => r.set.confirmed || ['escalar', 'ganador', 'ganador_apagado', 'apagar', 'perdedor'].includes(r.verdict));
  const wins = judged.filter((r) => (r.set.confirmed ? r.set.confirmed === 'ganador' : ['escalar', 'ganador', 'ganador_apagado'].includes(r.verdict))).length;
  return {
    results,
    summary: {
      gasto_total_usd: Math.round(total * 100) / 100,
      gasto_en_no_ganadores_usd: Math.round(lost * 100) / 100,
      prendidos: results.filter((r) => r.set.active).length,
      a_escalar: results.filter((r) => r.verdict === 'escalar').map((r) => r.set.code),
      a_apagar: results.filter((r) => r.verdict === 'apagar').map((r) => r.set.code),
      aprendiendo: results.filter((r) => r.verdict === 'aprendiendo').map((r) => r.set.code),
      tasa_de_acierto: judged.length ? Math.round((wins / judged.length) * 100) : null,
    },
  };
}

/** Lee el nombre de Genesis de un conjunto ("CJ01 | P1A1O1 | 17/12") o de un anuncio ("AD03 | CJ01 | Problema | AI drama"). */
export function parseName(name: string) {
  const parts = name.split('|').map((p) => p.trim());
  const set = parts.find((p) => /^CJ\d+$/i.test(p))?.toUpperCase() ?? null;
  const ad = parts.find((p) => /^AD\d+$/i.test(p))?.toUpperCase() ?? null;
  const concept = name.match(/P\d+A\d+(?:O\d+)?/i)?.[0].toUpperCase() ?? null;
  return { set, ad, concept, stage: ad ? parts[2] ?? null : null, format: ad ? parts[3] ?? null : null };
}

/** Junta filas repetidas (mismo conjunto, anuncio y día) sumando sus números, para no pisar ni fallar al guardar. */
export function mergeDayRows<T extends Omit<DayRow, 'ad_name' | 'ad_active'> & { ad_name?: string; ad_active?: boolean | null }>(rows: T[]): T[] {
  const NUM = ['spend_usd', 'sales', 'revenue', 'impressions', 'reach', 'link_clicks', 'views_3s', 'thruplays', 'visits', 'carts', 'checkouts'] as const;
  const out = new Map<string, T>();
  for (const r of rows) {
    const k = `${r.set_code}|${r.ad_code}|${r.day}`;
    const prev = out.get(k);
    if (!prev) { out.set(k, { ...r }); continue; }
    const next = { ...prev } as Record<string, unknown>;
    for (const f of NUM) next[f] = Math.round(((Number(prev[f]) || 0) + (Number(r[f]) || 0)) * 100) / 100;
    if (r.ad_active === true) next.ad_active = true;
    out.set(k, next as T);
  }
  return [...out.values()];
}
