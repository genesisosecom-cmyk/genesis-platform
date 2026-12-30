// Pipeline de contenido: los pasos de cada video, de la idea a subido.
// content_pieces.status sigue mandando (lo comparte Poppy Genesis); content_pipeline solo separa, dentro de
// «idea», los pasos de títulos y miniaturas y de preproducción. Ver supabase/migrations/20261229000000.
import { supabase, unwrap } from '../lib/supabase';
import { removeTrialFiles } from './trials';
import { fetchProduction, isLive, type ContentPiece, type ContentProduction, type PieceStatus } from './api';

export type Step = 'idea' | 'packaging' | 'preproduccion' | 'grabacion' | 'edicion' | 'programado' | 'subido';
export const STEPS: { key: Step; label: string; short: string }[] = [
  { key: 'idea', label: 'Idea', short: 'Idea' },
  { key: 'packaging', label: 'Títulos y miniaturas', short: 'Títulos' },
  { key: 'preproduccion', label: 'Preproducción', short: 'Prepro' },
  { key: 'grabacion', label: 'Grabación', short: 'Grabar' },
  { key: 'edicion', label: 'Edición', short: 'Editar' },
  { key: 'programado', label: 'Programado', short: 'Programado' },
  { key: 'subido', label: 'Subido', short: 'Subido' },
];
export const stepLabel = (s: Step) => STEPS.find((x) => x.key === s)!.label;

const LONG = ['youtube', 'flywheel'];
export const isLong = (format: string) => LONG.includes(format);
/** Títulos y miniaturas compiten solo en videos largos de YouTube: los demás formatos saltean ese paso. */
export const stepsFor = (format: string) => STEPS.filter((s) => s.key !== 'packaging' || isLong(format));

const BY_STATUS: Partial<Record<PieceStatus, Step>> = { guion: 'grabacion', grabado: 'edicion', editado: 'edicion', programado: 'programado', publicado: 'subido' };
export function stepOf(piece: Pick<ContentPiece, 'status' | 'format'>, pipe: Pick<Pipeline, 'step'> | null | undefined): Step | null {
  if (piece.status === 'descartado') return null;
  const step = BY_STATUS[piece.status] ?? pipe?.step ?? 'idea';
  return step === 'packaging' && !isLong(piece.format) ? 'idea' : step;
}
export const nextStep = (format: string, step: Step): Step | null => {
  const list = stepsFor(format);
  return list[list.findIndex((s) => s.key === step) + 1]?.key ?? null;
};

export type Slot = 'A' | 'B' | 'C';
export const SLOTS: Slot[] = ['A', 'B', 'C'];
export interface PrepItem { texto: string; listo: boolean }
export interface AbTest {
  que: 'titulos' | 'miniaturas' | 'ambos';
  desde: string | null;
  resultado: 'en_curso' | 'ganador' | 'parejo' | 'sin_definir';
  ganadora: Slot | null;
  /** % del tiempo de reproducción que se llevó cada opción, como lo muestra YouTube Studio. */
  pct: Partial<Record<Slot, number>>;
}
export const TEST_WHAT: [AbTest['que'], string][] = [['ambos', 'Títulos y miniaturas'], ['titulos', 'Solo títulos'], ['miniaturas', 'Solo miniaturas']];
export const TEST_RESULT: [AbTest['resultado'], string][] = [['en_curso', 'En curso'], ['ganador', 'Hay ganadora'], ['parejo', 'Rindieron parecido'], ['sin_definir', 'No se definió']];

export interface Pipeline {
  piece_id: string;
  step: 'idea' | 'packaging' | 'preproduccion';
  idea_source: 'poppy' | 'propia' | null;
  prep: PrepItem[];
  script_url: string | null;
  record_on: string | null;
  raw_url: string | null;
  editor: string;
  edit_due: string | null;
  test: AbTest | null;
}
export const emptyPipeline = (piece_id: string): Pipeline => ({ piece_id, step: 'idea', idea_source: null, prep: [], script_url: null, record_on: null, raw_url: null, editor: '', edit_due: null, test: null });
/** Lo que suele hacer falta para grabar. Se puede cambiar en cada video. */
export const PREP_BASE = ['Guion o puntos a decir', 'Tablero o pantalla que se muestra', 'Capturas y números', 'Cámara, luz y micrófono'];

export interface Option { id: string; piece_id: string; kind: 'titulo' | 'miniatura'; slot: Slot; body: string; image_path: string | null }
export interface StepLog { piece_id: string; step: Step | 'descartado'; entered_at: string }
export type ProductionLite = Pick<ContentProduction, 'piece_id' | 'titles' | 'thumbnails' | 'script' | 'publication'>;

export interface PipelineData {
  pipes: Map<string, Pipeline>;
  options: Option[];
  logs: StepLog[];
  production: Map<string, ProductionLite>;
}

export async function fetchPipeline(): Promise<PipelineData> {
  const [p, o, l, x] = await Promise.all([
    supabase.from('content_pipeline').select('piece_id, step, idea_source, prep, script_url, record_on, raw_url, editor, edit_due, test').limit(2000),
    supabase.from('content_options').select('id, piece_id, kind, slot, body, image_path').order('slot').limit(5000),
    supabase.from('content_steps').select('piece_id, step, entered_at').order('id').limit(10000),
    supabase.from('content_production').select('piece_id, titles, thumbnails, script, publication').limit(2000),
  ]);
  return {
    pipes: new Map((unwrap(p) as Pipeline[]).map((r) => [r.piece_id, r])),
    options: unwrap(o) as Option[],
    logs: unwrap(l) as StepLog[],
    production: new Map((unwrap(x) as ProductionLite[]).map((r) => [r.piece_id, r])),
  };
}

export const movePiece = async (id: string, step: Step) => unwrap(await supabase.rpc('content_mover', { p_piece: id, p_step: step }));
export const savePipeline = async (id: string, v: Partial<Omit<Pipeline, 'piece_id' | 'step'>>) =>
  unwrap(await supabase.from('content_pipeline').upsert({ piece_id: id, ...v }, { onConflict: 'piece_id' }));
export async function createPiece(v: { funnel_id: string; title: string; format: string; publish_at: string | null; idea_source: 'poppy' | 'propia' | null }): Promise<string> {
  const { idea_source, ...piece } = v;
  const { id } = unwrap(await supabase.from('content_pieces').insert({ ...piece, status: 'idea', job: isLong(v.format) ? 'nutricion' : 'atraccion' }).select('id').single()) as { id: string };
  if (idea_source) await savePipeline(id, { idea_source });
  return id;
}

export const saveOption = async (pieceId: string, kind: Option['kind'], slot: Slot, v: Partial<Pick<Option, 'body' | 'image_path'>>) =>
  unwrap(await supabase.from('content_options').upsert({ piece_id: pieceId, kind, slot, ...v }, { onConflict: 'piece_id,kind,slot' }));
export async function deleteOption(o: Option) {
  unwrap(await supabase.from('content_options').delete().eq('id', o.id));
  if (o.image_path) await supabase.storage.from(THUMBS).remove([o.image_path]);
}

// ---------- Miniaturas ----------

const THUMBS = 'content-thumbs';
/** Se achica a 1280 px de ancho antes de subir: es la medida de YouTube y así abre rápido en el celular. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error('No pude leer esa imagen. Probá con JPG, PNG o WebP.');
  const scale = Math.min(1, 1280 / img.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No pude preparar la imagen.'))), 'image/jpeg', 0.9));
}
export async function uploadThumb(pieceId: string, slot: Slot, file: File, previous: string | null) {
  const path = `${pieceId}/${slot}-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from(THUMBS).upload(path, await shrink(file), { contentType: 'image/jpeg' });
  if (error) throw new Error(`No se pudo subir la miniatura: ${error.message}`);
  await saveOption(pieceId, 'miniatura', slot, { image_path: path });
  if (previous) await supabase.storage.from(THUMBS).remove([previous]);
}

// ---------- Eliminar ----------

export interface DeleteInfo { concepto: boolean; guion: boolean; drive: boolean; preparacion: boolean; competencia: boolean; titulos: number; miniaturas: number; lecturas: number; leads: number; programada: boolean; trial: boolean; subiendo: boolean }

/** Qué cuelga de una pieza, leído en el momento, para decirlo antes de borrarla. */
export async function deleteInfo(id: string): Promise<DeleteInfo> {
  const [prod, options, pipe, metrics, leads, trial] = await Promise.all([
    fetchProduction(id),
    supabase.from('content_options').select('kind, body, image_path').eq('piece_id', id),
    supabase.from('content_pipeline').select('prep, script_url, record_on, raw_url, editor, edit_due, test').eq('piece_id', id).maybeSingle(),
    supabase.from('content_metrics').select('id').eq('piece_id', id),
    supabase.from('lead_launches').select('lead_id').eq('entry_content_id', id).limit(1000),
    supabase.from('content_trials').select('video_path, subida').eq('piece_id', id).maybeSingle(),
  ]);
  const opts = unwrap(options) as Pick<Option, 'kind' | 'body' | 'image_path'>[];
  const p = unwrap(pipe) as Partial<Pipeline> | null;
  // Lo elegido para competir suele venir de Poppy: se cuenta una sola vez.
  const cuantos = (kind: Option['kind'], poppy: string[]) => new Set([...opts.filter((o) => o.kind === kind).map((o, i) => o.body.trim() || `imagen ${i}`), ...poppy.map((t) => t.trim())]).size;
  return {
    concepto: Boolean(prod?.concept.trim()),
    guion: Boolean(prod?.script.length || p?.script_url),
    drive: Boolean(prod?.drive_url || [p?.raw_url, p?.script_url].some((u) => u?.includes('google.com'))),
    preparacion: Boolean(p?.prep?.length || p?.record_on || p?.raw_url || p?.editor || p?.edit_due),
    competencia: Boolean(p?.test),
    titulos: cuantos('titulo', (prod?.titles ?? []).map((t) => t.texto)),
    miniaturas: cuantos('miniatura', (prod?.thumbnails ?? []).map((t) => t.idea)),
    lecturas: (unwrap(metrics) as unknown[]).length,
    leads: (unwrap(leads) as unknown[]).length,
    programada: isLive(prod?.publication),
    trial: Boolean((unwrap(trial) as { video_path: string | null } | null)?.video_path),
    subiendo: ['subiendo', 'revisar'].includes((trial.data as { subida: string } | null)?.subida ?? ''),
  };
}

/**
 * Elimina la pieza. La base borra con ella su producción, pipeline, títulos y miniaturas, pasos y lecturas
 * (on delete cascade) y deja las publicaciones de las redes y los leads, sin la pieza. Las imágenes subidas
 * no cuelgan de la base: se borran acá. `restos` avisa si alguna no se pudo borrar.
 */
export async function removePiece(id: string): Promise<{ restos: boolean }> {
  if (isLive((await fetchProduction(id))?.publication)) throw new Error('Está programada en Zernio. Cancelala primero desde Poppy Genesis.');
  const bucket = supabase.storage.from(THUMBS);
  const files = await bucket.list(id, { limit: 1000 });
  if (files.error) throw new Error(`No pude leer sus miniaturas y no se borró nada: ${files.error.message}`);
  const trial = unwrap(await supabase.from('content_trials').select('video_path, portada_path').eq('piece_id', id).maybeSingle()) as { video_path: string | null; portada_path: string | null } | null;
  const gone = unwrap(await supabase.from('content_pieces').delete().eq('id', id).select('id')) as { id: string }[];
  if (!gone.length) throw new Error('No se eliminó: ya no está, o tu usuario no puede borrarla. Recargá la página.');
  const paths = (files.data ?? []).map((f) => `${id}/${f.name}`);
  const quedaVideo = trial ? await removeTrialFiles(trial) : false;
  return { restos: (paths.length > 0 && Boolean((await bucket.remove(paths)).error)) || quedaVideo };
}

/** Links firmados por una hora. */
export async function thumbUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(THUMBS).createSignedUrls(paths, 3600);
  if (error) throw error;
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl]));
}
