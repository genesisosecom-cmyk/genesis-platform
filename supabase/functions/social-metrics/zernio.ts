// Lectura de Zernio (API v2). Solo GET: esta función no publica, no programa y no borra nada.
// Va aparte de index.ts para poder probarla sin Supabase ni red.
const BASE = 'https://api.zernio.com/v2';
export const DIAS_HISTORIA = 365;   // lo que Zernio guarda hacia atrás
const DIAS_DETALLE = 90;            // tope de «recibido por día» (92) y de insights de YouTube
const REDES = ['instagram', 'youtube'];

type Fila = Record<string, unknown>;
export class ZernioError extends Error {
  constructor(message: string, readonly codigo = '') { super(message); }
}

/** Un número, o null si la red no lo da. Nunca 0 por defecto. */
export const dato = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const entero = (v: unknown) => { const n = dato(v); return n === null ? null : Math.round(n); };
const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
const https = (v: unknown) => { const t = texto(v); return t && /^https:\/\//.test(t) ? t : null; };
export const diaUTC = (d: Date) => d.toISOString().slice(0, 10);
const restar = (d: Date, n: number) => new Date(d.getTime() - n * 86_400_000);

export function mensaje(status: number, codigo: string): string {
  if (status === 401) return 'Zernio no aceptó la clave. Revisá ZERNIO_API_KEY en los secretos de Supabase.';
  if (status === 402) return 'El plan de Zernio no incluye las métricas, o tiene un pago pendiente.';
  if (status === 403) return 'La clave de Zernio no tiene permiso para leer métricas.';
  if (status === 429) return 'Zernio pidió esperar un poco. Se vuelve a intentar en la próxima actualización.';
  return `Zernio respondió con un error (${status}${codigo ? `, ${codigo}` : ''}).`;
}

export function cliente(clave: string, pedir: typeof fetch = fetch, esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  async function get(ruta: string, q: Record<string, string>): Promise<{ data: Fila[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } }> {
    for (let intento = 0; ; intento++) {
      let res: Response;
      try {
        res = await pedir(`${BASE}${ruta}?${new URLSearchParams(q)}`, { headers: { Authorization: `Bearer ${clave}` } });
      } catch {
        if (intento < 2) { await esperar(1000 * (intento + 1)); continue; }
        throw new ZernioError('No se pudo conectar con Zernio.');
      }
      if ((res.status === 429 || res.status === 503) && intento < 2) {
        await esperar(Math.min(Number(res.headers.get('Retry-After')) || 2 * (intento + 1), 20) * 1000);
        continue;
      }
      const cuerpo = await res.json().catch(() => null);
      if (!res.ok) {
        const codigo = String(cuerpo?.error?.code ?? '');
        throw new ZernioError(mensaje(res.status, codigo), codigo || String(res.status));
      }
      if (!Array.isArray(cuerpo?.data)) throw new ZernioError('Zernio devolvió algo que no se pudo leer.');
      return cuerpo;
    }
  }
  /** Todas las páginas. Si hay más de las que se leen, avisa en vez de cortar en silencio. */
  async function todas(ruta: string, q: Record<string, string>) {
    const filas: Fila[] = [];
    let cursor: string | null = null;
    for (let pagina = 0; pagina < 40; pagina++) {
      const r = await get(ruta, { ...q, limit: '100', ...(cursor ? { cursor } : {}) });
      filas.push(...r.data);
      cursor = r.pagination?.hasMore ? r.pagination.nextCursor ?? null : null;
      if (!cursor) return filas;
    }
    throw new ZernioError('Hay más publicaciones de las que se pueden leer de una vez.');
  }

  return {
    async cuentas() {
      const filas = await todas('/accounts', { platform: REDES.join(',') });
      return filas.filter((c) => REDES.includes(String(c.platform))).map((c) => ({
        id: String(c.id), platform: String(c.platform), username: String(c.username ?? '').replace(/^@/, ''), display_name: texto(c.displayName),
        picture_url: https(c.profilePicture), profile_url: https(c.profileUrl),
        needs_reconnection: c.needsReconnection === true || c.isActive === false || c.status === 'disconnected',
        followers: entero(c.followersCount), connected_at: texto(c.createdAt),
      }));
    },
    async publicaciones(cuentas: string[], hoy = new Date()) {
      const filas = await todas('/metrics/posts', { accountId: cuentas.join(','), fromDate: diaUTC(restar(hoy, DIAS_HISTORIA)), toDate: diaUTC(hoy), include: 'post', sort: 'published-desc' });
      return filas.filter((f) => f.isAd !== true).map(publicacion).filter((p) => p !== null);
    },
    /** Totales por día: seguidores y lo que recibió cada cuenta ese día. */
    async dias(cuentas: string[], hoy = new Date()) {
      const filas = await todas('/metrics/accounts', { accountId: cuentas.join(','), fromDate: diaUTC(restar(hoy, DIAS_DETALLE)), toDate: diaUTC(hoy), granularity: 'day', attribution: 'received', groupBy: 'account', metrics: 'followers,views,reach,likes,comments,shares,saves' });
      return filas.filter((f) => f.accountId && f.date).map((f) => {
        const m = (f.metrics ?? {}) as Fila;
        return { account_id: String(f.accountId), day: String(f.date).slice(0, 10), followers: entero(m.followers), views: entero(m.views), reach: entero(m.reach), likes: entero(m.likes), comments: entero(m.comments), shares: entero(m.shares), saves: entero(m.saves) };
      });
    },
    /** Tiempo de reproducción y suscriptores del canal, por día. YouTube los da con 2 o 3 días de demora. */
    async canal(cuenta: string, hoy = new Date()) {
      // Sin `limit`: en esta ruta Zernio solo lo acepta para Search Console y con YouTube responde 400.
      // Termina hace 3 días: el tope es de 89 días, y los últimos 3 YouTube todavía no los cerró y vendrían en 0.
      const { data: filas } = await get('/metrics/insights', { accountId: cuenta, fromDate: diaUTC(restar(hoy, DIAS_DETALLE)), toDate: diaUTC(restar(hoy, 3)), granularity: 'day', metrics: 'estimatedMinutesWatched,subscribersGained,subscribersLost' });
      return filas.filter((f) => f.date).map((f) => {
        const m = (f.metrics ?? {}) as Fila;
        return { account_id: cuenta, day: String(f.date).slice(0, 10), watch_minutes: dato(m.estimatedMinutesWatched), subs_gained: entero(m.subscribersGained), subs_lost: entero(m.subscribersLost) };
      });
    },
  };
}

export function publicacion(f: Fila) {
  const m = (f.metrics ?? {}) as Fila;
  const post = (f.post ?? {}) as Fila;
  const codigo = texto(f.platformPostId) ?? texto(f.externalPostId) ?? texto(f.postId);
  if (!codigo || !f.accountId) return null;
  const yt = f.platform === 'youtube';
  // Lo que YouTube no da llega vacío; si llegara un 0, tampoco es un dato (la documentación dice que no lo informa).
  const no = (v: number | null) => (yt ? null : v);
  return {
    id: `${f.platform}:${codigo}`, account_id: String(f.accountId), platform: String(f.platform), url: https(f.platformPostUrl),
    body: (texto(post.content) ?? '').slice(0, 2000), thumbnail_url: https(post.thumbnailUrl), media_type: texto(post.mediaType), duration_s: entero(post.videoDurationSeconds), published_at: texto(f.publishedAt),
    views: entero(m.views), reach: no(entero(m.reach)), impressions: no(entero(m.impressions)), likes: entero(m.likes), comments: entero(m.comments), shares: no(entero(m.shares)), saves: no(entero(m.saves)), follows: no(entero(m.follows)),
    engagement_rate: dato(m.engagementRate), avg_watch_ms: entero(m.averageWatchTime), total_watch_ms: entero(m.totalWatchTime), skip_rate: dato(m.skipRate),
    sync_status: texto(f.syncStatus) ?? 'pending', metrics_at: texto(f.lastSyncedAt),
  };
}
