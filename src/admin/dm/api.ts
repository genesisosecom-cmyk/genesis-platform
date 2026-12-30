// Dm Instagram: tipos y pedidos. Leer es directo a la base (RLS); mandar y traer archivos, por la función dm-instagram.
import { supabase, unwrap } from '../../lib/supabase';

export type Etapa = 'nuevo' | 'conversando' | 'calificado' | 'link_enviado' | 'agendado' | 'descartado';
export type De = 'lead' | 'setter' | 'instagram' | 'manychat';
export const ETAPAS: Record<Etapa, string> = { nuevo: 'Nuevo', conversando: 'Conversando', calificado: 'Calificado', link_enviado: 'Link enviado', agendado: 'Agendó', descartado: 'Descartado' };

export interface Chat {
  id: string; usuario: string | null; nombre: string; foto: string | null; sigue: boolean | null; seguidores: number | null; verificado: boolean; link: string | null;
  empezo_en: string | null; ultimo_en: string | null; ultimo_texto: string; ultimo_de: De | null; ultimo_lead_en: string | null; sin_leer: number; visto_en: string | null;
  etapa: Etapa; setter_id: string | null; notas: string; archivada: boolean; origen: 'comentario' | 'historia' | 'seguidor' | 'directo' | null; origen_palabra: string | null; origen_pieza: string | null;
  link_enviado_en: string | null; agendo_en: string | null; lead_id: string | null; otra_app: boolean;
  /** null = según la regla; lo que decide una persona gana. */
  es_lead: boolean | null;
}
export interface Adjunto { tipo: 'image' | 'video' | 'audio' | 'share' | 'file'; url: string | null; i: number }
export interface Mensaje {
  id: string; conversacion_id: string; de: De; autor_nombre: string | null; texto: string; adjuntos: Adjunto[]; botones: string[]; historia: { tipo: 'respuesta' | 'mencion'; url: string | null } | null;
  responde_a: string | null; reacciones: { emoji: string; de: 'lead' | 'equipo' }[]; en: string; leido_en: string | null; editado: boolean; borrado: boolean; sin_contenido: boolean;
  estado: 'enviando' | 'enviado' | 'fallo'; error: string | null; clave: string | null;
}
export interface Config {
  cuenta_id: string | null; usuario: string | null; estado: 'sin_conectar' | 'importando' | 'conectada' | 'pausada'; importado: number; sincronizado_en: string | null; aviso: string | null; otra_app: boolean;
  hora_desde: string; hora_hasta: string; meta_minutos: number; agenda_links: string[]; analisis_auto: boolean; analisis_por_dia: number;
  leads_auto: boolean; no_leads: string[];
}
export interface PasoScript { id: string; titulo: string; texto: string; objetivo: string; obligatorio: boolean }
export interface Script { id: string; nombre: string; vigente_desde: string; pasos: PasoScript[]; reglas: string; que_cambio: string; creado_por: string | null; created_at: string }
export interface Citado { n: number; cita: string }
export interface Resultado {
  resumen: string; situacion: string; temperatura: 'caliente' | 'tibio' | 'frio'; por_que_temperatura: string;
  pasos: (Citado & { id: string; estado: 'hecho' | 'a_medias' | 'salteado' | 'no_llego'; nota: string })[]; cayo_en: string; por_que_se_cayo: string;
  bien: (Citado & { que: string })[]; mejorar: (Citado & { que: string; como_decirlo: string })[]; objeciones: (Citado & { objecion: string; manejo: 'bien' | 'mal' | 'no_se_trato' })[];
  reglas_rotas: (Citado & { regla: string })[]; proximo_paso: string;
}
export interface Analisis { conversacion_id: string; script_id: string | null; estado: 'pendiente' | 'analizando' | 'listo' | 'error'; hasta: string | null; puntaje: number | null; temperatura: Resultado['temperatura'] | null; cayo_en: string | null; resultado: Resultado | null; error: string | null; analizado_en: string | null }
export interface Ejemplo { chat: string; cita: string }
export interface Resumen {
  semana: string; estado: 'pendiente' | 'armando' | 'listo' | 'error'; chats: number; error: string | null;
  resultado: { resumen: string; leads: string; puntos_debiles: { titulo: string; detalle: string; que_hacer: string; ejemplos: Ejemplo[] }[]; lo_que_funciona: { titulo: string; detalle: string; ejemplos: Ejemplo[] }[]; cambios_script: { paso: string; problema: string; propuesta: string }[]; ideas_contenido: { idea: string; por_que: string }[] } | null;
}
export interface Metricas {
  chats: number; escribieron: number; atendidos: number; siguieron: number; saludados: number; saludados_contestaron: number; calificados: number; links: number; agendados: number;
  primera_mediana: number | null; primeras: number; primeras_en_meta: number; respuesta_mediana: number | null; meta_minutos: number; etapas: Partial<Record<Etapa, number>>;
  dias: { dia: string; chats: number; agendados: number; mediana: number | null }[]; horas: number[];
  origenes: { origen: NonNullable<Chat['origen']>; palabra: string | null; pieza_id: string | null; pieza: string | null; chats: number; siguieron: number; links: number; agendados: number }[];
  equipo: { quien: string; respuestas: number; chats: number; mediana: number | null }[]; automaticos: number; a_mano: number; esperando: number; por_vencer: number;
}
export interface VersionMedida { id: string; nombre: string; vigente_desde: string; chats: number; puntaje: number | null; links: number; agendados: number; pasos: { id: string; titulo: string; llegaron: number; hechos: number; a_medias: number; salteados: number; cayeron: number }[] }
export interface ScriptMetricas { analizados: number; sin_script: number; temperaturas: Partial<Record<Resultado['temperatura'], number>>; versiones: VersionMedida[] }

const rpc = async <T = void>(fn: string, args: Record<string, unknown> = {}) => unwrap(await supabase.rpc(fn, args)) as T;

// ---------- Chats ----------
export type Filtro = 'todos' | 'esperan' | 'sin_leer' | 'agendados' | 'archivados';
/** Lo que escribe el lead puede traer comas o paréntesis: se sacan, porque en la búsqueda tienen otro significado. */
const buscable = (t: string) => t.trim().replace(/^@/, '').replace(/[%_,()\\"]/g, ' ').trim();
export async function fetchChats(filtro: Filtro, busca: string, limite: number) {
  let q = supabase.from('dm_conversaciones').select('*').eq('archivada', filtro === 'archivados');
  if (filtro === 'sin_leer') q = q.gt('sin_leer', 0);
  if (filtro === 'esperan') q = q.eq('ultimo_de', 'lead').neq('etapa', 'descartado').gt('ultimo_lead_en', new Date(Date.now() - 7 * 86_400_000).toISOString());
  if (filtro === 'agendados') q = q.eq('etapa', 'agendado');
  const t = buscable(busca);
  if (t) q = q.or(`nombre.ilike.%${t}%,usuario.ilike.%${t}%`);
  return unwrap(await q.order('ultimo_en', { ascending: false }).limit(limite)) as Chat[];
}
export const fetchChat = async (id: string) => unwrap(await supabase.from('dm_conversaciones').select('*').eq('id', id).maybeSingle()) as Chat | null;
/** Los últimos `limite`, del más viejo al más nuevo. */
export const fetchMensajes = async (chat: string, limite: number) => (unwrap(await supabase.from('dm_mensajes').select('*').eq('conversacion_id', chat).order('en', { ascending: false }).limit(limite)) as Mensaje[]).reverse();
export const marcarVisto = (chat: string, visto = true) => rpc('dm_visto', { p_conv: chat, p_visto: visto });
export const guardarFicha = (chat: string, p: Partial<Pick<Chat, 'etapa' | 'notas' | 'setter_id' | 'archivada'>>) => rpc('dm_ficha', { p_conv: chat, p });
export const marcarAutomatico = (mensaje: string, automatico: boolean) => rpc<number>('dm_automatico', { p_msg: mensaje, p_automatico: automatico });
export const fetchPieza = async (id: string) => unwrap(await supabase.from('content_pieces').select('id, title, url').eq('id', id).maybeSingle()) as { id: string; title: string; url: string | null } | null;

// ---------- El lead de un chat ----------
/** Lo que Leads sabe de esta persona. null = no está en Leads. */
export interface LeadDelChat { id: string; etapa: string; email: string | null; telefono: string | null; duplicado: boolean; palabra: string | null; pieza: string | null; fuente: string | null }
export const fetchLeadDelChat = (chat: string) => rpc<LeadDelChat | null>('dm_lead', { p_conv: chat });
export const marcarLead = (chat: string, es: boolean) => rpc('dm_es_lead', { p_conv: chat, p_es: es });
/** Guarda el mail y el WhatsApp. `unido`: ya estaba cargado con ese dato y quedó en un solo lead. */
export const guardarContacto = (chat: string, email: string, telefono: string) => rpc<{ unido: boolean }>('dm_contacto', { p_conv: chat, p_email: email, p_telefono: telefono });
export interface EstadoLeads { auto: boolean; no_leads: string[]; faltan: number; cargados: number; sin_escribir: number; ciclo: string | null }
export const fetchEstadoLeads = () => rpc<EstadoLeads>('dm_leads_estado');
export const configurarLeads = (auto: boolean, noLeads: string[]) => rpc('dm_leads_configurar', { p_auto: auto, p_no_leads: noLeads });
/** Pasa a Leads los que faltan, de a tandas. */
export async function cargarLeads(avance: (n: number) => void) {
  for (let total = 0; ;) {
    const n = await rpc<number>('dm_leads_cargar', { p_max: 60 });
    if (!n) return total;
    avance(total += n);
  }
}

export const fetchConfig = async () => unwrap(await supabase.from('dm_config').select('*').single()) as Config;
export const guardarConfig = (p: Partial<Config>) => rpc('dm_configurar', { p });

// ---------- La función ----------
export async function llamar<T = { ok: true }>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('dm-instagram', { body: { action, ...extra } });
  if (error) {
    const res = (error as { context?: Response }).context;
    const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) : null;
    throw new Error(body?.error ?? 'No se pudo conectar. Probá de nuevo en un momento.');
  }
  return data as T;
}
export interface PorMandar { clave: string; texto: string; responde_a?: string | null; archivo?: File | null; adjunto?: { path: string; tipo: string } }
const PESO: Record<string, number> = { image: 8, video: 25, audio: 25 };
/** Sube el archivo (una sola vez) y manda. Con la misma clave, reintentar no manda dos veces. */
export async function enviar(chat: string, m: PorMandar) {
  if (m.archivo && !m.adjunto) {
    const clase = m.archivo.type.split('/')[0];
    if (m.archivo.size > (PESO[clase] ?? 0) * 1024 * 1024) throw new Error(PESO[clase] ? `Instagram acepta hasta ${PESO[clase]} MB.` : 'Instagram acepta fotos JPG o PNG, videos MP4 o MOV y audios M4A, AAC o WAV.');
    const s = await llamar<{ path: string; token: string; tipo: string }>('adjunto', { nombre: m.archivo.name, tipo: m.archivo.type });
    const { error } = await supabase.storage.from('dm-adjuntos').uploadToSignedUrl(s.path, s.token, m.archivo, { contentType: m.archivo.type });
    if (error) throw new Error('No se pudo subir el archivo.');
    m.adjunto = { path: s.path, tipo: s.tipo };
  }
  return llamar<{ ok: true; id: string }>('enviar', { chat, clave: m.clave, texto: m.texto, responde_a: m.responde_a ?? null, ...(m.adjunto ? { adjunto: m.adjunto } : {}) });
}
export const reaccionar = (chat: string, mensaje: string, emoji: string | null) => llamar('reaccionar', { chat, mensaje, emoji });
export const traerMedia = (chat: string, mensaje: string, i: number) => llamar<{ url: string }>('media', { chat, mensaje, i });

// ---------- Script, análisis y métricas ----------
export const fetchScripts = async () => unwrap(await supabase.from('dm_scripts').select('*').order('vigente_desde', { ascending: false })) as Script[];
export const guardarScript = (p: Partial<Script>) => rpc<string>('dm_script_guardar', { p });
export const borrarScript = (id: string) => rpc('dm_script_borrar', { p_id: id });
/** La que vale en ese momento: la última que ya empezó. `scripts` viene de la más nueva a la más vieja. */
export const vigente = (scripts: Script[], en: string | number = Date.now()) => scripts.find((s) => Date.parse(s.vigente_desde) <= new Date(en).getTime()) ?? null;
export const fetchAnalisis = async (chat: string) => unwrap(await supabase.from('dm_analisis').select('*').eq('conversacion_id', chat).maybeSingle()) as Analisis | null;
export type AnalisisConChat = Analisis & { chat: Pick<Chat, 'id' | 'nombre' | 'usuario' | 'foto' | 'etapa' | 'empezo_en'> };
export const fetchAnalizados = async (r: Rango) => unwrap(await supabase.from('dm_analisis').select('*, chat:dm_conversaciones!inner(id, nombre, usuario, foto, etapa, empezo_en)').eq('estado', 'listo')
  .gte('chat.empezo_en', `${r.desde}T03:00:00Z`).lt('chat.empezo_en', `${sumarDias(r.hasta, 1)}T03:00:00Z`).order('analizado_en', { ascending: false }).limit(200)) as unknown as AnalisisConChat[];
export const fetchResumen = async (semana: string) => unwrap(await supabase.from('dm_resumenes').select('*').eq('semana', semana).maybeSingle()) as Resumen | null;
export const fetchMetricas = (r: Rango) => rpc<Metricas>('dm_metricas', { p_desde: r.desde, p_hasta: r.hasta });
export const fetchScriptMetricas = (r: Rango) => rpc<ScriptMetricas>('dm_script_metricas', { p_desde: r.desde, p_hasta: r.hasta });

// ---------- Fechas (hora argentina) y textos ----------
export interface Rango { desde: string; hasta: string }
export const diaAR = (en: number | string = Date.now()) => new Date(new Date(en).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
export const sumarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const lunesDe = (dia: string) => sumarDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7));
const F = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', ...o });
const HORA = F({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), CORTA = F({ day: 'numeric', month: 'short' }), SEMANA = F({ weekday: 'long' });
export const hora = (iso: string) => HORA.format(new Date(iso));
export const fechaCorta = (iso: string) => CORTA.format(new Date(iso)).replace('.', '');
/** "Hoy 14:05", "Ayer 9:30", "martes 18:00", "3 dic, 18:00": el separador del chat. */
export function momento(iso: string) {
  const d = diaAR(iso), hoy = diaAR();
  const que = d === hoy ? 'Hoy' : d === sumarDias(hoy, -1) ? 'Ayer' : d > sumarDias(hoy, -7) ? SEMANA.format(new Date(iso)) : `${fechaCorta(iso)},`;
  return `${que} ${hora(iso)}`;
}
/** "ahora", "5 min", "3 h", "2 d", "4 sem": como en la lista de Instagram. */
export function hace(iso: string | null) {
  if (!iso) return '';
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  return m < 1 ? 'ahora' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : m < 10_080 ? `${Math.floor(m / 1440)} d` : `${Math.floor(m / 10_080)} sem`;
}
export const duracion = (min: number | null) => (min === null ? '—' : min < 1 ? 'menos de 1 min' : min < 60 ? `${Math.round(min)} min` : min < 1440 ? `${(min / 60).toLocaleString('es-AR', { maximumFractionDigits: 1 })} h` : `${(min / 1440).toLocaleString('es-AR', { maximumFractionDigits: 1 })} días`);

const H = 3_600_000;
export type Ventana = { estado: 'libre' | 'humana' | 'cerrada'; vence: number | null };
/** Hasta cuándo deja contestar Instagram: 24 horas, y hasta 7 días si escribe una persona. */
export function ventana(ultimoLead: string | null, ahora = Date.now()): Ventana {
  if (!ultimoLead) return { estado: 'cerrada', vence: null };
  const t = Date.parse(ultimoLead);
  return ahora < t + 24 * H ? { estado: 'libre', vence: t + 24 * H } : ahora < t + 168 * H ? { estado: 'humana', vence: t + 168 * H } : { estado: 'cerrada', vence: null };
}
export const nombreDe = (c: Pick<Chat, 'nombre' | 'usuario'>) => c.nombre || (c.usuario ? `@${c.usuario}` : 'Usuario de Instagram');
export const ORIGEN: Record<NonNullable<Chat['origen']>, string> = { comentario: 'Comentó un reel', historia: 'Contestó una historia', seguidor: 'Le escribieron primero', directo: 'Escribió directo' };
