// Lectura de Meta para las métricas del low ticket. Solo pedidos GET: esta función no puede crear, prender ni cambiar nada.
// El token nunca sale de acá: las direcciones de paginación lo llevan, así que no se devuelven ni se escriben en ningún lado.
type Fila = Record<string, unknown>;

/** Las campañas del low ticket se reconocen por el nombre. En la misma cuenta corren las de otros funnels. */
export const esLowTicket = (nombre: unknown) => /low\s*-?\s*ticket/i.test(String(nombre ?? ''));

export function lector(token: string, base: string) {
  const tapar = (t: string) => (token ? String(t ?? '').split(token).join('…') : String(t ?? '')).replace(/access_token=[^&\s"']+/gi, 'access_token=…');
  async function leer(ruta: string, params: Record<string, string>): Promise<Fila[]> {
    let url: string | null = `${base}/${ruta}?${new URLSearchParams({ ...params, access_token: token })}`;
    const filas: Fila[] = [];
    for (let i = 0; url && i < 40; i++) {
      let res: Response;
      try {
        res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
      } catch (e) {
        throw new Error(tapar(`No se pudo conectar con Meta: ${(e as Error).message}`));
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.error) throw new Error(tapar(`Meta respondió ${res.status}${body.error?.code ? ` (código ${body.error.code})` : ''}: ${body.error?.message ?? 'error desconocido'}`));
      filas.push(...(Array.isArray(body.data) ? body.data : [body]));
      url = body.paging?.next ?? null;
    }
    return filas;
  }
  return { leer, tapar };
}

const num = (v: unknown) => Number(v ?? 0) || 0;
const ent = (v: unknown) => Math.round(num(v));
/** Un valor de `actions` (o de cualquier lista de Meta con la misma forma). null si Meta no lo informó. */
const accion = (lista: unknown, ...tipos: string[]): number | null => {
  const l = Array.isArray(lista) ? (lista as { action_type?: string; value?: string }[]) : [];
  for (const t of tipos) {
    const a = l.find((x) => x.action_type === t);
    if (a) return num(a.value);
  }
  return null;
};
/** Las métricas de video vienen como [{ action_type: 'video_view', value }]. Un anuncio con imagen no las trae: queda en null. */
const video = (lista: unknown) => (Array.isArray(lista) ? ent((lista[0] as { value?: string } | undefined)?.value) : null);

export const CAMPOS = 'ad_id,spend,impressions,inline_link_clicks,actions,action_values,video_play_actions,video_thruplay_watched_actions,video_p25_watched_actions,video_p50_watched_actions,video_p75_watched_actions,video_p100_watched_actions';

/** Un anuncio en un día. Los nombres de las acciones son los que usa Meta en el Administrador de anuncios. */
export function dia(r: Fila) {
  const esVideo = Array.isArray(r.video_play_actions);
  return {
    ad_id: String(r.ad_id), dia: String(r.date_start),
    gasto: num(r.spend), impresiones: ent(r.impressions), clicks: ent(r.inline_link_clicks),
    visitas: ent(accion(r.actions, 'landing_page_view', 'omni_landing_page_view')),
    pagos_iniciados: ent(accion(r.actions, 'omni_initiated_checkout', 'initiate_checkout')),
    compras: ent(accion(r.actions, 'omni_purchase', 'purchase')),
    valor: num(accion(r.action_values, 'omni_purchase', 'purchase')),
    // 3 segundos: la acción video_view. Si hubo reproducciones y ninguna llegó a 3 segundos, es cero y no "sin dato".
    v3s: esVideo ? ent(accion(r.actions, 'video_view')) : null,
    thruplays: esVideo ? video(r.video_thruplay_watched_actions) ?? 0 : null,
    p25: esVideo ? video(r.video_p25_watched_actions) ?? 0 : null,
    p50: esVideo ? video(r.video_p50_watched_actions) ?? 0 : null,
    p75: esVideo ? video(r.video_p75_watched_actions) ?? 0 : null,
    p100: esVideo ? video(r.video_p100_watched_actions) ?? 0 : null,
  };
}

const DIA = 86_400_000;
/** Día de Argentina (UTC-3 todo el año), corrido n días. */
export const diaAr = (ahora: number, n = 0) => new Date(ahora - 3 * 3600_000 + n * DIA).toISOString().slice(0, 10);
export const VENTANAS = (ahora: number): [string, string, string][] => [
  ['hoy', diaAr(ahora), diaAr(ahora)],
  ['ayer', diaAr(ahora, -1), diaAr(ahora, -1)],
  ['7', diaAr(ahora, -6), diaAr(ahora)],
  ['30', diaAr(ahora, -29), diaAr(ahora)],
];

/** `cotizacion`: pesos por dólar (1 en una cuenta en dólares). La base guarda todo en dólares. */
export interface Cuenta { account_id: string; nombre: string; moneda: string; cotizacion: number }

/** Todo lo de una cuenta, listo para lt_guardar. `desde`: primer día a pedir (null: desde que se creó la primera campaña). */
export async function cuenta(leer: ReturnType<typeof lector>['leer'], c: Cuenta, desde: string | null, ahora = Date.now()) {
  const act = `act_${c.account_id}`;
  const [info] = await leer(act, { fields: 'currency,timezone_name' });
  if (info?.currency && info.currency !== c.moneda) throw new Error(`La cuenta ${c.nombre} está en ${info.currency} y acá figura en ${c.moneda}.`);
  const usd = (v: number) => v / c.cotizacion;
  const campanas = (await leer(`${act}/campaigns`, { fields: 'id,name,effective_status,created_time', limit: '500' })).filter((x) => esLowTicket(x.name));
  const vacio = { cuenta: c.account_id, cotizacion: c.cotizacion, desde: desde ?? diaAr(ahora), anuncios: [] as Fila[], dias: [] as Fila[], alcance: [] as Fila[] };
  if (!campanas.length) return vacio;

  const filtro = JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: campanas.map((x) => String(x.id)) }]);
  const primera = campanas.map((x) => diaAr(Date.parse(String(x.created_time)) || ahora)).sort()[0];
  const inicio = desde ?? primera;
  const hoy = diaAr(ahora);
  const rango = (since: string, until: string) => JSON.stringify({ since, until });

  const ads = await leer(`${act}/ads`, {
    fields: 'id,name,effective_status,created_time,adset{id,name,effective_status,daily_budget,start_time},campaign{id,name,effective_status},creative.thumbnail_width(160).thumbnail_height(160){thumbnail_url}',
    filtering: filtro, limit: '100',
  });
  const porDia = await leer(`${act}/insights`, { level: 'ad', fields: CAMPOS, time_range: rango(inicio, hoy), time_increment: '1', filtering: filtro, limit: '500' });
  // Alcance y frecuencia no se suman: se piden por nivel y por ventana.
  const niveles: [string, string, string][] = [['campana', 'campaign', 'campaign_id'], ['conjunto', 'adset', 'adset_id'], ['anuncio', 'ad', 'ad_id']];
  const alcance = (await Promise.all(VENTANAS(ahora).flatMap(([ventana, a, b]) => niveles.map(async ([nivel, level, campo]) =>
    (await leer(`${act}/insights`, { level, fields: `${campo},reach,frequency`, time_range: rango(a, b), filtering: filtro, limit: '500' }))
      .map((r) => ({ nivel, ref: String(r[campo]), ventana, alcance: ent(r.reach), frecuencia: num(r.frequency), hasta: b })))))).flat();

  const o = (v: unknown) => (v && typeof v === 'object' ? (v as Fila) : {});
  const anuncios = ads.map((a) => {
    const s = o(a.adset), k = o(a.campaign);
    return {
      ad_id: String(a.id), nombre: String(a.name ?? ''), estado: String(a.effective_status ?? ''), creado: a.created_time ?? null,
      adset_id: String(s.id ?? ''), adset: String(s.name ?? ''), adset_estado: String(s.effective_status ?? ''),
      adset_presupuesto: s.daily_budget ? usd(num(s.daily_budget) / 100) : null, adset_inicio: s.start_time ?? null,
      campaign_id: String(k.id ?? ''), campana: String(k.name ?? ''), campana_estado: String(k.effective_status ?? ''),
      miniatura: String(o(a.creative).thumbnail_url ?? '') || null,
    };
  });
  // Un anuncio borrado sigue en los números de Meta pero no en la lista: sin su nombre no se puede guardar.
  const listados = new Set(anuncios.map((a) => a.ad_id));
  const dias = porDia.map(dia).filter((d) => listados.has(d.ad_id)).map((d) => ({ ...d, gasto: usd(d.gasto), valor: usd(d.valor) }));
  return { cuenta: c.account_id, cotizacion: c.cotizacion, desde: inicio, anuncios, dias, alcance };
}
