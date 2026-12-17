// Wins y casos de éxito de los clientes, con sus capturas (bucket privado «wins»).
import { supabase, unwrap } from '../../lib/supabase';

export const WINS_BUCKET = 'wins';

export type WinKind = 'win' | 'caso_exito';
export type WinSource = 'discord' | 'escalafy' | 'whatsapp' | 'llamada' | 'otro';

export const WIN_KIND_LABEL: Record<WinKind, string> = { win: 'Win', caso_exito: 'Caso de éxito' };
export const WIN_SOURCE_LABEL: Record<WinSource, string> = {
  discord: 'Discord',
  escalafy: 'Escalafy',
  whatsapp: 'WhatsApp',
  llamada: 'Llamada',
  otro: 'Otro',
};

export interface WinImage {
  id: string;
  win_id: string;
  path: string;
  caption: string | null;
  created_at: string;
}

export interface ClientWin {
  id: string;
  client_id: string;
  kind: WinKind;
  title: string;
  description: string | null;
  achieved_on: string;
  amount: number | null;
  currency: string;
  source: WinSource | null;
  created_by_name: string | null;
  created_at: string;
  images: WinImage[];
}

export type WinInput = Pick<ClientWin, 'kind' | 'title' | 'description' | 'achieved_on' | 'amount' | 'currency' | 'source'>;

/** Etapa del cliente según sus wins: el más alto que tenga. */
export type WinStage = 'sin_resultados' | 'win' | 'caso_exito';
export const WIN_STAGE_LABEL: Record<WinStage, string> = { sin_resultados: 'Sin resultados', win: 'Win', caso_exito: 'Caso de éxito' };
export const stageOf = (wins: Pick<ClientWin, 'kind'>[]): WinStage =>
  wins.some((w) => w.kind === 'caso_exito') ? 'caso_exito' : wins.length ? 'win' : 'sin_resultados';

const SELECT = '*, images:client_win_images(*)';
const sortImages = (w: ClientWin) => ({ ...w, images: [...(w.images ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)) });

export async function fetchWins(clientId?: string): Promise<ClientWin[]> {
  let q = supabase.from('client_wins').select(SELECT).order('achieved_on', { ascending: false }).order('created_at', { ascending: false });
  if (clientId) q = q.eq('client_id', clientId);
  return (unwrap(await q) as ClientWin[]).map(sortImages);
}

export async function saveWin(clientId: string, input: WinInput, id?: string): Promise<string> {
  const row = { ...input, title: input.title.trim(), description: input.description?.trim() || null };
  if (id) {
    unwrap(await supabase.from('client_wins').update(row).eq('id', id));
    return id;
  }
  const created = unwrap(await supabase.from('client_wins').insert({ ...row, client_id: clientId }).select('id').single()) as { id: string };
  return created.id;
}

export async function deleteWin(win: ClientWin) {
  if (win.images.length) await supabase.storage.from(WINS_BUCKET).remove(win.images.map((i) => i.path));
  unwrap(await supabase.from('client_wins').delete().eq('id', win.id));
}

const safeName = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-80) || 'captura';

/** Sube capturas a <client_id>/<win_id>/<fecha>-<archivo> y las registra. */
export async function uploadWinImages(clientId: string, winId: string, files: File[]) {
  for (const file of files) {
    const path = `${clientId}/${winId}/${Date.now()}-${safeName(file.name)}`;
    const { error } = await supabase.storage.from(WINS_BUCKET).upload(path, file, { contentType: file.type || undefined });
    if (error) throw new Error(`No se pudo subir «${file.name}»: ${error.message}`);
    unwrap(await supabase.from('client_win_images').insert({ win_id: winId, path }));
  }
}

export async function deleteWinImage(img: WinImage) {
  const { error } = await supabase.storage.from(WINS_BUCKET).remove([img.path]);
  if (error) throw error;
  unwrap(await supabase.from('client_win_images').delete().eq('id', img.id));
}

/** Links firmados (1 hora) para ver las capturas; con `download` el navegador las baja. */
export async function signedUrls(paths: string[], download = false): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(WINS_BUCKET).createSignedUrls(paths, 3600, download ? { download: true } : undefined);
  if (error) throw error;
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl]));
}

export async function setClientMarketing(clientId: string, patch: { marketing_consent?: boolean; testimonial_recorded?: boolean }) {
  unwrap(await supabase.from('clients').update(patch).eq('id', clientId));
}
