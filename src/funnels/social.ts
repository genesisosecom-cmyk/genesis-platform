// Publicaciones y métricas de Instagram y YouTube. Las trae la función social-metrics desde Zernio;
// acá solo se leen. Un dato que la red no da viene en null y se muestra como «Sin dato», nunca como 0.
import { supabase, unwrap } from '../lib/supabase';

export type Network = 'instagram' | 'youtube';
export const NETWORKS: [Network, string][] = [['instagram', 'Instagram'], ['youtube', 'YouTube']];

export interface SocialAccount {
  id: string;
  platform: Network;
  username: string;
  display_name: string | null;
  picture_url: string | null;
  profile_url: string | null;
  visible: boolean;
  needs_reconnection: boolean;
  followers: number | null;
  connected_at: string | null;
}
export interface SocialPost {
  id: string;
  account_id: string;
  platform: Network;
  url: string | null;
  body: string;
  thumbnail_url: string | null;
  media_type: string | null;
  duration_s: number | null;
  published_at: string | null;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
  engagement_rate: number | null;
  avg_watch_ms: number | null;
  total_watch_ms: number | null;
  skip_rate: number | null;
  sync_status: string;
  metrics_at: string | null;
  piece_id: string | null;
}
export interface SocialDay {
  account_id: string;
  day: string;
  followers: number | null;
  views: number | null;
  watch_minutes: number | null;
  subs_gained: number | null;
  subs_lost: number | null;
}
export interface SocialData {
  accounts: SocialAccount[];
  posts: SocialPost[];
  days: SocialDay[];
  sync: { ok_at: string | null; error: string | null } | null;
}

/** La API devuelve hasta 1000 filas por pedido: se piden de a tandas. */
export async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const part = unwrap(await page(from, from + 999)) as T[];
    rows.push(...part);
    if (part.length < 1000) return rows;
  }
}

export async function fetchSocial(): Promise<SocialData> {
  const [accounts, posts, days, sync] = await Promise.all([
    supabase.from('social_accounts').select('id, platform, username, display_name, picture_url, profile_url, visible, needs_reconnection, followers, connected_at').order('platform'),
    all<SocialPost>((a, b) => supabase.from('social_posts').select('id, account_id, platform, url, body, thumbnail_url, media_type, duration_s, published_at, views, reach, impressions, likes, comments, shares, saves, follows, engagement_rate, avg_watch_ms, total_watch_ms, skip_rate, sync_status, metrics_at, piece_id').order('published_at', { ascending: false }).order('id').range(a, b)),
    all<SocialDay>((a, b) => supabase.from('social_days').select('account_id, day, followers, views, watch_minutes, subs_gained, subs_lost').order('day').order('account_id').range(a, b)),
    supabase.from('social_sync').select('ok_at, error').maybeSingle(),
  ]);
  return { accounts: unwrap(accounts) as SocialAccount[], posts, days, sync: unwrap(sync) as SocialData['sync'] };
}

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('social-metrics', { body: { action, ...extra } });
  if (error) {
    const res = (error as { context?: Response }).context;
    const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) : null;
    throw new Error(body?.error ?? 'No se pudo conectar. Probá de nuevo en un rato.');
  }
  return data as T;
}
export const socialStatus = () => call<{ clave: boolean }>('estado');
export const loadAccounts = () => call<{ ok: true }>('cuentas');
export const syncSocial = () => call<{ ok: true; publicaciones?: number; en_curso?: boolean }>('sync');

// ---------- Detalle de una publicación: se lee en vivo y no se guarda ----------
/** `video` en null: la red no entregó el archivo (pasa con reels que usan música con derechos). */
export interface PostMedia { tipo: 'video' | 'imagen'; video: string | null; imagen: string | null }
export interface PostComment {
  id: string;
  autor: string;
  foto: string | null;
  texto: string;
  fecha: string | null;
  me_gusta: number | null;
  imagen: string | null;
  propio: boolean;
  oculto: boolean;
  total_respuestas: number | null;
  hay_mas: boolean;
  respuestas: PostComment[];
}
export interface CommentPage { comentarios: PostComment[]; cursor: string | null }
export const fetchPostMedia = async (id: string) => (await call<{ medios: PostMedia[] }>('medios', { id })).medios;
export const fetchPostComments = (id: string, at: { cursor?: string | null; padre?: string } = {}) => call<CommentPage>('comentarios', { id, ...at });

export const setAccountVisible = async (id: string, visible: boolean) => unwrap(await supabase.from('social_accounts').update({ visible }).eq('id', id));
export const linkPost = async (postId: string, pieceId: string | null) => unwrap(await supabase.from('social_posts').update({ piece_id: pieceId }).eq('id', postId));

/** Me gusta + comentarios + compartidos + guardados. Null si la red no dio ninguno. */
export const interactions = (p: SocialPost) => {
  const v = [p.likes, p.comments, p.shares, p.saves].filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};
/** Suma solo lo que tiene dato. Null si no hay ninguno. */
export const total = (values: (number | null)[]) => {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};
export const postTitle = (p: SocialPost) => p.body.split('\n').find((l) => l.trim())?.trim() || (p.platform === 'youtube' ? 'Video sin título' : 'Publicación sin texto');
export const postKind = (p: SocialPost) =>
  p.platform === 'youtube' ? (p.url?.includes('/shorts/') ? 'Short' : 'Video') : p.url?.includes('/reel') || p.media_type === 'video' ? 'Reel' : p.media_type === 'carousel' ? 'Carrusel' : 'Post';
/** El código de la publicación en su red: el del link de Instagram o el id del video de YouTube. */
export const postCode = (p: SocialPost) =>
  (p.platform === 'youtube' ? p.url?.match(/(?:v=|shorts\/|youtu\.be\/|live\/)([\w-]{11})/)?.[1] ?? p.id.slice(p.id.indexOf(':') + 1) : p.url?.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/)?.[1]) || null;
