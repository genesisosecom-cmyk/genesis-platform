// Lo que hace falta de Zernio (API v2) para subir un trial reel y armar su respuesta automática.
// Va aparte de index.ts para poder probarlo sin Supabase ni red. Publica de verdad: lo llama solo la cola.
const BASE = 'https://api.zernio.com/v2';

type Fila = Record<string, unknown>;
export class ZernioError extends Error {
  /** `seguro`: Zernio contestó que NO. Si es falso, no sabemos si el pedido entró. */
  constructor(message: string, readonly codigo: string, readonly status: number, readonly seguro: boolean) { super(message); }
}
const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
const https = (v: unknown) => { const t = texto(v); return t && /^https:\/\//.test(t) ? t : null; };

export function mensaje(status: number, codigo: string, detalle: string): string {
  if (status === 401) return 'Zernio no aceptó la clave. Revisá ZERNIO_API_KEY en los secretos de Supabase.';
  if (status === 402) return 'Zernio tiene la facturación en pausa o sin configurar.';
  if (codigo === 'account_read_only') return 'Instagram está conectado a Zernio en modo solo lectura. Reconectalo con permiso para publicar.';
  if (codigo === 'reconnect_required') return 'Hay que reconectar Instagram en Zernio.';
  if (codigo === 'account_restricted') return 'Instagram tiene restringida la cuenta y no deja publicar.';
  if (codigo === 'duplicate_content') return 'Zernio lo frenó: ya se mandó el mismo texto a esta cuenta en las últimas 24 horas. Cambiá la descripción.';
  if (status === 403) return 'La clave de Zernio no tiene permiso para esto. Hace falta una con permiso de escritura.';
  if (status === 429) return 'Zernio pidió esperar un poco.';
  return `Zernio respondió con un error (${status}${codigo ? `, ${codigo}` : ''})${detalle ? `: ${detalle.slice(0, 200)}` : '.'}`;
}

export interface Trial {
  descripcion: string;
  video: string;
  portada: string | null;
  portada_ms: number;
  graduacion: 'MANUAL' | 'SS_PERFORMANCE';
  cuenta: string;
}
/**
 * El pedido de publicación. Sin graduationStrategy, Zernio publica un reel común, a la vista de todos los seguidores,
 * y no avisa: por eso acá se corta antes de mandar nada.
 */
export function cuerpo(t: Trial) {
  if (t.graduacion !== 'MANUAL' && t.graduacion !== 'SS_PERFORMANCE') throw new Error('Falta decir cómo se gradúa: sin eso saldría como reel común.');
  if (!https(t.video)) throw new Error('El video no tiene un link válido.');
  if (!t.descripcion.trim()) throw new Error('Falta la descripción.');
  return {
    content: t.descripcion,
    mediaItems: [{ type: 'video', url: t.video }],
    platforms: [{
      platform: 'instagram', accountId: t.cuenta,
      platformOptions: { trialParams: { graduationStrategy: t.graduacion }, ...(t.portada ? { thumbnailUrl: t.portada } : t.portada_ms ? { thumbOffset: t.portada_ms } : {}) },
    }],
    publishNow: true,
  };
}
/** ¿El pedido es de trial reel? Se vuelve a mirar justo antes de mandarlo, también en los reintentos. */
export const esTrial = (c: unknown) => {
  const ps = (c as { platforms?: { platformOptions?: { trialParams?: { graduationStrategy?: string } } }[] })?.platforms;
  return Array.isArray(ps) && ps.length === 1 && ['MANUAL', 'SS_PERFORMANCE'].includes(ps[0]?.platformOptions?.trialParams?.graduationStrategy ?? '');
};

export interface Respuesta { nombre: string; cuenta: string; usuario: string | null; red_id: string; palabra: string; link: string; textos: { publica?: string; privado?: string; seguir?: string; boton_sigo?: string; no_sigue?: string; mensaje?: string; boton_link?: string; seguimiento?: string } }
/**
 * Comentario con la palabra → respuesta pública → privado de texto que pide contestar → ¿sigue la cuenta? → link → media hora.
 *
 * El primer privado va sin botón a propósito: Instagram puede rechazarle los botones a quien no sigue la cuenta, que es
 * quien ve un trial reel, y ese rechazo gasta el único privado que deja mandar por comentario.
 * Si sigue o no, Instagram lo dice recién cuando la persona escribió, y Zernio lo vuelve a leer cuando toca un botón.
 * Antes de ese toque, "no se sabe" pide seguir igual. Después del toque, "no se sabe" manda el link: no se castiga una falla.
 */
export function respuesta(r: Respuesta) {
  const x = (v: string | undefined) => (v ?? '').trim();
  if (!r.red_id) throw new Error('Falta la publicación de Instagram.');
  if (!https(r.link) || !x(r.textos.privado) || !x(r.textos.mensaje)) throw new Error('Faltan los textos o el link de la respuesta.');
  const boton = (x(r.textos.boton_link) || 'Abrir').slice(0, 20);
  const pide = x(r.textos.seguir);
  const usuario = /^[\w.]{1,30}$/.test(r.usuario ?? '') ? r.usuario : null;
  const botones = [
    ...(usuario ? [{ type: 'url', title: 'Ver el perfil', url: `https://www.instagram.com/${usuario}/` }] : []),
    { type: 'postback', title: (x(r.textos.boton_sigo) || 'Ya te sigo').slice(0, 20) },
  ];
  const nodos: Fila[] = [
    { id: 'n_inicio', type: 'trigger', config: { triggerType: 'comment', comment: { keywords: [r.palabra.toLowerCase()], matchType: 'contains', platformPostId: r.red_id } } },
    { id: 'n_privado', type: 'send_message', config: { messageType: 'text', text: x(r.textos.privado) } },
    ...(x(r.textos.publica) ? [{ id: 'n_publica', type: 'reply_to_comment', config: { text: x(r.textos.publica) } }] : []),
    { id: 'n_contesta', type: 'wait_for_reply', config: { timeoutMinutes: 1440, saveAs: 'contesta' } },
    ...(pide ? [
      { id: 'n_ya_sigue', type: 'condition', config: { rules: [{ id: 'sigue', variable: 'contact.isFollower', operator: 'is_true' }] } },
      { id: 'n_pide', type: 'send_message', config: { messageType: 'text', text: pide, buttons: botones } },
      { id: 'n_toca', type: 'wait_for_reply', config: { timeoutMinutes: 1440, saveAs: 'toca' } },
      { id: 'n_revisa', type: 'condition', config: { rules: [{ id: 'no_sigue', variable: 'contact.isFollower', operator: 'equals', value: 'false' }] } },
      { id: 'n_no_sigue', type: 'send_message', config: { messageType: 'text', text: x(r.textos.no_sigue) || pide, buttons: botones } },
    ] : []),
    { id: 'n_link', type: 'send_message', config: { messageType: 'text', text: x(r.textos.mensaje), buttons: [{ type: 'url', title: boton, url: r.link }] } },
    ...(x(r.textos.seguimiento) ? [
      { id: 'n_media_hora', type: 'wait_for_reply', config: { timeoutMinutes: 30, saveAs: 'despues' } },
      { id: 'n_seguimiento', type: 'send_message', config: { messageType: 'text', text: x(r.textos.seguimiento) } },
    ] : []),
    { id: 'n_fin', type: 'end' },
  ];
  const unir: [string, string, string?][] = [['n_inicio', 'n_privado']];
  if (x(r.textos.publica)) unir.push(['n_privado', 'n_publica'], ['n_publica', 'n_contesta']); else unir.push(['n_privado', 'n_contesta']);
  unir.push(['n_contesta', pide ? 'n_ya_sigue' : 'n_link', 'reply'], ['n_contesta', 'n_fin', 'timeout']);
  if (pide) unir.push(
    ['n_ya_sigue', 'n_link', 'sigue'], ['n_ya_sigue', 'n_pide', 'default'], ['n_pide', 'n_toca'],
    ['n_toca', 'n_revisa', 'reply'], ['n_toca', 'n_fin', 'timeout'],
    ['n_revisa', 'n_no_sigue', 'no_sigue'], ['n_revisa', 'n_link', 'default'], ['n_no_sigue', 'n_toca'],
  );
  if (x(r.textos.seguimiento)) unir.push(['n_link', 'n_media_hora'], ['n_media_hora', 'n_seguimiento', 'timeout'], ['n_media_hora', 'n_fin', 'reply'], ['n_seguimiento', 'n_fin']);
  else unir.push(['n_link', 'n_fin']);
  return {
    name: r.nombre.slice(0, 100), status: 'active', trigger: { type: 'comment', accountId: r.cuenta },
    graph: { nodes: nodos, edges: unir.map(([source, target, sourceHandle], i) => ({ id: `e${i + 1}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) })) },
  };
}

export interface Estado { estado: 'subiendo' | 'subida' | 'fallo'; url: string | null; red_id: string | null; error: string | null; en: string | null }
export function estadoDe(post: Fila): Estado {
  const p = ((Array.isArray(post.platforms) ? post.platforms[0] : null) ?? {}) as Fila;
  const e = (p.error ?? {}) as Fila;
  const s = String(p.status ?? post.status ?? '');
  const base = { url: https(p.platformPostUrl), red_id: texto(p.platformPostId), en: texto(p.publishedAt) };
  if (s === 'published') return { ...base, estado: 'subida', error: null };
  if (s === 'failed' || s === 'cancelled') return { ...base, estado: 'fallo', error: texto(e.message) ?? (typeof p.error === 'string' ? p.error : null) ?? 'Instagram no lo aceptó y no dijo por qué.' };
  return { ...base, estado: 'subiendo', error: null };
}

export function cliente(clave: string, pedir: typeof fetch = fetch) {
  async function api(metodo: string, ruta: string, body?: unknown, idem?: string): Promise<{ status: number; data: Fila }> {
    let res: Response;
    try {
      res = await pedir(`${BASE}${ruta}`, {
        method: metodo, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(45_000),
        headers: { Authorization: `Bearer ${clave}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(idem ? { 'Idempotency-Key': idem } : {}) },
      });
    } catch {
      throw new ZernioError('No hubo respuesta de Zernio.', 'sin_respuesta', 0, false);
    }
    const data = res.status === 204 ? {} : await res.json().catch(() => null);
    if (!res.ok) {
      const e = (data?.error ?? {}) as Fila;
      const codigo = String(e.code ?? '');
      // 4xx: contestó que no. 429 y 5xx: puede no haber llegado o puede haber entrado.
      throw new ZernioError(mensaje(res.status, codigo, String(e.message ?? '')), codigo, res.status, res.status < 500 && res.status !== 429 && res.status !== 408);
    }
    if (!data) throw new ZernioError('Zernio contestó algo que no se pudo leer.', 'ilegible', res.status, false);
    return { status: res.status, data };
  }
  return {
    /** Pasa un archivo nuestro a Zernio, que lo guarda. Devuelve su link. */
    async archivo(origen: string, nombre: string, tipo: string): Promise<string> {
      const f = await pedir(origen);
      if (!f.ok) throw new Error('No pude leer el archivo guardado.');
      const bytes = await f.arrayBuffer();
      const { data } = await api('POST', '/media/uploads', { filename: nombre, contentType: tipo, size: bytes.byteLength }, crypto.randomUUID());
      const put = await pedir(String(data.uploadUrl), { method: 'PUT', headers: { 'Content-Type': tipo }, body: bytes }).catch(() => null);
      if (!put?.ok) throw new ZernioError('Se cortó el envío del video a Zernio.', 'media', put?.status ?? 0, false);
      const { data: listo } = await api('POST', `/media/uploads/${encodeURIComponent(String(data.id))}/complete`, {}, crypto.randomUUID());
      const url = https(listo.url) ?? https(data.url);
      if (!url) throw new Error('Zernio no devolvió el link del video.');
      return url;
    },
    async publicar(c: unknown, idem: string): Promise<{ id: string }> {
      if (!esTrial(c)) throw new Error('El pedido no es de trial reel: no se manda.');
      const { data } = await api('POST', '/posts', c, idem);
      const id = texto(data.id);
      if (!id) throw new ZernioError('Zernio no devolvió el número de la publicación.', 'ilegible', 200, false);
      return { id };
    },
    async estado(id: string): Promise<Estado> { return estadoDe((await api('GET', `/posts/${encodeURIComponent(id)}?include=platformOptions`)).data); },
    async responder(c: unknown, idem: string): Promise<string> {
      const { data } = await api('POST', '/automations', c, idem);
      return texto(data.id) ?? '';
    },
    /** Zernio revisa el pedido y no publica nada. */
    async validar(c: unknown): Promise<Fila> {
      const { valid, issues, destinations } = (await api('POST', '/posts/validations', c)).data;
      return { valid, issues, destinations };
    },
    /** Arma la respuesta atada a una publicación que no existe y con una palabra que nadie escribe, la prende y la borra. */
    async probarRespuesta(c: Fila): Promise<Fila> {
      const { data } = await api('POST', '/automations', { ...c, status: 'draft' }, crypto.randomUUID());
      const ruta = `/automations/${encodeURIComponent(String(data.id))}`;
      const r: Fila = { creada: data.status, avisos: data.warnings ?? null };
      try { r.prendida = (await api('POST', `${ruta}/activate`, {}, crypto.randomUUID())).data.status ?? true; } catch (e) { r.prendida = (e as Error).message; }
      try { await api('DELETE', ruta, undefined, crypto.randomUUID()); r.borrada = true; } catch (e) { r.borrada = (e as ZernioError).codigo === 'ilegible' ? true : (e as Error).message; r.id = data.id; }
      return r;
    },
  };
}
