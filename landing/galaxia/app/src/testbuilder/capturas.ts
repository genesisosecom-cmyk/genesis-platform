// Capturas de pantalla que el alumno adjunta en el chat con un agente.
// Se achican en la compu (lado más largo 1568 px, lo que Claude lee sin recortar), viajan a la
// Claude del alumno por la app de escritorio y quedan guardadas solo en esta compu (IndexedDB),
// para volver a verlas en el chat. En la base de datos queda el texto y cuántas capturas eran.
import { useCallback, useRef, useState } from 'react';

export type Adjunto = { id: string; media_type: 'image/png' | 'image/jpeg' | 'image/webp'; data: string; url: string; name: string };

export const MAX_ADJUNTOS = 4;
const MAX_LADO = 1568;
const MAX_ORIGINAL = 20 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** Marca que se guarda al final del mensaje: "[[capturas:2]]". */
export const MARCA = /\n*\[\[capturas:(\d)\]\]\s*$/;
export const conMarca = (texto: string, n: number) => (n > 0 ? `${texto}\n\n[[capturas:${n}]]` : texto);
export const sinMarca = (texto: string) => {
  const m = MARCA.exec(texto);
  return { texto: m ? texto.slice(0, m.index) : texto, cantidad: m ? Number(m[1]) : 0 };
};

async function preparar(file: File): Promise<Adjunto> {
  if (!TIPOS.includes(file.type)) throw new Error('Solo se pueden adjuntar imágenes (PNG, JPG, WEBP o GIF).');
  if (file.size > MAX_ORIGINAL) throw new Error('Esa imagen pesa más de 20 MB.');
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_LADO / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  // Las capturas con texto se leen mejor en PNG; si queda muy pesada, JPEG.
  let url = cv.toDataURL('image/png');
  let media_type: Adjunto['media_type'] = 'image/png';
  if (url.length > 2_600_000) {
    url = cv.toDataURL('image/jpeg', 0.88);
    media_type = 'image/jpeg';
  }
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, media_type, data: url.slice(url.indexOf(',') + 1), url, name: file.name || 'captura' };
}

/** Lo que el alumno va adjuntando antes de mandar. */
export function useAdjuntos() {
  const [items, setItemsState] = useState<Adjunto[]>([]);
  const ref = useRef<Adjunto[]>([]);
  const setItems = useCallback((fn: (cur: Adjunto[]) => Adjunto[]) => { ref.current = fn(ref.current); setItemsState(ref.current); }, []);
  const [aviso, setAviso] = useState<string | null>(null);
  const add = useCallback(async (files: Iterable<File> | ArrayLike<File>) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!list.length) { setAviso('Solo se pueden adjuntar imágenes.'); return; }
    setAviso(null);
    for (const f of list) {
      if (ref.current.length >= MAX_ADJUNTOS) { setAviso(`Podés adjuntar hasta ${MAX_ADJUNTOS} capturas por mensaje.`); break; }
      try {
        const a = await preparar(f);
        setItems((cur) => (cur.length >= MAX_ADJUNTOS ? cur : [...cur, a]));
      } catch (e) {
        setAviso(e instanceof Error ? e.message : 'No pude leer esa imagen.');
      }
    }
  }, [setItems]);
  const remove = useCallback((id: string) => setItems((cur) => cur.filter((x) => x.id !== id)), [setItems]);
  const clear = useCallback(() => { setItems(() => []); setAviso(null); }, [setItems]);
  return { items, aviso, add, remove, clear };
}

// ---------- guardado local (solo en esta compu) ----------
const DB = 'genesis-capturas';
const STORE = 'mensajes';
function abrir(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function guardarCapturas(mensajeId: string | number, urls: string[]) {
  if (!urls.length) return;
  try {
    const db = await abrir();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(urls, String(mensajeId));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch { /* sin guardado local: el mensaje igual dice cuántas capturas eran */ }
}
export async function leerCapturas(mensajeId: string | number): Promise<string[] | null> {
  try {
    const db = await abrir();
    return await new Promise((res) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(String(mensajeId));
      r.onsuccess = () => res((r.result as string[] | undefined) ?? null);
      r.onerror = () => res(null);
    });
  } catch { return null; }
}
