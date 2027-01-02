// WhatsApp: tipos y pedidos. Leer es directo a la base (RLS); mandar y traer archivos, por la función whatsapp.
// Fechas, textos y la forma de la pantalla son los de Dm Instagram.
import { supabase, unwrap } from '../../lib/supabase';
import { ETAPAS, sumarDias, type Analisis, type Etapa, type Rango, type Resumen, type Script, type ScriptMetricas } from '../dm/api';

export { ETAPAS, type Etapa };
export type De = 'lead' | 'setter' | 'whatsapp' | 'automatico';

export interface Chat {
  id: string; persona_id: string | null; telefono: string | null; usuario: string | null; nombre: string; contacto: string | null; foto: string | null; grupo: boolean; bloqueado: boolean;
  empezo_en: string | null; ultimo_en: string | null; ultimo_texto: string; ultimo_de: De | null; ultimo_lead_en: string | null; sin_leer: number; visto_en: string | null;
  etapa: Etapa; setter_id: string | null; notas: string; archivada: boolean; link_enviado_en: string | null; agendo_en: string | null; lead_id: string | null;
}
export interface Adjunto { tipo: 'image' | 'video' | 'audio' | 'sticker' | 'file'; url: string | null; path?: string; nombre?: string | null; i: number }
export interface Mensaje {
  id: string; conversacion_id: string; de: De; autor_nombre: string | null; texto: string; adjuntos: Adjunto[]; botones: string[]; plantilla: string | null;
  responde_a: string | null; reacciones: { emoji: string; de: 'lead' | 'equipo' }[]; en: string; entregado_en: string | null; leido_en: string | null;
  editado: boolean; borrado: boolean; sin_contenido: boolean; estado: 'enviando' | 'enviado' | 'fallo'; error: string | null; clave: string | null;
}
export interface Config {
  cuenta_id: string | null; numero: string | null; nombre: string | null; estado: 'sin_conectar' | 'importando' | 'conectada' | 'pausada'; importado: number; sincronizado_en: string | null; aviso: string | null;
  hora_desde: string; hora_hasta: string; meta_minutos: number; agenda_links: string[]; analisis_auto: boolean; analisis_por_dia: number;
}
export interface Metricas {
  chats: number; escribieron: number; atendidos: number; siguieron: number; saludados: number; saludados_contestaron: number; calificados: number; links: number; agendados: number; con_lead: number;
  primera_mediana: number | null; primeras: number; primeras_en_meta: number; respuesta_mediana: number | null; meta_minutos: number; etapas: Partial<Record<Etapa, number>>;
  dias: { dia: string; chats: number; agendados: number; mediana: number | null }[]; horas: number[];
  equipo: { quien: string; respuestas: number; chats: number; mediana: number | null }[]; plantillas: number; automaticos: number; a_mano: number; esperando: number; por_vencer: number;
}
export interface PlantillaWa { nombre: string; idioma: string; categoria: string; texto: string; variables: number }

const rpc = async <T = void>(fn: string, args: Record<string, unknown> = {}) => unwrap(await supabase.rpc(fn, args)) as T;

// ---------- Chats ----------
export type Filtro = 'todos' | 'esperan' | 'sin_leer' | 'agendados' | 'archivados';
const buscable = (t: string) => t.trim().replace(/^[@+]/, '').replace(/[%_,()\\"]/g, ' ').trim();
export async function fetchChats(filtro: Filtro, busca: string, limite: number) {
  let q = supabase.from('wa_conversaciones').select('*').eq('archivada', filtro === 'archivados');
  if (filtro === 'sin_leer') q = q.gt('sin_leer', 0);
  if (filtro === 'esperan') q = q.eq('ultimo_de', 'lead').neq('etapa', 'descartado').eq('grupo', false).gt('ultimo_lead_en', new Date(Date.now() - 7 * 86_400_000).toISOString());
  if (filtro === 'agendados') q = q.eq('etapa', 'agendado');
  const t = buscable(busca), tel = t.replace(/\D/g, '');
  if (t) q = q.or([`contacto.ilike.%${t}%`, `nombre.ilike.%${t}%`, `usuario.ilike.%${t}%`, ...(tel.length >= 3 ? [`telefono.ilike.%${tel}%`] : [])].join(','));
  return unwrap(await q.order('ultimo_en', { ascending: false, nullsFirst: false }).limit(limite)) as Chat[];
}
export const fetchChat = async (id: string) => unwrap(await supabase.from('wa_conversaciones').select('*').eq('id', id).maybeSingle()) as Chat | null;
export const fetchMensajes = async (chat: string, limite: number) => (unwrap(await supabase.from('wa_mensajes').select('*').eq('conversacion_id', chat).order('en', { ascending: false }).limit(limite)) as Mensaje[]).reverse();
export const marcarVisto = (chat: string, visto = true) => rpc('wa_visto', { p_conv: chat, p_visto: visto });
export const guardarFicha = (chat: string, p: Partial<Pick<Chat, 'etapa' | 'notas' | 'setter_id' | 'archivada' | 'contacto'>>) => rpc('wa_ficha', { p_conv: chat, p });
export interface LeadDelChat { lead_id: string; id: string | null; nombre: string; email: string | null; instagram: string | null; etapa: string | null; fuente: string | null; lanzamiento: string | null }
export const fetchLeadDelChat = (chat: string) => rpc<LeadDelChat | null>('wa_lead', { p_conv: chat });
export const fetchConfig = async () => unwrap(await supabase.from('wa_config').select('*').single()) as Config;
export const guardarConfig = (p: Partial<Config>) => rpc('wa_configurar', { p });
export const fetchMetricas = (r: Rango) => rpc<Metricas>('wa_metricas', { p_desde: r.desde, p_hasta: r.hasta });

// ---------- La función ----------
export async function llamar<T = { ok: true }>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('whatsapp', { body: { action, ...extra } });
  if (error) {
    const res = (error as { context?: Response }).context;
    const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) : null;
    throw new Error(body?.error ?? 'No se pudo conectar. Probá de nuevo en un momento.');
  }
  return data as T;
}
export interface PorMandar {
  clave: string; texto: string; responde_a?: string | null; archivo?: File | null; adjunto?: { path: string; tipo: string; nombre?: string };
  plantilla?: { nombre: string; idioma: string; variables: string[] } | null;
}
/** Lo que WhatsApp acepta para mandar, y hasta cuánto pesa. */
export const ACEPTA = 'image/jpeg,image/png,video/mp4,video/3gpp,audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr,application/pdf';
const PESO: Record<string, number> = { image: 5, video: 16, audio: 16, application: 100 };
export const NO_ACEPTA = 'WhatsApp acepta fotos JPG o PNG, videos MP4, audios (OGG, MP3, M4A, AAC) y PDF.';
/** Sube el archivo (una sola vez) y manda. Con la misma clave, reintentar no manda dos veces. */
export async function enviar(chat: string, m: PorMandar) {
  if (m.archivo && !m.adjunto) {
    const clase = m.archivo.type.split('/')[0];
    if (!ACEPTA.split(',').includes(m.archivo.type)) throw new Error(NO_ACEPTA);
    if (m.archivo.size > (PESO[clase] ?? 0) * 1024 * 1024) throw new Error(`WhatsApp acepta hasta ${PESO[clase]} MB para ese tipo de archivo.`);
    const s = await llamar<{ path: string; token: string; tipo: string }>('adjunto', { tipo: m.archivo.type });
    const { error } = await supabase.storage.from('wa-adjuntos').uploadToSignedUrl(s.path, s.token, m.archivo, { contentType: m.archivo.type });
    if (error) throw new Error('No se pudo subir el archivo.');
    m.adjunto = { path: s.path, tipo: s.tipo, nombre: m.archivo.name };
  }
  return llamar<{ ok: true; id: string }>('enviar', {
    chat, clave: m.clave, texto: m.texto, responde_a: m.responde_a ?? null, ...(m.adjunto ? { adjunto: m.adjunto } : {}), ...(m.plantilla ? { plantilla: m.plantilla } : {}),
  });
}
export const reaccionar = (chat: string, mensaje: string, emoji: string | null) => llamar('reaccionar', { chat, mensaje, emoji });
export const traerMedia = (chat: string, mensaje: string, i: number) => llamar<{ url: string }>('media', { chat, mensaje, i });
export const fetchPlantillas = async () => (await llamar<{ plantillas: PlantillaWa[] }>('plantillas')).plantillas;

// ---------- Script, análisis y resumen: los mismos de Dm Instagram, con sus propias tablas ----------
export const fetchScripts = async () => unwrap(await supabase.from('wa_scripts').select('*').order('vigente_desde', { ascending: false })) as Script[];
export const guardarScript = (p: Partial<Script>) => rpc<string>('wa_script_guardar', { p });
export const borrarScript = (id: string) => rpc('wa_script_borrar', { p_id: id });
export const fetchAnalisis = async (chat: string) => unwrap(await supabase.from('wa_analisis').select('*').eq('conversacion_id', chat).maybeSingle()) as Analisis | null;
export type AnalisisConChat = Analisis & { chat: Pick<Chat, 'id' | 'nombre' | 'usuario' | 'telefono' | 'contacto' | 'foto' | 'etapa' | 'empezo_en'> };
export const fetchAnalizados = async (r: Rango) => unwrap(await supabase.from('wa_analisis').select('*, chat:wa_conversaciones!inner(id, nombre, usuario, telefono, contacto, foto, etapa, empezo_en)').eq('estado', 'listo')
  .gte('chat.empezo_en', `${r.desde}T03:00:00Z`).lt('chat.empezo_en', `${sumarDias(r.hasta, 1)}T03:00:00Z`).order('analizado_en', { ascending: false }).limit(200)) as unknown as AnalisisConChat[];
export const fetchResumen = async (semana: string) => unwrap(await supabase.from('wa_resumenes').select('*').eq('semana', semana).maybeSingle()) as Resumen | null;
export const fetchScriptMetricas = (r: Rango) => rpc<ScriptMetricas>('wa_script_metricas', { p_desde: r.desde, p_hasta: r.hasta });

/** Los chats que antes hablaron por Instagram: el mismo lead, por el teléfono que dejó en Leads. */
export interface DesdeInstagram { conversacion_id: string; dm_id: string; usuario: string | null; empezo_en: string }
export const fetchDesdeInstagram = async (chats: string[]) => (chats.length ? await rpc<DesdeInstagram[]>('wa_desde_instagram', { p_convs: chats }) : []);

// ---------- Textos ----------
/** "+54 9 11 2345-6789" para Argentina; el resto, con el + y separado de a grupos. */
export function telefonoLindo(t: string | null) {
  if (!t) return '';
  const m = /^549(11|\d{3})(\d{3,4})(\d{4})$/.exec(t);
  if (m) return `+54 9 ${m[1]} ${m[2]}-${m[3]}`;
  return `+${t.replace(/(\d{2})(\d{2,3})(\d{3,4})(\d+)/, '$1 $2 $3 $4')}`;
}
/** Como en WhatsApp: el nombre con que lo agendaron; si no, el de su perfil; si no, el número. */
export const nombreDe = (c: Pick<Chat, 'nombre' | 'telefono' | 'usuario' | 'contacto'>) => c.contacto || c.nombre || (c.telefono ? telefonoLindo(c.telefono) : c.usuario ? c.usuario : 'Contacto de WhatsApp');
/** Para el avatar compartido con Dm Instagram. */
export const paraAvatar = (c: Chat) => ({ nombre: nombreDe(c), usuario: null, foto: c.foto });
export const enlaceWa = (t: string | null) => (t ? `https://wa.me/${t}` : null);

const H = 3_600_000;
/** WhatsApp deja mandar texto libre hasta 24 horas después de lo último que escribió el lead. Después, solo plantillas. */
export function ventana(ultimoLead: string | null, ahora = Date.now()): { estado: 'libre' | 'plantilla'; vence: number | null } {
  if (!ultimoLead) return { estado: 'plantilla', vence: null };
  const t = Date.parse(ultimoLead) + 24 * H;
  return ahora < t ? { estado: 'libre', vence: t } : { estado: 'plantilla', vence: null };
}
