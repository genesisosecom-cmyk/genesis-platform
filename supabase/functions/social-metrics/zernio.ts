// Lectura de Zernio (API v2). Solo GET: esta función no publica, no programa, no responde y no borra nada.
// Va aparte de index.ts para poder probarla sin Supabase ni red.
const BASE = 'https://api.zernio.com/v2';
export const DIAS_HISTORIA = 365;   // lo que Zernio guarda hacia atrás
const DIAS_DETALLE = 90;            // tope de «recibido por día» (92) y de insights de YouTube
const REDES = ['instagram', 'youtube'];

type Fila = Record<string, unknown>;
export class ZernioError extends Error {
  constructor(message: string, readonly codigo = '', readonly status = 0) { super(message); }
}

/** Un número, o null si la red no lo da. Nunca 0 por defecto. */
export const dato = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const entero = (v: unknown) => { const n = dato(v); return n === null ? null : Math.round(n); };
const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
const https = (v: unknown) => { const t = texto(v); return t && /^https:\/\//.test(t) ? t : null; };
export const diaUTC = (d: Date) => d.toISOString().slice(0, 10);
const restar = (d: Date, n: number) => new Date(d.getTime() - n * 86_400_000);

export function mensaje(status: number, codigo: string, que = 'métricas'): string {
  if (status === 401) return 'Zernio no aceptó la clave. Revisá ZERNIO_API_KEY en los secretos de Supabase.';
  if (/comments?_?-?(are_?)?disabled/i.test(codigo)) return 'Esta publicación tiene los comentarios desactivados.';
  if (status === 402) return `El plan de Zernio no incluye ${que}, o tiene un pago pendiente.`;
  if (status === 403) return `Zernio no tiene permiso para leer ${que}. Se arregla en Zernio: en la clave, o reconectando la cuenta con ese permiso.`;
  if (status === 429) return 'Zernio pidió esperar un poco. Se vuelve a intentar en la próxima actualización.';
  return `Zernio respondió con un error (${status}${codigo ? `, ${codigo}` : ''}).`;
}

export function cliente(clave: string, pedir: typeof fetch = fetch, esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  async function get(ruta: string, q: Record<string, string>, que?: string): Promise<{ data: Fila[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } }> {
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
        throw new ZernioError(mensaje(res.status, codigo, que), codigo || String(res.status), res.status);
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
    /**
     * El video y las fotos de una publicación, con sus links de este momento: los de Instagram vencen a los
     * pocos días y Zernio los renueva al leerlos, así que no se guardan. Vacío si la red no los entrega.
     */
    async medios(cuenta: string, codigo: string, publicada: string, hoy = new Date()) {
      const dia = new Date(publicada);
      const hasta = new Date(Math.min(restar(dia, -1).getTime(), hoy.getTime()));
      const filas = await todas('/metrics/posts', { accountId: cuenta, fromDate: diaUTC(restar(dia, 1)), toDate: diaUTC(hasta), include: 'post' });
      const f = filas.find((x) => x.isAd !== true && [x.platformPostId, x.externalPostId, x.postId].includes(codigo));
      return f ? medios((f.post ?? {}) as Fila) : [];
    },
    /** Comentarios de una publicación, o las respuestas de uno (`padre`). De a una página. */
    async comentarios(cuenta: string, codigo: string, { cursor, padre }: { cursor?: string | null; padre?: string | null } = {}) {
      const pedirlos = (p?: string | null) => get('/comments', { accountId: cuenta, postId: codigo, limit: '25', ...(p ? { parentCommentId: p } : {}), ...(cursor ? { cursor } : {}) }, 'los comentarios');
      let r: Awaited<ReturnType<typeof get>>;
      try { r = await pedirlos(padre); } catch (e) {
        // El id de Zernio es cuenta:publicación:comentario. Si no lo toma como padre, va el de la red.
        const red = padre?.split(':').at(-1);
        if (!(e instanceof ZernioError) || !red || red === padre || ![400, 404, 422].includes(e.status)) throw e;
        r = await pedirlos(decodeURIComponent(red));
      }
      return { comentarios: r.data.map(comentario).filter((c) => c !== null), cursor: r.pagination?.hasMore ? r.pagination.nextCursor ?? null : null };
    },
  };
}

/** Un archivo de imagen no sirve como video, aunque la red lo ponga en ese lugar cuando no entrega el video. */
const esImagen = (u: string) => /\.(jpe?g|png|webp|heic|gif)$/i.test(new URL(u).pathname);
export function medios(post: Fila) {
  const lista = Array.isArray(post.mediaItems) ? post.mediaItems as Fila[] : [];
  const salida = lista.map((m) => {
    const url = https(m.url);
    const portada = https(m.thumbnail) ?? https(m.thumbnailUrl);
    const video = m.type === 'video' && url !== null && !esImagen(url);
    return { tipo: m.type === 'video' ? 'video' : 'imagen', video: video ? url : null, imagen: m.type === 'video' ? portada ?? (video ? null : url) : url ?? portada };
  }).filter((m) => m.video || m.imagen);
  // El primero puede venir sin portada propia: sirve la de la publicación.
  if (salida[0] && !salida[0].imagen) salida[0].imagen = https(post.thumbnailUrl);
  return salida;
}

export interface Comentario { id: string; autor: string; foto: string | null; texto: string; fecha: string | null; me_gusta: number | null; imagen: string | null; propio: boolean; oculto: boolean; total_respuestas: number | null; hay_mas: boolean; respuestas: Comentario[] }
export function comentario(c: Fila): Comentario | null {
  const id = texto(c.id) ?? texto(c.platformCommentId);
  if (!id) return null;
  const de = (c.from ?? {}) as Fila;
  const adjunto = (c.attachment ?? {}) as Fila;
  const hijas = Array.isArray(c.replies) ? (c.replies as Fila[]).map(comentario).filter((r): r is Comentario => r !== null) : [];
  return {
    id, autor: (texto(de.username) ?? texto(de.name) ?? '').replace(/^@/, ''), foto: https(de.picture), texto: (texto(c.message) ?? texto(c.text) ?? '').slice(0, 5000),
    fecha: texto(c.createdAt) ?? texto(c.createdTime), me_gusta: entero(c.likeCount), imagen: adjunto.type === 'image' ? https(adjunto.imageUrl) : null,
    propio: de.isOwner === true || c.isOwner === true, oculto: c.isHidden === true, total_respuestas: entero(c.replyCount), hay_mas: c.repliesHasMore === true, respuestas: hijas,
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
