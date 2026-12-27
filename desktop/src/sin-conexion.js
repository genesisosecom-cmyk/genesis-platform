// Si el campus no carga (sin internet, o el sitio caído), la ventana muestra una página propia y vuelve sola
// adonde estaba el alumno apenas hay conexión. Sin esto quedaba una ventana negra hasta cerrar la app.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pagina = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sin-conexion', 'index.html');
const CADA = 5000;

/** Errores de carga que no son una caída: la navegación se frenó a propósito o la reemplazó otra. */
export const esCaida = (codigo) => codigo !== 0 && codigo !== -3;

export function cuidarConexion(win, { inicio, esCampus, cada = CADA, probar = responde }) {
  let volverA = null;
  let timer = null;
  let probando = null;

  const mostrar = (url, que) => {
    if (win.isDestroyed()) return;
    volverA = esCampus(url) ? url : inicio;
    win.loadFile(pagina, { query: { que } }).catch(() => {});
    clearInterval(timer);
    timer = setInterval(() => reintentar(), cada);
  };

  /** true si el campus contesta (y entonces ya lo está cargando). */
  function reintentar() {
    if (!volverA || win.isDestroyed()) return Promise.resolve(false);
    probando ??= probar(inicio).then((ok) => {
      if (!ok || !volverA || win.isDestroyed()) return false;
      const url = volverA;
      volverA = null;
      clearInterval(timer);
      win.loadURL(url).catch(() => {});
      return true;
    }).finally(() => { probando = null; });
    return probando;
  }

  win.webContents.on('did-fail-load', (_e, codigo, _texto, url, esPrincipal) => {
    if (esPrincipal && esCaida(codigo) && !url.startsWith('file:')) mostrar(url, 'internet');
  });
  win.webContents.on('did-navigate', (_e, url, estado) => {
    if (esCampus(url) && estado >= 500) mostrar(url, 'campus');
  });
  win.on('closed', () => clearInterval(timer));
  return { reintentar, activa: () => volverA !== null };
}

async function responde(url) {
  try {
    const { net } = await import('electron');
    const r = await net.fetch(url, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return r.status < 500;
  } catch {
    return false;
  }
}
