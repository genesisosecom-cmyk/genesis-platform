// Lo que WhatsApp usa de Zernio (API v2). Aparte de index.ts para poder probarlo sin Supabase ni red.
const BASE = 'https://api.zernio.com/v2';
// La v2 rechaza con 400 cualquier campo que no conoce: cada nombre de acá sale de los tipos oficiales (@zernio/node).
export type Fila = Record<string, unknown>;
export interface Pagina { filas: Fila[]; sigue: string | null }

export class ZernioError extends Error {
  /** `seguro`: contestó que NO. Si es falso, no sabemos si el mensaje salió. */
  constructor(message: string, readonly codigo: string, readonly status: number, readonly seguro: boolean) { super(message); }
}

export function mensaje(status: number, codigo: string, detalle: string): string {
  if (codigo === 'template_required' || /window|outside_24|re-?engagement|131047/i.test(`${codigo} ${detalle}`)) return 'Pasaron más de 24 horas desde lo último que escribió: WhatsApp solo deja mandar una plantilla aprobada.';
  if (/131026/.test(detalle)) return 'Ese número no puede recibir el mensaje: puede que no tenga WhatsApp o que no acepte mensajes de empresas.';
  if (/132001|template.*(not|does not) exist/i.test(detalle)) return 'Esa plantilla no existe o no está aprobada en ese idioma.';
  if (/132000|parameter/i.test(detalle) && status === 400) return 'La plantilla pide otra cantidad de datos para completar.';
  if (status === 401) return 'Zernio no aceptó la clave. Revisá ZERNIO_WA_API_KEY en los secretos de Supabase.';
  if (status === 402) return 'Zernio tiene la facturación en pausa o sin configurar.';
  if (codigo === 'reconnect_required') return 'Hay que reconectar el número de WhatsApp en Zernio.';
  if (status === 403) return 'La clave de Zernio no tiene permiso para los mensajes de este número.';
  if (status === 429) return 'Zernio pidió esperar un poco.';
  return `Zernio respondió con un error (${status}${codigo ? `, ${codigo}` : ''})${detalle ? `: ${detalle.slice(0, 160)}` : '.'}`;
}

export interface Plantilla { nombre: string; idioma: string; variables: string[] }
export interface Envio { conversacion: string; texto: string; adjunto: { tipo: string; url: string; nombre?: string } | null; responde_a: string | null; plantilla: Plantilla | null }
/** Dentro de las 24 horas va texto libre; fuera, la plantilla con sus datos en orden. */
export const cuerpo = (e: Envio): Fila => e.plantilla
  ? {
    conversationId: e.conversacion,
    template: { name: e.plantilla.nombre, language: e.plantilla.idioma, ...(e.plantilla.variables.length ? { components: [{ type: 'body', parameters: e.plantilla.variables.map((text) => ({ type: 'text', text })) }] } : {}) },
  }
  : {
    conversationId: e.conversacion,
    ...(e.texto ? { message: e.texto } : {}),
    ...(e.adjunto ? { attachmentUrl: e.adjunto.url, attachmentType: e.adjunto.tipo, ...(e.adjunto.nombre ? { attachmentName: e.adjunto.nombre } : {}) } : {}),
    ...(e.responde_a ? { replyTo: e.responde_a } : {}),
  };

/** Lo que queda del cupo de pedidos por minuto. Lo comparten todas las pantallas que usan la misma clave. */
const cupo = { libre: Infinity, vuelve: 0 };
/** Lo que corre de fondo deja `reserva` pedidos libres para el equipo. Si hay que esperar más allá de `hasta`, se corta con un 429 y sigue en la próxima vuelta. */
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
    cuentas: async () => lista(await api('GET', '/accounts?platform=whatsapp&limit=100')).filas,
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
    /** Un link que anda ahora para un archivo de un mensaje. */
    async media(cuenta: string, id: string, msg: string, i: number): Promise<string | null> {
      const d = await api('GET', `/conversations/${enc(id)}/messages/${enc(msg)}/attachments/${i}?${q({ accountId: cuenta })}`);
      const u = d.url ?? (d.data as Fila | undefined)?.url;
      return typeof u === 'string' && u.startsWith('https://') ? u : null;
    },
    /** Las plantillas aprobadas del número, con el texto de cada una para mostrarla antes de mandar. */
    async plantillas(cuenta: string): Promise<{ nombre: string; idioma: string; categoria: string; texto: string; variables: number }[]> {
      const out: Fila[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 5; i++) {
        const p = lista(await api('GET', `/channels/whatsapp/${enc(cuenta)}/templates?${q({ status: 'APPROVED', limit: '100', cursor })}`));
        out.push(...p.filas);
        if (!p.sigue) break;
        cursor = p.sigue;
      }
      return out.map((t) => {
        const body = ((t.components ?? []) as Fila[]).find((c) => String(c.type).toLowerCase() === 'body');
        const texto = typeof body?.text === 'string' ? body.text : '';
        const vars = new Set(texto.match(/\{\{\s*[^}]+\s*\}\}/g) ?? []);
        return { nombre: String(t.name), idioma: String(t.language), categoria: String(t.category ?? ''), texto, variables: vars.size };
      }).filter((t) => t.nombre && t.idioma);
    },
    /** Baja un archivo que llegó. En WhatsApp el link es de Zernio y pide la clave. */
    async bajar(url: string): Promise<{ bytes: Uint8Array; tipo: string } | null> {
      const propio = /^https:\/\/([a-z0-9-]+\.)*zernio\.com\//i.test(url);
      const res = await pedir(url, { headers: propio ? { Authorization: `Bearer ${clave}` } : {}, signal: AbortSignal.timeout(25_000) }).catch(() => null);
      if (!res?.ok) { await res?.body?.cancel(); return null; }
      if (Number(res.headers.get('Content-Length') ?? 0) > 100 * 1024 * 1024) { await res.body?.cancel(); return null; }
      return { bytes: new Uint8Array(await res.arrayBuffer()), tipo: res.headers.get('Content-Type')?.split(';')[0].trim() || 'application/octet-stream' };
    },
    crearWebhook: async (url: string, secreto: string, eventos: string[], cuenta: string, idem: string) =>
      String((await api('POST', '/webhooks', { name: 'Genesis, WhatsApp', url, events: eventos, secret: secreto, accountIds: [cuenta] }, idem)).id ?? ''),
    webhookActivo: (id: string, activo: boolean, cuenta?: string) => api('PATCH', `/webhooks/${enc(id)}`, { isActive: activo, ...(cuenta ? { accountIds: [cuenta] } : {}) }, crypto.randomUUID()),
  };
}
export type Zernio = ReturnType<typeof cliente>;
