// Los pasos de la cola, sin saber de Supabase ni de HTTP: se prueban con una base y un Zernio de mentira.
import { cuerpo, esTrial, respuesta, ZernioError, type cliente } from './zernio.ts';

export interface Fila {
  piece_id: string; descripcion: string; video_path: string; portada_path: string | null; portada_ms: number;
  subida: string; subida_clave: string; subida_cuerpo: unknown; subida_desde: string; intentos: number; post_id: string | null; red_id: string | null;
  respuesta: string; respuesta_estado: string; respuesta_clave: string | null; respuesta_intentos: number; textos: Record<string, string>; lead_url: string | null; lead_nombre: string;
}
export interface Base {
  avance: (id: string, p: Record<string, unknown>) => Promise<void>;
  link: (path: string) => Promise<string>;
  palabra: (id: string) => Promise<{ titulo: string; palabra: string }>;
}
export interface Ajustes { cuenta: string; usuario: string | null; graduacion: 'MANUAL' | 'SS_PERFORMANCE' }
type Z = ReturnType<typeof cliente>;

const HORA = 3_600_000;
/** Zernio recuerda la clave de un pedido 24 h. Pasado eso, repetirlo podría publicar dos veces. */
export const REPETIBLE_MS = 23 * HORA;

/** Manda una pieza ya tomada. Repetirlo es seguro: misma clave y mismo pedido, Zernio devuelve la misma publicación. */
export async function subir(f: Fila, a: Ajustes, z: Z, db: Base): Promise<'enviada' | 'fallo' | 'espera'> {
  let pedido = f.subida_cuerpo;
  try {
    if (!pedido) {
      const video = await z.archivo(await db.link(f.video_path), `trial-${f.piece_id}.mp4`, 'video/mp4');
      const portada = f.portada_path ? await z.archivo(await db.link(f.portada_path), `portada-${f.piece_id}.${f.portada_path.endsWith('.png') ? 'png' : 'jpg'}`, f.portada_path.endsWith('.png') ? 'image/png' : 'image/jpeg') : null;
      pedido = cuerpo({ descripcion: f.descripcion, video, portada, portada_ms: f.portada_ms, graduacion: a.graduacion, cuenta: a.cuenta });
      // Se guarda ANTES de mandarlo: si se corta, el reintento manda exactamente lo mismo.
      await db.avance(f.piece_id, { subida_cuerpo: pedido });
    }
  } catch (e) {
    // Todavía no se mandó nada a Instagram. Un corte se reintenta; lo demás se muestra.
    if (e instanceof ZernioError && !e.seguro && f.intentos < 4) { await db.avance(f.piece_id, { subida_error: `${e.message} Se vuelve a intentar solo.` }); return 'espera'; }
    await db.avance(f.piece_id, { subida: 'fallo', subida_error: (e as Error).message, subida_cuerpo: null });
    return 'fallo';
  }
  if (!esTrial(pedido)) { await db.avance(f.piece_id, { subida: 'fallo', subida_error: 'El pedido no era de trial reel y no se mandó.', subida_cuerpo: null }); return 'fallo'; }
  try {
    const { id } = await z.publicar(pedido, f.subida_clave);
    await db.avance(f.piece_id, { post_id: id, subida_error: null });
    return 'enviada';
  } catch (e) {
    if (e instanceof ZernioError && !e.seguro) { await db.avance(f.piece_id, { subida_error: `${e.message} Se vuelve a intentar solo, sin riesgo de que salga dos veces.` }); return 'espera'; }
    // Con «mismo texto en 24 horas» puede haber entrado antes: que lo mire una persona, no un reintento.
    const duda = e instanceof ZernioError && e.codigo === 'duplicate_content' && f.intentos > 1;
    await db.avance(f.piece_id, { subida: duda ? 'revisar' : 'fallo', subida_error: (e as Error).message });
    return 'fallo';
  }
}

/** Una pieza en «subiendo»: pregunta cómo salió, o vuelve a mandarla si se había cortado. */
export async function seguir(f: Fila, a: Ajustes, z: Z, db: Base, ahora = Date.now()): Promise<string> {
  const hace = ahora - Date.parse(f.subida_desde);
  if (!f.post_id) {
    if (hace > REPETIBLE_MS) { await db.avance(f.piece_id, { subida: 'revisar', subida_error: 'Zernio no contestó y ya pasó un día. Fijate en Instagram si salió.' }); return 'revisar'; }
    // Con menos de 3 minutos, otra corrida puede estar en eso.
    return hace < 180_000 ? 'espera' : subir({ ...f, intentos: f.intentos + 1 }, a, z, db);
  }
  let e;
  try { e = await z.estado(f.post_id); } catch (err) {
    if (hace > REPETIBLE_MS) { await db.avance(f.piece_id, { subida: 'revisar', subida_error: `No pude confirmar si salió. ${(err as Error).message}` }); return 'revisar'; }
    return 'espera';
  }
  if (e.estado === 'subida') { await db.avance(f.piece_id, { subida: 'subida', subida_error: null, ...(e.url ? { url: e.url } : {}), ...(e.red_id ? { red_id: e.red_id } : {}), ...(e.en ? { subida_en: e.en } : {}) }); return 'subida'; }
  if (e.estado === 'fallo') { await db.avance(f.piece_id, { subida: 'fallo', subida_error: e.error }); return 'fallo'; }
  if (hace > 6 * HORA) { await db.avance(f.piece_id, { subida: 'revisar', subida_error: 'Lleva más de 6 horas subiendo. Fijate en Instagram si salió.' }); return 'revisar'; }
  return 'espera';
}

/** La respuesta automática, apenas el reel ya está en Instagram. */
export async function contestar(f: Fila, a: Ajustes, z: Z, db: Base): Promise<string> {
  const clave = f.respuesta_clave ?? crypto.randomUUID();
  const n = f.respuesta_intentos + 1;
  try {
    if (!f.red_id) throw new Error('Instagram no devolvió el número de la publicación, y sin eso no se puede atar la respuesta.');
    const { titulo, palabra } = await db.palabra(f.piece_id);
    if (!palabra) throw new Error('Falta la palabra.');
    if (!f.respuesta_clave) await db.avance(f.piece_id, { respuesta_clave: clave });
    const id = await z.responder(respuesta({ nombre: `Trial reel: ${titulo}`, cuenta: a.cuenta, usuario: a.usuario, red_id: f.red_id, palabra, link: f.lead_url ?? '', textos: f.textos }), clave);
    await db.avance(f.piece_id, { respuesta_estado: 'activa', respuesta_id: id, respuesta_error: null, respuesta_intentos: n });
    return 'activa';
  } catch (e) {
    const sigue = e instanceof ZernioError && !e.seguro && n < 6;
    await db.avance(f.piece_id, { respuesta_estado: sigue ? 'lista' : 'fallo', respuesta_error: (e as Error).message, respuesta_intentos: n });
    return sigue ? 'espera' : 'fallo';
  }
}
