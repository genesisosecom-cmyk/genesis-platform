// Lead magnets: todos los recursos que se le pasan a la gente, con su link.
// Los de los trial reels salen de lo que ya guarda la carga de cada día (content_trials.lead_nombre y lead_url):
// el de mañana aparece solo. En lead_magnets están los que se cargan a mano y lo que se corrige de uno de los reels.
import { supabase, unwrap } from '../lib/supabase';
import { todayISO } from '../lib/format';
import { all, postTitle, type SocialPost } from './social';
import type { ContentPiece } from './api';

/** Una fila de la tabla lead_magnets. */
export interface LeadMagnetRow {
  id: string;
  nombre: string;
  tema: string;
  palabra: string | null;
  url: string;
  fecha: string;
  mensaje: string;
  /** El link con el que lo cargaron los reels, si es la corrección de uno de ellos. Null: cargado a mano. */
  origen_url: string | null;
}
export type LeadMagnetInput = Pick<LeadMagnetRow, 'nombre' | 'tema' | 'palabra' | 'url' | 'fecha' | 'mensaje'>;

export interface MagnetReel { id: string; titulo: string; estado: 'subido' | 'programado' | 'sin-salir'; fecha: string | null; url: string | null }
export interface LeadMagnet extends LeadMagnetInput {
  key: string;
  /** Su fila en la tabla, si tiene. */
  rowId: string | null;
  /** Vino de los trial reels: este es el link con el que se cargó. */
  origen: string | null;
  reels: MagnetReel[];
}
export interface TrialLead { piece_id: string; dia: string | null; orden: number | null; lead_nombre: string; lead_url: string | null }
export type TrialPiece = Pick<ContentPiece, 'id' | 'title' | 'status' | 'publish_at' | 'keyword' | 'url'>;
export type ReelPost = Pick<SocialPost, 'id' | 'url' | 'body' | 'published_at' | 'piece_id'>;

/** El mismo archivo con otra cola en la dirección (?usp=sharing, #…) es el mismo recurso. */
export const baseUrl = (u: string) => u.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
export const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const local = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** ¿La descripción pide comentar esa palabra? "Comentame “PLAYBOOK” y te mando…" */
export const pideComentar = (body: string, palabra: string) =>
  new RegExp(`coment\\w*\\s+(?:la palabra\\s+)?["“”'‘’]*\\s*${esc(plano(palabra.trim()))}(?![a-z0-9ñ])`).test(plano(body));

const orden: Record<MagnetReel['estado'], number> = { programado: 0, subido: 1, 'sin-salir': 2 };

/** Junta lo de los reels con lo cargado a mano. Un recurso por link. */
export function juntar({ trials, pieces, temas, rows, posts }: { trials: TrialLead[]; pieces: TrialPiece[]; temas: Map<string, string>; rows: LeadMagnetRow[]; posts: ReelPost[] }): LeadMagnet[] {
  const pieza = new Map(pieces.map((p) => [p.id, p]));
  const grupos = new Map<string, TrialLead[]>();
  for (const t of trials) {
    if (!t.lead_url || !pieza.has(t.piece_id) || pieza.get(t.piece_id)!.status === 'descartado') continue;
    const k = baseUrl(t.lead_url);
    grupos.set(k, [...(grupos.get(k) ?? []), t]);
  }

  const out: LeadMagnet[] = [];
  const usadas = new Set<string>();
  for (const [k, ts] of grupos) {
    // Los nuevos del día mandan sobre las réplicas (4 a 6), que van con el recurso de otro día.
    const nuevos = ts.filter((t) => (t.orden ?? 0) <= 3);
    const guia = [...(nuevos.length ? nuevos : ts)].sort((a, b) => (a.dia ?? '9').localeCompare(b.dia ?? '9'))[0];
    const reels = ts.map((t): MagnetReel => {
      const p = pieza.get(t.piece_id)!;
      return { id: p.id, titulo: p.title, estado: p.status === 'publicado' ? 'subido' : p.status === 'programado' ? 'programado' : 'sin-salir', fecha: p.publish_at, url: p.url };
    });
    const enUso = reels.filter((r) => r.estado !== 'sin-salir' && r.fecha).map((r) => local(r.fecha!)).sort();
    const row = rows.find((r) => r.origen_url && baseUrl(r.origen_url) === k) ?? rows.find((r) => !r.origen_url && baseUrl(r.url) === k);
    if (row) usadas.add(row.id);
    const palabras = [...new Set(ts.map((t) => pieza.get(t.piece_id)!.keyword?.trim()).filter((x): x is string => !!x))];
    out.push({
      key: k, rowId: row?.id ?? null, origen: guia.lead_url!,
      nombre: row?.nombre ?? (guia.lead_nombre.trim() || 'Lead magnet sin nombre'),
      tema: row?.tema ?? (guia.dia ? temas.get(guia.dia) ?? '' : ''),
      palabra: row ? row.palabra : palabras[0] ?? null,
      url: row?.url ?? guia.lead_url!,
      // El último día que salió con un reel: así el que piden hoy queda arriba.
      fecha: enUso.at(-1) ?? guia.dia ?? todayISO(),
      mensaje: row?.mensaje ?? '',
      reels,
    });
  }

  const deTrial = new Set(trials.map((t) => t.piece_id));
  for (const r of rows) {
    if (usadas.has(r.id)) continue;
    const reels = r.palabra ? posts.filter((p) => !(p.piece_id && deTrial.has(p.piece_id)) && pideComentar(p.body, r.palabra!))
      .map((p): MagnetReel => ({ id: p.id, titulo: postTitle(p as SocialPost), estado: 'subido', fecha: p.published_at, url: p.url })) : [];
    out.push({ key: r.id, rowId: r.id, origen: r.origen_url, nombre: r.nombre, tema: r.tema, palabra: r.palabra, url: r.url, fecha: r.fecha, mensaje: r.mensaje, reels });
  }
  for (const m of out) m.reels.sort((a, b) => orden[a.estado] - orden[b.estado] || (b.fecha ?? '').localeCompare(a.fecha ?? ''));
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre, 'es'));
}

export async function fetchLeadMagnets(): Promise<LeadMagnet[]> {
  const [trials, pieces, dias, rows] = await Promise.all([
    all<TrialLead>((a, b) => supabase.from('content_trials').select('piece_id, dia, orden, lead_nombre, lead_url').not('lead_url', 'is', null).order('piece_id').range(a, b)),
    all<TrialPiece>((a, b) => supabase.from('content_pieces').select('id, title, status, publish_at, keyword, url').eq('format', 'trial_reel').order('id').range(a, b)),
    all<{ dia: string; tema: string }>((a, b) => supabase.from('trial_dias').select('dia, tema').order('dia').range(a, b)),
    supabase.from('lead_magnets').select('id, nombre, tema, palabra, url, fecha, mensaje, origen_url').order('fecha', { ascending: false }).limit(1000),
  ]);
  const propias = unwrap(rows) as LeadMagnetRow[];
  // Las publicaciones solo hacen falta para saber qué reels pidieron la palabra de uno cargado a mano.
  const posts = propias.some((r) => r.palabra)
    ? await all<ReelPost>((a, b) => supabase.from('social_posts').select('id, url, body, published_at, piece_id').ilike('body', '%coment%').order('id').range(a, b)).catch(() => [])
    : [];
  return juntar({ trials, pieces, temas: new Map(dias.map((d) => [d.dia, d.tema])), rows: propias, posts });
}

const limpiar = (v: LeadMagnetInput): LeadMagnetInput => ({ ...v, nombre: v.nombre.trim(), tema: v.tema.trim(), palabra: v.palabra?.trim().toUpperCase() || null, url: v.url.trim(), mensaje: v.mensaje.trim() });
/** Guarda uno a mano, o la corrección de uno que vino de los reels (no toca los reels). */
export async function saveLeadMagnet(m: Pick<LeadMagnet, 'rowId' | 'origen'> | null, v: LeadMagnetInput) {
  const fila = limpiar(v);
  if (m?.rowId) unwrap(await supabase.from('lead_magnets').update(fila).eq('id', m.rowId).select('id').single());
  else unwrap(await supabase.from('lead_magnets').insert({ ...fila, origen_url: m?.origen ?? null }).select('id').single());
}
export const removeLeadMagnet = async (id: string) => { unwrap(await supabase.from('lead_magnets').delete().eq('id', id)); };

/** Qué se abre del otro lado, para reconocerlo de un vistazo. */
export function tipoDe(url: string) {
  const u = baseUrl(url).toLowerCase();
  if (/\.pdf$/.test(u)) return 'PDF';
  if (/^https:\/\/docs\.google\.com\/document\//.test(u)) return 'Google Doc';
  if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(u)) return 'Planilla';
  if (/^https:\/\/drive\.google\.com\//.test(u)) return 'Drive';
  if (/^https:\/\/(www\.)?(youtube\.com|youtu\.be|loom\.com)\//.test(u)) return 'Video';
  return 'Página';
}
/** Lo que se pega en WhatsApp: el mensaje y el link. */
export const conMensaje = (m: Pick<LeadMagnet, 'nombre' | 'mensaje' | 'url'>) => `${m.mensaje.trim() || `Buenas! Acá tenés lo que pediste: ${m.nombre}`}\n\n${m.url}`;
