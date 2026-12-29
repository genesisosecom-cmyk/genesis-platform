// Datos de la vista previa. Las piezas salen de piezas.ts; lo marcado (ejemplo) y todas las métricas son inventados.
import { PIEZAS } from './piezas';
type Fila = Record<string, any>;
const hoy = new Date();
const mas = (n: number, h = 12) => { const d = new Date(hoy); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const dia = (n: number) => mas(n).slice(0, 10);
const F = 'evergreen-organico';
const pieza = (id: string, format: string, status: string, title: string, publish_at: string | null, x: Fila = {}): Fila => ({ id, funnel_id: F, launch_id: null, week_id: null, publish_at, format, job: 'nutricion', title, subavatar: null, pain: null, angle: null, keyword: null, cta: null, source_video: null, variant_of: null, variable: null, status, url: null, responsible_name: '', task_id: null, notes: '', created_at: mas(-30), updated_at: mas(-1), ...x });
const portada = (t: string, c: string) => `ej~${t}~${c}`;

const ej: Fila[] = [
  pieza('e1', 'youtube', 'idea', 'Por qué tu marca arranca de cero todos los meses (ejemplo)', null),
  pieza('e2', 'youtube', 'idea', 'Desglose de una marca con suscripción, paso por paso (ejemplo)', mas(9, 18)),
  pieza('e3', 'youtube', 'idea', 'Los 6 cuellos de botella que frenan a una marca (ejemplo)', mas(6, 18)),
  pieza('e4', 'youtube', 'guion', 'Cómo armar una oferta que se paga sola (ejemplo)', mas(5, 18)),
  pieza('e5', 'youtube', 'grabado', 'Lo que miro todos los lunes en mis números (ejemplo)', mas(3, 18)),
  pieza('e6', 'youtube', 'programado', 'Vendés bien y no te queda plata: la cuenta (ejemplo)', mas(1, 18)),
  pieza('e7', 'youtube', 'publicado', 'Escalar no es subir el presupuesto (ejemplo)', mas(-6, 18), { url: 'https://www.youtube.com/watch?v=ejemplo0001' }),
];
const T = (p: string, slot: string, body: string) => ({ id: `${p}t${slot}`, piece_id: p, kind: 'titulo', slot, body, image_path: null });
const M = (p: string, slot: string, t: string, c: string, body = '') => ({ id: `${p}m${slot}`, piece_id: p, kind: 'miniatura', slot, body, image_path: portada(t, c) });
const L = (p: string, pasos: [string, number][]) => pasos.map(([step, n]) => ({ piece_id: p, step, entered_at: mas(n) }));
const prep = (n: number) => ['Guion o puntos a decir', 'Tablero o pantalla que se muestra', 'Capturas y números', 'Cámara, luz y micrófono'].map((texto, i) => ({ texto, listo: i < n }));
const pipe = (piece_id: string, x: Fila) => ({ piece_id, step: 'idea', idea_source: null, prep: [], script_url: null, record_on: null, raw_url: null, editor: '', edit_due: null, test: null, ...x });

// ---------- Métricas inventadas ----------
let s = 7;
const azar = () => (s = (s * 16807) % 2147483647) / 2147483647;
const REELS = ['Tres errores que te comen el margen', 'Así se ve un lunes en la marca', 'No te falta tráfico, te falta recompra', 'La cuenta que nadie hace antes de escalar', 'Qué cambiaría si arrancara hoy', 'El mail que más vende', 'Por qué bajé el precio y gané más', 'Tu cliente ya terminó el pote'];
const VIDEOS = ['Escalar no es subir el presupuesto', 'Mi sistema de creativos, completo', 'Cómo leo una cuenta en 10 minutos', 'La oferta que cambió la marca'];
const COLOR = ['#7a3b1d', '#27435c', '#3d5a45', '#5b3f66', '#6b5a24'];
const posts: Fila[] = [];
for (let i = 0; i < 46; i++) {
  const v = Math.round(1800 + azar() ** 4 * 96000);
  posts.push({ id: `instagram:e${i}`, account_id: 'ig', platform: 'instagram', url: `https://www.instagram.com/${i % 5 === 4 ? 'p' : 'reel'}/ejemplo${i}/`, body: `${REELS[i % REELS.length]} (ejemplo)\nTexto de la publicación.`, thumbnail_url: portada(String(i + 1), COLOR[i % 5]), media_type: i % 5 === 4 ? 'carousel' : 'video', duration_s: i % 5 === 4 ? null : 24 + Math.round(azar() * 50), published_at: mas(-i * 2 - 1, 19),
    views: v, reach: Math.round(v * 0.72), impressions: v, likes: Math.round(v * 0.041), comments: Math.round(v * 0.006), shares: Math.round(v * 0.009), saves: Math.round(v * 0.014), follows: null, engagement_rate: 4 + Math.round(azar() * 60) / 10, avg_watch_ms: i % 5 === 4 ? null : 5200 + Math.round(azar() * 9000), total_watch_ms: null, skip_rate: i % 5 === 4 ? null : 28 + Math.round(azar() * 30), sync_status: 'synced', metrics_at: new Date(+hoy - 50 * 60000).toISOString(), piece_id: null });
}
posts.unshift({ ...posts[0], id: 'instagram:nuevo', url: 'https://www.instagram.com/reel/ejemplonuevo/', body: 'Recién publicada (ejemplo)', published_at: new Date(+hoy - 3600000).toISOString(), views: null, reach: null, likes: null, comments: null, shares: null, saves: null, engagement_rate: null, avg_watch_ms: null, skip_rate: null, sync_status: 'pending', metrics_at: null });
for (let i = 0; i < 14; i++) {
  const v = Math.round(900 + azar() ** 3 * 21000);
  posts.push({ id: `youtube:e${i}`, account_id: 'yt', platform: 'youtube', url: i ? `https://www.youtube.com/watch?v=ejemplo${String(i + 1).padStart(4, '0')}` : 'https://www.youtube.com/watch?v=ejemplo0001', body: `${VIDEOS[i % VIDEOS.length]} (ejemplo)`, thumbnail_url: portada(VIDEOS[i % 4].split(' ').slice(0, 3).join(' '), COLOR[(i + 2) % 5]), media_type: 'video', duration_s: 640 + Math.round(azar() * 1500), published_at: mas(-6 - i * 6, 18), views: v, reach: null, impressions: null, likes: Math.round(v * 0.052), comments: Math.round(v * 0.008), shares: null, saves: null, follows: null, engagement_rate: 3 + Math.round(azar() * 40) / 10, avg_watch_ms: null, total_watch_ms: null, skip_rate: null, sync_status: 'synced', metrics_at: new Date(+hoy - 50 * 60000).toISOString(), piece_id: i ? null : 'e7' });
}
const days: Fila[] = [];
for (let i = 60; i >= 0; i--) {
  days.push({ account_id: 'ig', day: dia(-i), followers: 8200 + (60 - i) * 21 + Math.round(azar() * 14), views: Math.round(4000 + azar() ** 2 * 15000), watch_minutes: null, subs_gained: null, subs_lost: null });
  days.push({ account_id: 'yt', day: dia(-i), followers: 1400 + (60 - i) * 6, views: Math.round(500 + azar() ** 2 * 2600), watch_minutes: i < 3 ? null : Math.round(2500 + azar() * 6000), subs_gained: i < 3 ? null : Math.round(azar() * 14), subs_lost: i < 3 ? null : 1 });
}

export const tablas: Record<string, Fila[]> = {
  profiles: [{ id: 'yo', role: 'superadmin', active: true, must_change_password: false, full_name: 'Vista previa', email: 'vista@previa' }],
  funnels: [{ id: 'webinar', name: 'Webinars', kind: 'webinar', active: true, sort: 0, config: {} }, { id: F, name: 'Evergreen orgánico', kind: 'evergreen', active: true, sort: 1, config: {} }],
  launches: [{ id: 'evergreen-2026-q4', funnel_id: F, name: 'Q4 2026', is_current: true, starts_at: null, created_at: mas(-60) }],
  content_pieces: [...ej, ...PIEZAS.map(([format, status, day, title], i) => pieza(`r${i}`, format, status, title, `${day}T15:00:00Z`))],
  content_weeks: [], content_metrics: [], content_results: [],
  content_pipeline: [
    pipe('e1', { idea_source: 'propia' }), pipe('e2', { idea_source: 'poppy', step: 'packaging' }), pipe('e3', { idea_source: 'poppy', step: 'preproduccion', prep: prep(3), record_on: dia(2) }),
    pipe('e4', { idea_source: 'propia', step: 'preproduccion', prep: prep(4), record_on: dia(1) }), pipe('e5', { idea_source: 'propia', prep: prep(4), record_on: dia(-2), editor: 'Editor de ejemplo', edit_due: dia(1), raw_url: 'https://drive.google.com/ejemplo' }),
    pipe('e6', { idea_source: 'poppy', prep: prep(4), record_on: dia(-7), editor: 'Editor de ejemplo' }),
    pipe('e7', { idea_source: 'propia', prep: prep(4), record_on: dia(-14), editor: 'Editor de ejemplo', test: { que: 'ambos', desde: null, resultado: 'ganador', ganadora: 'B', pct: { A: 28.4, B: 41.2, C: 30.4 } } }),
  ],
  content_options: [
    T('e2', 'A', 'Copié el sistema de una marca que cobra todos los meses'), T('e2', 'B', 'El sistema que paga las cuentas antes del día 5'), M('e2', 'A', 'MES 1 · MES 2', '#7a3b1d'),
    T('e3', 'A', '6 cosas que frenan tu marca (y no son los anuncios)'), T('e3', 'B', 'Por qué tu marca no pasa de acá'), T('e3', 'C', 'Encontré los 6 frenos de casi todas las marcas'), M('e3', 'A', '6 FRENOS', '#27435c'), M('e3', 'B', 'NO PASA', '#5b3f66'), M('e3', 'C', '¿CUÁL ES?', '#3d5a45'),
    ...['e4', 'e5', 'e6'].flatMap((p) => [T(p, 'A', 'Título A de ejemplo'), T(p, 'B', 'Título B de ejemplo'), T(p, 'C', 'Título C de ejemplo'), M(p, 'A', 'A', '#7a3b1d'), M(p, 'B', 'B', '#27435c'), M(p, 'C', 'C', '#3d5a45')]),
    T('e7', 'A', 'Escalar no es subir el presupuesto'), T('e7', 'B', 'Subí el presupuesto y perdí plata: qué hice después'), T('e7', 'C', 'La forma aburrida de escalar una marca'), M('e7', 'A', 'x10', '#7a3b1d'), M('e7', 'B', 'PERDÍ', '#5b3f66'), M('e7', 'C', 'DESPACIO', '#3d5a45'),
  ],
  content_steps: [...L('e1', [['idea', -1]]), ...L('e2', [['idea', -4], ['packaging', -2]]), ...L('e3', [['idea', -8], ['packaging', -6], ['preproduccion', -3]]), ...L('e4', [['idea', -9], ['packaging', -8], ['preproduccion', -5], ['grabacion', -1]]), ...L('e5', [['idea', -14], ['packaging', -12], ['preproduccion', -8], ['grabacion', -5], ['edicion', -2]]), ...L('e6', [['idea', -18], ['packaging', -16], ['preproduccion', -12], ['grabacion', -9], ['edicion', -7], ['programado', -1]]), ...L('e7', [['idea', -26], ['packaging', -24], ['preproduccion', -20], ['grabacion', -14], ['edicion', -12], ['programado', -8], ['subido', -6]])],
  content_production: [{ piece_id: 'e2', concept: 'Mostrar por dentro cómo se sostiene una marca que cobra todos los meses.', titles: [{ texto: 'Copié el sistema de una marca que cobra todos los meses', porque: '', favorito: true }, { texto: 'Así cobra una marca antes de vender', porque: '', favorito: false }, { texto: 'El primer día del mes, con la caja llena', porque: '', favorito: false }], thumbnails: [{ titulo: '', idea: 'Tablero con los pasos 1, 2 y 3 y la facturación arriba', texto: '', prompt: '' }], script: [], drive_url: null, publication: null }],
  social_accounts: [{ id: 'ig', platform: 'instagram', username: 'cuenta.de.ejemplo', display_name: 'Ejemplo', picture_url: null, profile_url: null, visible: true, needs_reconnection: false, followers: 9474, connected_at: mas(-60) }, { id: 'yt', platform: 'youtube', username: 'canal.de.ejemplo', display_name: 'Ejemplo', picture_url: null, profile_url: null, visible: true, needs_reconnection: false, followers: 1760, connected_at: mas(-60) }],
  social_posts: posts, social_days: days, social_sync: [{ id: true, ok_at: new Date(+hoy - 40 * 60000).toISOString(), error: null }],
};

/** Lo mismo que hace content_mover en la base. */
export function mover(id: string, paso: string) {
  const p = tablas.content_pieces.find((x) => x.id === id)!;
  if (paso === 'programado' && !p.publish_at) throw new Error('Falta la fecha de subida.');
  const st = ({ idea: 'idea', packaging: 'idea', preproduccion: 'idea', grabacion: 'guion', edicion: 'grabado', programado: 'programado', subido: 'publicado' } as Record<string, string>)[paso];
  if (st === 'idea') { let r = tablas.content_pipeline.find((x) => x.piece_id === id); if (!r) tablas.content_pipeline.push((r = pipe(id, {}))); r.step = paso; }
  p.status = st;
  tablas.content_steps.push({ piece_id: id, step: paso, entered_at: new Date().toISOString() });
}
export function sincronizar() { tablas.social_sync[0].ok_at = new Date().toISOString(); }
