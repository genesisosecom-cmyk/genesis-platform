// El video de la landing del low ticket en vTurb (misma API que vturb-sync, que mira los del webinar).
/** El reproductor que cargan las landings: public/lp/checkout-*.html. Si cambia el video, cambia acá. */
export const PLAYER = '6b3342192807ecf33bd3a5cd';
/** El día en que se publicó en la landing. */
const INICIO = '2026-12-29';
const TZ = 'America/Argentina/Buenos_Aires';
const n = (v: unknown) => Number(v ?? 0) || 0;

export async function videoDias(token: string, base: string, hoy: string, atras: string) {
  const pedir = async (metodo: string, ruta: string, body?: unknown) => {
    const r = await fetch(`${base}${ruta}`, {
      method: metodo, headers: { 'X-Api-Token': token, 'X-Api-Version': 'v1', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`vTurb respondió ${r.status} en ${ruta}`);
    return r.json();
  };
  const lista = (await pedir('GET', '/players/list')) as { id: string; duration?: number }[];
  const p = (Array.isArray(lista) ? lista : []).find((x) => x.id === PLAYER);
  if (!p) throw new Error('El video de la landing está en otra cuenta de vTurb: la clave cargada no lo ve.');
  const dur = Math.round(n(p.duration)) || null;
  const desde = atras > INICIO ? atras : INICIO;
  const filas = (await pedir('POST', '/sessions/stats_by_day', { player_id: PLAYER, start_date: `${desde} 00:00:00`, end_date: `${hoy} 23:59:59`, timezone: TZ, ...(dur ? { video_duration: dur } : {}) })) as Record<string, unknown>[];
  const out = [];
  for (const s of Array.isArray(filas) ? filas : []) {
    const d = String(s.date_key ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    let e: { average_watched_time?: number; grouped_timed?: { timed: number; total_users: number }[] } = {};
    if (n(s.total_started) && dur) e = await pedir('POST', '/times/user_engagement', { player_id: PLAYER, video_duration: dur, start_date: `${d} 00:00:00`, end_date: `${d} 23:59:59`, timezone: TZ });
    out.push({
      player_id: PLAYER, dia: d, duracion_seg: dur, vistas: n(s.total_viewed), plays: n(s.total_started), terminaron: n(s.total_finished), clicks: n(s.total_clicked),
      promedio_seg: e.average_watched_time ?? null, curva: e.grouped_timed ? e.grouped_timed.map((g) => [n(g.timed), n(g.total_users)]) : null,
    });
  }
  return out;
}
