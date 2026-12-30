// Trial reels: lo que lleva cada uno y cómo viene su subida a Instagram. La base decide qué sale y cuándo
// (supabase/migrations/20261230000000_trial_reels.sql y 20261231000000_trial_replicas.sql); la función trial-reels habla con Zernio.
import { supabase, unwrap } from '../lib/supabase';
import type { ContentPiece } from './api';

export interface TrialCheck { punto: string; paso: boolean; nota?: string }
export interface TrialTexts { publica?: string; privado?: string; boton?: string; seguir?: string; boton_sigo?: string; no_sigue?: string; mensaje?: string; boton_link?: string; seguimiento?: string }
/** Lo que se le pide a quien todavía no sigue la cuenta. Sin `seguir`, el link sale sin mirar si sigue. */
export const FOLLOW: TrialTexts = {
  seguir: 'Para pasartelo me tenes que seguir, si no no funciona la automatización jajajja',
  boton_sigo: 'Ya te sigo',
  no_sigue: 'Todavía no me aparece que me sigas. Fijate y volvé a tocar el botón.',
};
export interface Trial {
  piece_id: string;
  dia: string | null;
  /** 1 a 3: los nuevos del día. 4 a 6: réplicas de un ganador. */
  orden: number | null;
  replica_de: string | null;
  angulo: string;
  video_path: string | null;
  video_info: { duracion_s?: number; ancho?: number; alto?: number; bytes?: number };
  portada_path: string | null;
  portada_ms: number;
  descripcion: string;
  guion: string;
  lead_nombre: string;
  lead_url: string | null;
  respuesta: 'zernio' | 'manychat' | 'ninguna';
  respuesta_estado: 'falta' | 'lista' | 'activa' | 'fallo';
  respuesta_error: string | null;
  textos: TrialTexts;
  criterio: { paso: boolean; resumen?: string; puntos?: TrialCheck[] } | null;
  aprobado_en: string | null;
  subida: 'pendiente' | 'subiendo' | 'subida' | 'fallo' | 'revisar';
  subida_en: string | null;
  subida_error: string | null;
}
export interface TrialConfig { auto: boolean; horas: string[]; horas_replicas: string[]; graduacion: 'MANUAL' | 'SS_PERFORMANCE' }
export interface TrialDay { dia: string; tema: string; completo_en: string | null }
export interface TrialData { config: TrialConfig; days: TrialDay[]; trials: Map<string, Trial> }

export const isReplica = (t: Trial) => (t.orden ?? 0) > 3;
/** Las réplicas que se hicieron de un reel, si ganó. */
export const replicasOf = (id: string, d: TrialData) => [...d.trials.values()].filter((t) => t.replica_de === id).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));

export const emptyTrial = (piece_id: string): Trial => ({
  piece_id, dia: null, orden: null, replica_de: null, angulo: '', video_path: null, video_info: {}, portada_path: null, portada_ms: 0, descripcion: '', guion: '', lead_nombre: '', lead_url: null,
  respuesta: 'ninguna', respuesta_estado: 'falta', respuesta_error: null, textos: {}, criterio: null, aprobado_en: null, subida: 'pendiente', subida_en: null, subida_error: null,
});

export async function fetchTrials(): Promise<TrialData> {
  const [c, d, t] = await Promise.all([
    supabase.from('trial_config').select('auto, horas, horas_replicas, graduacion').maybeSingle(),
    supabase.from('trial_dias').select('dia, tema, completo_en').order('dia', { ascending: false }).limit(60),
    supabase.from('content_trials').select('piece_id, dia, orden, replica_de, angulo, video_path, video_info, portada_path, portada_ms, descripcion, guion, lead_nombre, lead_url, respuesta, respuesta_estado, respuesta_error, textos, criterio, aprobado_en, subida, subida_en, subida_error').order('created_at', { ascending: false }).limit(1000),
  ]);
  const config = (unwrap(c) as TrialConfig | null) ?? { auto: false, horas: ['12:00', '16:00', '20:00'], horas_replicas: ['14:00', '18:00', '22:00'], graduacion: 'MANUAL' };
  return { config: { ...config, horas: config.horas.map((h) => h.slice(0, 5)), horas_replicas: config.horas_replicas.map((h) => h.slice(0, 5)) }, days: unwrap(d) as TrialDay[], trials: new Map((unwrap(t) as Trial[]).map((x) => [x.piece_id, x])) };
}

export const saveTrial = async (id: string, v: Partial<Omit<Trial, 'piece_id' | 'criterio' | 'subida'>>) => unwrap(await supabase.rpc('trial_guardar', { p_piece: id, p: v }));
export const scheduleTrial = async (id: string, at: string | null) => unwrap(await supabase.rpc('trial_programar', { p_piece: id, p_cuando: at }));
export const resolveTrial = async (id: string, out: boolean, url?: string) => unwrap(await supabase.rpc('trial_resolver', { p_piece: id, p_salio: out, p_url: url ?? null }));
export const configureTrials = async (v: Partial<TrialConfig>) => unwrap(await supabase.rpc('trial_configurar', { p: v }));
export const setTrialTheme = async (day: string, theme: string) => unwrap(await supabase.rpc('trial_tema', { p_dia: day, p_tema: theme }));

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('trial-reels', { body: { action, ...extra } });
  if (error) {
    const res = (error as { context?: Response }).context;
    const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) : null;
    throw new Error(body?.error ?? 'No se pudo conectar. Fijate en unos minutos cómo quedó antes de volver a tocar.');
  }
  return data as T;
}
export const uploadStatus = () => call<{ clave: boolean; cuenta: string | null; cuentas: number; reconectar: boolean }>('estado');
/** Primero la deja programada para ahora y después la sube: si algo se corta, el reloj la termina. */
export async function uploadNow(id: string) {
  await scheduleTrial(id, null);
  return call<{ subida: Trial['subida']; error: string | null }>('subir', { id });
}
export const retryReply = (id: string) => call<{ respuesta: string }>('reintentar_respuesta', { id });

// ---------- Archivos ----------
const BUCKET = 'trial-reels';
const MAX = 50 * 1024 * 1024;
export async function trialUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) throw error;
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl]));
}
/** Lee medidas y duración antes de subir: Instagram lo rechazaría igual, pero recién a la hora de salir. */
const readVideo = (file: File) => new Promise<Trial['video_info']>((ok, no) => {
  const v = document.createElement('video');
  const url = URL.createObjectURL(file);
  v.preload = 'metadata';
  v.onloadedmetadata = () => { URL.revokeObjectURL(url); ok({ duracion_s: Math.round(v.duration * 10) / 10, ancho: v.videoWidth, alto: v.videoHeight, bytes: file.size }); };
  v.onerror = () => { URL.revokeObjectURL(url); no(new Error('No pude leer ese video. Tiene que ser MP4.')); };
  v.src = url;
});
export async function uploadTrialVideo(id: string, file: File) {
  if (file.type !== 'video/mp4') throw new Error('El video tiene que ser MP4.');
  if (file.size > MAX) throw new Error('El video pesa más de 50 MB. Exportalo más liviano.');
  const info = await readVideo(file);
  if (!info.ancho || !info.alto || Math.abs(info.ancho / info.alto - 9 / 16) > 0.02) throw new Error(`Es de ${info.ancho} x ${info.alto}. Tiene que ser vertical, 1080 x 1920.`);
  if ((info.duracion_s ?? 0) < 3) throw new Error('Dura menos de 3 segundos: Instagram no lo acepta.');
  const path = `a-mano/${id}/${Date.now()}.mp4`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: 'video/mp4' });
  if (error) throw new Error(`No se pudo subir el video: ${error.message}`);
  await saveTrial(id, { video_path: path, video_info: info, portada_path: null, portada_ms: 0 });
}
export const removeTrialFiles = async (t: Pick<Trial, 'video_path' | 'portada_path'>) => {
  const paths = [t.video_path, t.portada_path].filter((p): p is string => !!p);
  return paths.length > 0 && Boolean((await supabase.storage.from(BUCKET).remove(paths)).error);
};

// ---------- Cómo viene ----------
/** Lo que le falta para salir sola. Igual que private.trial_falta en la base. */
export function missing(t: Trial, keyword: string | null): string[] {
  const no = (v: string | null | undefined) => !v?.trim();
  return [
    !t.video_path && 'el video',
    no(t.descripcion) && 'la descripción',
    t.respuesta !== 'ninguna' && no(keyword) && 'la palabra',
    t.respuesta === 'zernio' && !t.lead_url && 'el link del lead magnet',
    t.respuesta === 'zernio' && (no(t.textos.privado) || no(t.textos.mensaje)) && 'los textos de la respuesta',
    t.respuesta === 'manychat' && !['lista', 'activa'].includes(t.respuesta_estado) && 'la respuesta en ManyChat',
  ].filter((x): x is string => !!x);
}
const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
export const LATE_MS = 6 * 3_600_000;
const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
/** "hoy 16:00", "mañana 12:00", "el 3 ene 12:00". */
export function when(iso: string, now = new Date()) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const label = day(d) === day(now) ? 'hoy' : day(d) === day(tomorrow) ? 'mañana' : day(d) === day(yesterday) ? 'ayer' : `el ${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}`;
  return `${label} ${time}`;
}

export interface TrialState { tone: 'ok' | 'warn' | 'bad' | 'accent' | 'muted'; label: string; detail: string; kind: 'subida' | 'subiendo' | 'fallo' | 'revisar' | 'cola' | 'frenada' | 'incompleta' | 'lista' }
/** Una sola lectura del estado para la tarjeta, la ficha y la tira del día. */
export function trialState(piece: Pick<ContentPiece, 'status' | 'publish_at' | 'keyword'>, t: Trial, c: TrialConfig, now = Date.now()): TrialState {
  if (t.subida === 'subida') return { kind: 'subida', tone: 'ok', label: 'Subido', detail: t.subida_en ? `Salió ${when(t.subida_en)} como trial reel.` : 'Ya está en Instagram como trial reel.' };
  if (t.subida === 'subiendo') return { kind: 'subiendo', tone: 'accent', label: 'Subiendo', detail: t.subida_error ?? 'Instagram lo está procesando. Suele tardar unos minutos.' };
  if (t.subida === 'fallo') return { kind: 'fallo', tone: 'bad', label: 'No se subió', detail: t.subida_error ?? 'Instagram no lo aceptó.' };
  if (t.subida === 'revisar') return { kind: 'revisar', tone: 'warn', label: 'Fijate si salió', detail: t.subida_error ?? 'No pude confirmar si salió.' };
  const falta = missing(t, piece.keyword);
  const passed = t.criterio?.paso === true;
  if (piece.status === 'publicado') return { kind: 'subida', tone: 'ok', label: 'Subido', detail: 'Marcado como subido a mano.' };
  if (piece.status === 'programado' && piece.publish_at) {
    const at = Date.parse(piece.publish_at);
    if (at < now - LATE_MS) return { kind: 'frenada', tone: 'warn', label: 'Se le pasó la hora', detail: `Era para ${when(piece.publish_at)}. Elegí otra hora para que salga.` };
    if (t.aprobado_en) return { kind: 'cola', tone: 'accent', label: 'Programado', detail: `Sale ${when(piece.publish_at)}. Lo programaron a mano.` };
    if (!passed) return { kind: 'frenada', tone: 'warn', label: 'No sale solo', detail: t.criterio ? 'No pasó el criterio.' : 'Todavía no se revisó con el criterio.' };
    if (falta.length) return { kind: 'frenada', tone: 'warn', label: 'No sale solo', detail: `Falta ${join(falta)}.` };
    if (!c.auto) return { kind: 'frenada', tone: 'warn', label: 'En pausa', detail: 'La subida automática está en pausa. Prendela, o programalo desde acá.' };
    return { kind: 'cola', tone: 'accent', label: 'Sale solo', detail: `Sale ${when(piece.publish_at)}. Pasó el criterio.` };
  }
  if (falta.length) return { kind: 'incompleta', tone: 'muted', label: 'Incompleto', detail: `Falta ${join(falta)}.` };
  if (t.criterio && !passed) return { kind: 'frenada', tone: 'warn', label: 'No pasó el criterio', detail: t.criterio.resumen || 'No va a salir solo.' };
  return { kind: 'lista', tone: 'muted', label: 'Listo', detail: 'Programalo para que salga.' };
}
/** Motivo para no poder programarla a mano, o null. A mano alcanza con el video y la descripción. */
export const blocked = (t: Trial) => (!t.video_path ? 'Falta el video.' : !t.descripcion.trim() ? 'Falta la descripción.' : null);
