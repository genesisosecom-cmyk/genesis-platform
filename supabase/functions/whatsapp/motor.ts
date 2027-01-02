// Traduce lo que manda Zernio a las filas de la base. Sin red ni base: se prueba solo.
import type { Fila } from './zernio.ts';

const t = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const o = (v: unknown): Fila => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fila) : {});
const l = (v: unknown): Fila[] => (Array.isArray(v) ? (v as Fila[]) : []);
const url = (v: unknown) => { const u = t(v); return u && /^https:\/\//.test(u) ? u : null; };
const primero = (...v: unknown[]) => v.map(t).find((x) => x !== null) ?? null;
/** Solo dígitos, con código de país. Un id que no es un número (el BSUID) no sirve como teléfono. */
export const telefono = (v: unknown): string | null => { const s = t(v); if (!s || !/^\+?[\d\s().-]{8,22}$/.test(s)) return null; const d = s.replace(/\D/g, ''); return d.length >= 8 && d.length <= 15 ? d : null; };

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

const TIPO: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', voice: 'audio', sticker: 'sticker', file: 'file', document: 'file' };
function partes(m: Fila) {
  const adjuntos: Fila[] = [], botones: string[] = [];
  let textoTarjeta = '';
  l(m.attachments).forEach((a, i) => {
    const p = o(a.payload);
    if (a.type === 'template' || p.buttons) {
      for (const b of l(p.buttons)) { const x = primero(b.title, b.text, b.url); if (x) botones.push(x); }
      textoTarjeta ||= primero(p.text, p.body) ?? '';
      return;
    }
    adjuntos.push({ tipo: TIPO[String(a.type)] ?? 'file', url: url(a.url), nombre: primero(a.name, a.filename, p.filename), i });
  });
  for (const b of l(o(m.metadata).buttons)) { const x = primero(b.title, b.text); if (x) botones.push(x); }
  return { adjuntos, botones, textoTarjeta };
}

/** ¿Quién escribió algo que salió del número? Lo automático se reconoce por cómo llegó; el resto lo escribió alguien en el celular. */
export function autor(m: Fila): 'lead' | 'whatsapp' | 'automatico' {
  const dir = String(m.direction ?? '');
  if (dir === 'incoming' || dir === 'inbound') return 'lead';
  const via = String(m.sentVia ?? o(m.metadata).sentVia ?? '');
  if (/workflow|automation|broadcast|sequence|ai_agent|bot/i.test(via)) return 'automatico';
  return 'whatsapp';
}

export function mensajeDe(m: Fila): Fila | null {
  const id = primero(m.platformMessageId, m.id);
  const en = primero(m.sentAt, m.createdAt, m.timestamp);
  if (!id || !en || Number.isNaN(Date.parse(en))) return null;
  const { adjuntos, botones, textoTarjeta } = partes(m);
  const meta = o(m.metadata), tpl = o(m.template ?? meta.template);
  const de = autor(m);
  const texto = primero(m.message, m.text, meta.buttonText, meta.interactiveTitle) ?? textoTarjeta;
  const estado = String(m.status ?? m.deliveryStatus ?? '');
  return {
    id, de, en: new Date(en).toISOString(), texto, adjuntos, botones, plantilla: primero(tpl.name, meta.templateName),
    responde_a: primero(meta.quotedMessageId, m.replyTo, o(m.context).id),
    reacciones: l(m.reactions).map((r) => ({ emoji: t(r.emoji) ?? '👍', de: r.fromMe === true ? 'equipo' : 'lead' })),
    entregado_en: de !== 'lead' ? primero(m.deliveredAt, /delivered|read/.test(estado) ? en : null) : null,
    leido_en: de !== 'lead' ? primero(m.readAt, estado === 'read' ? en : null) : null,
    editado: m.isEdited === true, borrado: m.isDeleted === true,
    sin_contenido: !texto && !adjuntos.length,
  };
}

/** Los datos de la otra persona, vengan de la lista de chats o de un aviso. Lo que no viene no pisa lo que ya había. */
export function chatDe(c: Fila, cuenta: string): Fila | null {
  const id = primero(c.id, c.conversationId);
  if (!id) return null;
  const quien = o(c.participant ?? c.contact);
  const pid = primero(c.participantId, quien.businessScopedUserId, quien.id, quien.platformId);
  return {
    id, cuenta_id: cuenta, persona_id: pid,
    telefono: telefono(primero(c.participantPhoneNumber, c.participantPhone, quien.phoneNumber, quien.phone)) ?? telefono(pid),
    usuario: primero(c.whatsappUsername, c.participantUsername, quien.whatsappUsername)?.replace(/^@/, '') ?? null,
    nombre: primero(c.participantName, quien.name, quien.displayName) ?? '',
    foto: url(c.participantPicture) ?? url(quien.picture),
    ...(c.isGroup === true ? { grupo: true } : {}),
    ...(typeof c.contactBlocked === 'boolean' ? { bloqueado: c.contactBlocked } : {}),
    ...(c.status === 'archived' ? { archivada: true } : {}),
  };
}

export type Paso =
  | { tipo: 'mensaje'; chat: Fila; mensaje: Fila }
  | { tipo: 'cambio'; id: string; cambio: Fila }
  | { tipo: 'nada' };

/** Un aviso de Zernio → qué hay que hacer. Lo de otro número, u otra red, no se toca. */
export function interpretar(e: Fila, cuenta: string): Paso {
  const d = o(e.data), x = o(d.object ?? d.message), tipo = String(e.type ?? e.event ?? '');
  const de = primero(x.accountId, o(d.account).id, o(d.account).accountId);
  if (de !== cuenta || (t(x.platform) && x.platform !== 'whatsapp')) return { tipo: 'nada' };
  const meta = { ...o(x.metadata), ...o(d.metadata) };
  if (tipo === 'message.received' || tipo === 'message.sent') {
    const m = mensajeDe({ ...x, metadata: meta, direction: x.direction ?? (tipo === 'message.received' ? 'incoming' : 'outgoing') });
    const conv = primero(x.conversationId, o(d.conversation).id);
    if (!m || !conv) return { tipo: 'nada' };
    // El aviso dice quién MANDÓ el mensaje. En los que salen es el propio número: de ahí no se toma nada de la otra persona.
    const entra = tipo === 'message.received', lado = o(d.conversation), manda = o(x.sender ?? d.sender);
    const quien: Fila = entra ? manda : {};
    const chat = chatDe({
      ...lado, id: conv,
      participantName: lado.participantName ?? quien.name ?? x.senderName, participantId: lado.participantId ?? quien.businessScopedUserId ?? quien.id,
      participantPhoneNumber: lado.participantPhoneNumber ?? quien.phoneNumber, whatsappUsername: lado.whatsappUsername ?? quien.whatsappUsername,
      participantPicture: lado.participantPicture ?? quien.picture,
    }, cuenta)!;
    return { tipo: 'mensaje', chat, mensaje: m };
  }
  if (tipo === 'reaction.received') {
    const r = { ...x, ...o(d.reaction) }, msg = primero(r.messageId, r.platformMessageId, x.messageId);
    return msg ? { tipo: 'cambio', id: msg, cambio: { reaccion_de: 'lead', emoji: r.action === 'removed' || r.action === 'unreact' ? '' : primero(r.emoji) ?? '👍' } } : { tipo: 'nada' };
  }
  const id = primero(x.platformMessageId, x.messageId, x.id);
  const cuando = primero(d.statusAt, x.statusAt, e.createdAt, e.timestamp) ?? new Date().toISOString();
  if (!id) return { tipo: 'nada' };
  if (tipo === 'message.delivered') return { tipo: 'cambio', id, cambio: { entregado_en: cuando } };
  if (tipo === 'message.read' || tipo === 'message.played') return { tipo: 'cambio', id, cambio: { leido_en: primero(x.readAt, d.readAt) ?? cuando } };
  if (tipo === 'message.failed') {
    const err = o(d.error ?? x.error);
    return { tipo: 'cambio', id, cambio: { fallo: primero(err.explanation, err.message, err.title) ?? 'WhatsApp no entregó el mensaje.' } };
  }
  if (tipo === 'message.edited') return { tipo: 'cambio', id, cambio: { texto: primero(x.message, x.text) ?? '' } };
  if (tipo === 'message.deleted') return { tipo: 'cambio', id, cambio: { borrado: true } };
  return { tipo: 'nada' };
}
