// Módulos: mientras el alumno está en esa sección, la ventana no sale en las capturas ni en las
// grabaciones de pantalla. El resto del campus se captura normal.
//
// Lo decide la app mirando la dirección de la ventana, no el campus: no hay ninguna función nueva en
// el puente, así que ninguna página puede prenderlo ni apagarlo.
import * as capturaMac from './captura-mac.js';

/** Al salir de Módulos la dirección cambia antes que el dibujo: se espera a que la clase ya no se vea. */
const MARGEN_AL_SALIR = 500;

/** ¿La dirección es de Módulos? (la lista, un módulo o una clase). */
export function esModulos(url, origen) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin !== origen) return false;
  let ruta = u.pathname;
  try {
    ruta = decodeURIComponent(ruta);
  } catch {
    // Dirección mal escrita: se compara como vino.
  }
  // El router del campus no distingue mayúsculas ni barras repetidas.
  ruta = ruta.toLowerCase().replace(/\/{2,}/g, '/');
  return ruta === '/modulos' || ruta.startsWith('/modulos/');
}

const REPRODUCTORES = ['loom.com', 'youtube.com', 'youtube-nocookie.com', 'youtu.be', 'vimeo.com'];

/**
 * El reproductor trae su propio link para ver la clase en el navegador, donde esto no existe. Desde una
 * clase, un link a un reproductor que no sale del campus (o sea, sale del video) no se abre. Los
 * recursos de la clase los abre el campus y siguen andando, también si son de Loom.
 */
export function saleDelVideo(url, desde, origen) {
  try {
    const host = new URL(url).hostname;
    if (!REPRODUCTORES.some((r) => host === r || host.endsWith(`.${r}`))) return false;
  } catch {
    return false;
  }
  try {
    return new URL(desde).origin !== origen;
  } catch {
    return true;
  }
}

/** Prende o apaga la protección de una ventana en el sistema. */
export function protegerVentana(win, activa) {
  if (win.isDestroyed()) return;
  win.setContentProtection(activa);
  capturaMac.excluir(win, activa);
}

/**
 * Sin video flotante (picture in picture): es otra ventana, que quedaría afuera de la protección. Se
 * apaga con el permiso del documento, que también vale para el reproductor de adentro.
 * `politica` es la Content-Security-Policy del campus (Electron acepta un solo oyente por evento: van juntas).
 */
export function sinVideoFlotante(sesion, origen, politica = '') {
  sesion.webRequest.onHeadersReceived({ urls: [`${origen}/*`], types: ['mainFrame'] }, (d, cb) => {
    const responseHeaders = { ...d.responseHeaders };
    const nombre = Object.keys(responseHeaders).find((k) => k.toLowerCase() === 'permissions-policy') ?? 'Permissions-Policy';
    responseHeaders[nombre] = [...(responseHeaders[nombre] ?? []), 'picture-in-picture=()'];
    if (politica) {
      const csp = Object.keys(responseHeaders).find((k) => k.toLowerCase() === 'content-security-policy') ?? 'Content-Security-Policy';
      responseHeaders[csp] = [...(responseHeaders[csp] ?? []), politica];
    }
    cb({ responseHeaders });
  });
}

/** Sigue a la ventana del campus y la protege solo en Módulos. */
export function protegerModulos(win, origen, { proteger = protegerVentana, margen = MARGEN_AL_SALIR } = {}) {
  let activa = false;
  let salida = null;

  const prender = () => {
    clearTimeout(salida);
    salida = null;
    if (activa) return;
    activa = true;
    proteger(win, true);
  };
  const revisar = () => {
    if (win.isDestroyed()) return;
    if (esModulos(win.webContents.getURL(), origen)) return prender();
    if (!activa || salida) return;
    salida = setTimeout(() => {
      salida = null;
      if (win.isDestroyed() || esModulos(win.webContents.getURL(), origen)) return;
      activa = false;
      proteger(win, false);
    }, margen);
  };

  // Al entrar se prende antes de que cargue; para apagar se espera a estar afuera.
  win.webContents.on('did-start-navigation', (e) => {
    if (e.isMainFrame && esModulos(e.url, origen)) prender();
  });
  for (const evento of ['did-navigate', 'did-navigate-in-page', 'did-stop-loading']) win.webContents.on(evento, revisar);

  // Mostrar, restaurar, pantalla completa o cambiar el tamaño puede rehacer la ventana en el sistema.
  const repetir = () => {
    if (activa) proteger(win, true);
  };
  for (const evento of ['show', 'restore', 'resize', 'enter-full-screen', 'leave-full-screen', 'enter-html-full-screen', 'leave-html-full-screen']) win.on(evento, repetir);
  win.on('closed', () => clearTimeout(salida));

  return { activa: () => activa };
}
