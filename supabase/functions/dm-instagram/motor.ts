// Traduce lo que manda Zernio a las filas de la base. Sin red ni base: se prueba solo.
import type { Fila } from './zernio.ts';

const t = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const o = (v: unknown): Fila => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fila) : {});
const l = (v: unknown): Fila[] => (Array.isArray(v) ? (v as Fila[]) : []);
const url = (v: unknown) => { const u = t(v); return u && /^https:\/\//.test(u) ? u : null; };
const primero = (...v: unknown[]) => v.map(t).find((x) => x !== null) ?? null;

/** La firma de Standard Webhooks: HMAC de `id.fecha.cuerpo`. Se rechaza lo que tenga más de 5 minutos. */
export async function firmaOk(h: { id: string | null; fecha: string | null; firma: string | null }, crudo: string, secreto: string, ahora = Date.now()): Promise<boolean> {
  if (!h.id || !h.fecha || !h.firma || !secreto.startsWith('whsec_')) return false;
  if (!/^\d+$/.test(h.fecha) || Math.abs(ahora / 1000 - Number(h.fecha)) > 300) return false;
  const bytes = Uint8Array.from(atob(secreto.slice(6)), (c) => c.charCodeAt(0));
  const clave = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const esperada = new Uint8Array(await crypto.subtle.sign('HMAC', clave, new TextEncoder().encode(`${h.id}.${h.fecha}.${crudo}`)));
  return h.firma.split(' ').some((f) => {
    if (!f.startsWith('v1,')) return false;
    let r: Uint8Array;
    try { r = Uint8Array.from(atob(f.slice(3)), (c) => c.charCodeAt(0)); } catch { return false; }
    let d = r.length ^ esperada.length;
    for (let i = 0; i < esperada.length; i++) d |= (r[i] ?? 0) ^ esperada[i];
    return d === 0;
  });
}
export const secretoNuevo = () => `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;

const TIPO: Record<string, string> = { image: 'image', video: 'video', ig_reel: 'video', reel: 'video', audio: 'audio', voice: 'audio', share: 'share', story_mention: 'share', file: 'file', sticker: 'image' };
function partes(m: Fila) {
  const adjuntos: Fila[] = [], botones: string[] = [];
  let textoTarjeta = '';
  l(m.attachments).forEach((a, i) => {
    const p = o(a.payload);
    if (a.type === 'template' || p.buttons || p.generic || p.elements) {
      const g = l(o(p.generic).elements).concat(l(p.elements));
      for (const b of l(p.buttons).concat(...g.map((x) => l(x.buttons)))) { const x = primero(b.title, b.url); if (x) botones.push(t(b.url) ? `${x} ${b.url}` : x); }
      textoTarjeta ||= primero(p.text, g[0]?.title) ?? '';
      return;
    }
    adjuntos.push({ tipo: TIPO[String(a.type)] ?? 'file', url: url(a.url) ?? url(p.url), i });
  });
  return { adjuntos, botones, textoTarjeta };
}

/** ¿Quién escribió algo que salió de la cuenta? Lo automático se reconoce por cómo está armado; el resto lo escribió alguien. */
export function autor(m: Fila, botones: string[]): 'lead' | 'instagram' | 'manychat' {
  const dir = String(m.direction ?? '');
  if (dir === 'incoming' || dir === 'inbound') return 'lead';
  const via = String(m.sentVia ?? o(m.metadata).sentVia ?? '');
  const texto = `${t(m.message) ?? t(m.text) ?? ''} ${botones.join(' ')}`;
  if (/workflow|automation|broadcast|sequence/i.test(via) || botones.length || /manychat\.com/i.test(texto)) return 'manychat';
  return 'instagram';
}

export function mensajeDe(m: Fila): Fila | null {
  const id = primero(m.platformMessageId, m.id);
  const en = primero(m.sentAt, m.createdAt, m.timestamp);
  if (!id || !en || Number.isNaN(Date.parse(en))) return null;
  const { adjuntos, botones, textoTarjeta } = partes(m);
  const meta = o(m.metadata), hist = o(m.storyReply);
  const de = autor(m, botones);
  const historia = m.storyReply ? { tipo: 'respuesta', url: url(hist.storyUrl) } : m.isStoryMention ? { tipo: 'mencion', url: null } : null;
  const texto = primero(m.message, m.text, meta.postbackTitle) ?? textoTarjeta;
  return {
    id, de, en: new Date(en).toISOString(), texto, adjuntos, botones, historia,
    responde_a: primero(meta.quotedMessageId, m.replyTo),
    reacciones: l(m.reactions).map((r) => ({ emoji: t(r.emoji) ?? '❤️', de: r.fromMe === true ? 'equipo' : 'lead' })),
    leido_en: de !== 'lead' ? primero(m.readAt) : null, editado: m.isEdited === true, borrado: m.isDeleted === true,
    sin_contenido: !texto && !adjuntos.length && !historia,
  };
}

/** Los datos de la otra persona, vengan de la lista de chats o de un aviso. Lo que no viene no pisa lo que ya había. */
export function chatDe(c: Fila, cuenta: string): Fila | null {
  const id = primero(c.id, c.conversationId);
  if (!id) return null;
  const quien = o(c.participant ?? c.contact), ig = o(c.instagramProfile ?? quien.instagramProfile);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    id, cuenta_id: cuenta, persona_id: primero(c.participantId, quien.id, quien.platformId),
    usuario: primero(c.participantUsername, quien.username)?.replace(/^@/, '') ?? null, nombre: primero(c.participantName, quien.name, quien.displayName) ?? '',
    foto: url(c.participantPicture) ?? url(quien.picture) ?? url(quien.avatarUrl),
    sigue: typeof ig.isFollower === 'boolean' ? ig.isFollower : null, seguidores: num(ig.followerCount), verificado: ig.isVerified === true, link: url(c.url),
    ...(c.status === 'archived' ? { archivada: true } : {}), ...(t(c.threadControl) ? { otra_app: c.threadControl !== 'app' } : {}),
  };
}

export type Paso =
  | { tipo: 'mensaje'; chat: Fila; mensaje: Fila; standby: boolean | null }
  | { tipo: 'cambio'; id: string; cambio: Fila }
  | { tipo: 'comentario'; comentario: Fila }
  | { tipo: 'control'; chat: string; otra: boolean }
  | { tipo: 'nada' };

/** Un aviso de Zernio → qué hay que hacer. Lo de otra cuenta, u otra red, no se toca. */
export function interpretar(e: Fila, cuenta: string): Paso {
  const d = o(e.data), x = o(d.object), tipo = String(e.type ?? '');
  const de = primero(x.accountId, o(d.account).id);
  if (de !== cuenta || (t(x.platform) && x.platform !== 'instagram')) return { tipo: 'nada' };
  const meta = { ...o(x.metadata), ...o(d.metadata) };
  if (tipo === 'message.received' || tipo === 'message.sent') {
    const m = mensajeDe({ ...x, metadata: meta, direction: x.direction ?? (tipo === 'message.received' ? 'incoming' : 'outgoing') });
    const conv = primero(x.conversationId, o(d.conversation).id);
    if (!m || !conv) return { tipo: 'nada' };
    // El aviso dice quién MANDÓ el mensaje. En los que salen es la propia cuenta: de ahí no se toma nada de la otra persona.
    const entra = tipo === 'message.received', lado = o(d.conversation), manda = o(x.sender ?? d.sender);
    const quien: Fila = entra ? { ...manda, name: manda.name ?? x.senderName, id: manda.id ?? x.senderId } : {};
    const chat = chatDe({ ...lado, id: conv, participantName: lado.participantName ?? quien.name, participantUsername: lado.participantUsername ?? quien.username, participantId: lado.participantId ?? quien.id, participantPicture: lado.participantPicture ?? quien.picture, instagramProfile: lado.instagramProfile ?? quien.instagramProfile }, cuenta)!;
    return { tipo: 'mensaje', chat, mensaje: m, standby: typeof meta.standby === 'boolean' ? meta.standby : null };
  }
  const id = primero(x.platformMessageId, x.messageId, x.id);
  if (tipo === 'message.read' && id) return { tipo: 'cambio', id, cambio: { leido_en: primero(x.readAt, d.readAt, e.createdAt) } };
  if (tipo === 'message.edited' && id) return { tipo: 'cambio', id, cambio: { texto: primero(x.message, x.text) ?? '' } };
  if (tipo === 'message.deleted' && id) return { tipo: 'cambio', id, cambio: { borrado: true } };
  if (tipo === 'reaction.received') {
    const r = { ...x, ...o(d.reaction) }, msg = primero(r.messageId, r.platformMessageId, x.messageId);
    return msg ? { tipo: 'cambio', id: msg, cambio: { reaccion_de: 'lead', emoji: r.action === 'removed' || r.action === 'unreact' ? '' : primero(r.emoji) ?? '❤️' } } : { tipo: 'nada' };
  }
  if (tipo === 'comment.received') {
    const a = o(x.from), cid = primero(x.platformCommentId, x.id), en = primero(x.createdTime, e.createdAt);
    // Lo que comenta la propia cuenta no es de un lead.
    return cid && en && a.isOwner !== true ? { tipo: 'comentario', comentario: { id: cid, persona_id: primero(a.id), usuario: primero(a.username)?.replace(/^@/, '') ?? null, texto: primero(x.message) ?? '', post_id: primero(o(d.post).platformPostId), en } } : { tipo: 'nada' };
  }
  if (tipo === 'conversation.control_changed') {
    const c = o(d.control), conv = primero(x.id, x.conversationId);
    // 'app' somos nosotros; 'other' es ManyChat, la app de Instagram u otra.
    return conv && t(c.owner) ? { tipo: 'control', chat: conv, otra: c.owner !== 'app' } : { tipo: 'nada' };
  }
  return { tipo: 'nada' };
}
