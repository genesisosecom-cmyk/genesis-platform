// Lo que Dm Instagram usa de Zernio (API v2). Aparte de index.ts para poder probarlo sin Supabase ni red.
const BASE = 'https://api.zernio.com/v2';
// La v2 rechaza con 400 cualquier campo que no conoce: cada nombre de acá sale de los tipos oficiales (@zernio/node).
export type Fila = Record<string, unknown>;
export interface Pagina { filas: Fila[]; sigue: string | null }

export class ZernioError extends Error {
  /** `seguro`: contestó que NO. Si es falso, no sabemos si el mensaje salió. */
  constructor(message: string, readonly codigo: string, readonly status: number, readonly seguro: boolean) { super(message); }
}

export function mensaje(status: number, codigo: string, detalle: string): string {
  if (codigo === 'not_thread_owner') return 'Otra app (seguramente ManyChat) tiene este chat, y falta el permiso para tomarlo. Se da en Ajustes, siguiendo los pasos de Conexión.';
  if (/window|outside_24|messaging_window/i.test(codigo)) return 'Instagram cerró la ventana para contestar este chat desde acá. Se puede desde su app.';
  if (status === 401) return 'Zernio no aceptó la clave. Revisá ZERNIO_DM_API_KEY en los secretos de Supabase.';
  if (status === 402) return 'Zernio tiene la facturación en pausa o sin configurar.';
  if (codigo === 'reconnect_required') return 'Hay que reconectar Instagram en Zernio.';
  if (codigo === 'account_read_only') return 'Instagram está conectado a Zernio en modo solo lectura.';
  if (status === 403) return 'La clave de Zernio no tiene permiso para los mensajes de esta cuenta.';
  if (status === 429) return 'Zernio pidió esperar un poco.';
  return `Zernio respondió con un error (${status}${codigo ? `, ${codigo}` : ''})${detalle ? `: ${detalle.slice(0, 160)}` : '.'}`;
}

export interface Envio { cuenta: string; conversacion: string; texto: string; adjunto: { tipo: string; url: string } | null; responde_a: string | null; ventana: 'libre' | 'humana' }
/** Pasadas las 24 horas va marcado como escrito por una persona: Instagram lo acepta hasta 7 días. Acá siempre lo es. */
export const cuerpo = (e: Envio): Fila => ({
  accountId: e.cuenta, conversationId: e.conversacion,
  ...(e.texto ? { message: e.texto } : {}),
  ...(e.adjunto ? { attachmentUrl: e.adjunto.url, attachmentType: e.adjunto.tipo } : {}),
  ...(e.responde_a ? { replyTo: e.responde_a } : {}),
  ...(e.ventana === 'humana' ? { messagingType: 'MESSAGE_TAG', messageTag: 'HUMAN_AGENT' } : {}),
});

/** Lo que queda del cupo de pedidos por minuto (60 con hasta 2 cuentas). Lo comparten los chats y los reels, que usan la misma clave. */
const cupo = { libre: Infinity, vuelve: 0 };
/** Lo que corre de fondo deja `reserva` pedidos libres para el setter y los reels. Si hay que esperar más allá de `hasta`, se corta con un 429 y sigue en la próxima vuelta. */
export interface Fondo { reserva: number; hasta: number }

export function cliente(clave: string, pedir: typeof fetch = fetch, fondo: Fondo | null = null) {
  const esperar = (ms: number) => {
    if (!fondo || Date.now() + ms > fondo.hasta) throw new ZernioError(mensaje(429, '', ''), 'sin_cupo', 429, false);
    return new Promise((r) => setTimeout(r, ms));
  };
  async function api(metodo: string, ruta: string, body?: unknown, idem?: string, intento = 0): Promise<Fila> {
    if (cupo.vuelve <= Date.now()) cupo.libre = Infinity;
    if (fondo && cupo.libre <= fondo.reserva) { await esperar(cupo.vuelve - Date.now() + 500); return api(metodo, ruta, body, idem, intento); }
    cupo.libre--;
    let res: Response;
    try {
      res = await pedir(`${BASE}${ruta}`, {
        method: metodo, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25_000),
        headers: { Authorization: `Bearer ${clave}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(idem ? { 'Idempotency-Key': idem } : {}) },
      });
    } catch {
      throw new ZernioError('No hubo respuesta de Zernio.', 'sin_respuesta', 0, false);
    }
    const quedan = Number(res.headers.get('RateLimit-Remaining') ?? NaN), vuelve = Number(res.headers.get('RateLimit-Reset') ?? NaN) * 1000;
    // Con menos de 60 no es el cupo por minuto, sino el de pedidos a la vez.
    if (Number(res.headers.get('RateLimit-Limit')) >= 60 && Number.isFinite(quedan) && vuelve > Date.now()) { cupo.libre = Math.min(quedan, vuelve === cupo.vuelve ? cupo.libre : Infinity); cupo.vuelve = vuelve; }
    if (res.status === 429 && fondo && intento < 3) {
      await res.body?.cancel();
      await esperar((Number(res.headers.get('Retry-After')) || 10) * 1000 + 500);
      return api(metodo, ruta, body, idem, intento + 1);
    }
    const data = res.status === 204 ? {} : await res.json().catch(() => null);
    if (!res.ok) {
      const e = (data?.error ?? {}) as Fila;
      const codigo = String((typeof e === 'object' ? e.code : '') ?? data?.code ?? '');
      throw new ZernioError(mensaje(res.status, codigo, String((typeof e === 'object' ? e.message : e) ?? '')), codigo, res.status, res.status < 500 && res.status !== 429 && res.status !== 408);
    }
    if (!data) throw new ZernioError('Zernio contestó algo que no se pudo leer.', 'ilegible', res.status, false);
    return data as Fila;
  }
  const lista = (d: Fila): Pagina => {
    const filas = [d.data, d.conversations, d.messages, d.accounts].find(Array.isArray) as Fila[] | undefined;
    const p = (d.pagination ?? {}) as Fila;
    return { filas: filas ?? [], sigue: typeof p.nextCursor === 'string' && p.nextCursor && p.hasMore !== false ? p.nextCursor : null };
  };
  const q = (x: Record<string, string | null | undefined>) => new URLSearchParams(Object.entries(x).filter((e): e is [string, string] => !!e[1])).toString();
  const enc = encodeURIComponent;
  return {
    cuentas: async () => lista(await api('GET', '/accounts?platform=instagram&limit=100')).filas,
    chats: async (cuenta: string, cursor: string | null, desde: string | null, cuantos = 50) => lista(await api('GET', `/conversations?${q({ accountId: cuenta, limit: String(cuantos), cursor, updatedSince: desde })}`)),
    chat: async (cuenta: string, id: string) => { const d = await api('GET', `/conversations/${enc(id)}?${q({ accountId: cuenta })}`); return ((d.data && !Array.isArray(d.data) ? d.data : d.conversation) ?? d) as Fila; },
    mensajes: async (cuenta: string, id: string, cursor: string | null = null) => lista(await api('GET', `/conversations/${enc(id)}/messages?${q({ accountId: cuenta, limit: '100', sort: 'sent-desc', include: 'metadata', cursor })}`)),
    async enviar(e: Envio, idem: string): Promise<string | null> {
      const d = await api('POST', '/messages', cuerpo(e), idem);
      return typeof d.messageId === 'string' && d.messageId ? d.messageId : null;
    },
    visto: (cuenta: string, id: string) => api('POST', `/conversations/${enc(id)}/reads?${q({ accountId: cuenta })}`, undefined, crypto.randomUUID()),
    reaccion: (cuenta: string, id: string, msg: string, emoji: string | null) =>
      emoji ? api('POST', `/conversations/${enc(id)}/messages/${enc(msg)}/reactions?${q({ accountId: cuenta })}`, { emoji }, crypto.randomUUID())
        : api('DELETE', `/conversations/${enc(id)}/messages/${enc(msg)}/reactions?${q({ accountId: cuenta })}`),
    /** Los links de fotos y audios de Instagram vencen: este devuelve uno que anda ahora. */
    async media(cuenta: string, id: string, msg: string, i: number): Promise<string | null> {
      const d = await api('GET', `/conversations/${enc(id)}/messages/${enc(msg)}/attachments/${i}?${q({ accountId: cuenta })}`);
      const u = d.url ?? (d.data as Fila | undefined)?.url;
      return typeof u === 'string' && u.startsWith('https://') ? u : null;
    },
    crearWebhook: async (url: string, secreto: string, eventos: string[], idem: string) => String((await api('POST', '/webhooks', { name: 'Genesis, Dm Instagram', url, events: eventos, secret: secreto }, idem)).id ?? ''),
    webhookActivo: (id: string, activo: boolean) => api('PATCH', `/webhooks/${enc(id)}`, { isActive: activo }, crypto.randomUUID()),
  };
}
export type Zernio = ReturnType<typeof cliente>;
