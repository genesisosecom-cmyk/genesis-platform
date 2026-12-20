// Actualización automática de la app de escritorio.
//
// Al abrir, cada 15 minutos y al volver a la ventana (como mucho cada 5 minutos) busca si hay una
// versión nueva. Si hay, la baja en segundo
// plano y lo muestra en una ventana con el diseño del campus (src/actualizacion/): primero el
// avance de la descarga y, cuando termina, "Reiniciar ahora" o "Después". Si el alumno elige
// "Después", se instala sola al cerrar la app. Así nadie tiene que volver a bajar el instalador.
//
// De dónde baja:
//   - El bucket de Cloudflare R2 de config.js (carpeta "alumnos" o "prueba"). Lo llena la acción
//     de GitHub .github/workflows/app-escritorio.yml cada vez que sube la versión.
//   - GENESIS_UPDATE_URL cambia la carpeta (para probar contra otra).
// En desarrollo (npm start) no hace nada.
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { UPDATE_URL } from './config.js';

const { autoUpdater } = electronUpdater;
const CADA = 15 * 60 * 1000;
const AL_VOLVER = 5 * 60 * 1000;
let timer = null;
let ultimaBusqueda = 0;
let activo = false;

/**
 * Estado que ve la ventana de actualización:
 *   { fase: 'buscando' | 'al-dia' | 'bajando' | 'lista' | 'error' | 'no-disponible',
 *     version?, actual, porcentaje?, transferido?, total?, mensaje? }
 */
let estado = { fase: 'al-dia', actual: app.getVersion() };
let buscarAlVolver = () => {};
let avisar = () => {};

function log(...args) {
  console.log('[actualizacion]', ...args);
}

function cambiar(nuevo) {
  estado = { actual: app.getVersion(), ...nuevo };
  avisar(estado);
}

export function estadoActual() {
  return estado;
}

/** main.js pasa acá cómo mostrar la ventana (y actualizarla) cuando cambia el estado. */
export function alCambiar(fn) {
  avisar = fn;
}

export function iniciarActualizaciones({ forzar = false } = {}) {
  if (!app.isPackaged && !forzar && !process.env.GENESIS_UPDATE_DEV) return;
  if (process.env.GENESIS_NO_UPDATE || !UPDATE_URL) return;
  activo = true;

  // El origen se fija acá (y no en app-update.yml) para que el canal salga de config.js.
  autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_URL });
  if (!app.isPackaged) autoUpdater.forceDevUpdateConfig = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} };

  autoUpdater.on('update-available', (info) => {
    log('hay versión nueva', info.version);
    cambiar({ fase: 'bajando', version: info.version, porcentaje: 0 });
  });
  autoUpdater.on('download-progress', (p) => {
    if (estado.fase !== 'bajando') return;
    cambiar({ ...estado, porcentaje: Math.max(0, Math.min(100, p.percent || 0)), transferido: p.transferred, total: p.total });
  });
  autoUpdater.on('update-not-available', () => {
    log('ya está la última versión');
    if (estado.fase === 'buscando') cambiar({ fase: 'al-dia' });
  });
  autoUpdater.on('error', (e) => {
    log('no se pudo buscar o bajar la actualización:', e?.message || e);
    // Solo se muestra si el alumno lo pidió o si ya estaba bajando; si no, se reintenta solo.
    if (estado.fase === 'buscando' || estado.fase === 'bajando') {
      cambiar({ fase: 'error', version: estado.version, mensaje: 'No pude bajar la versión nueva. Revisá tu conexión; lo vuelvo a intentar solo más tarde.' });
    }
  });
  autoUpdater.on('update-downloaded', (info) => cambiar({ fase: 'lista', version: info.version, porcentaje: 100 }));

  const buscar = () => {
    // Mientras baja o ya está lista no hace falta buscar de nuevo.
    if (estado.fase === 'bajando' || estado.fase === 'lista') return;
    ultimaBusqueda = Date.now();
    autoUpdater.checkForUpdates().catch((e) => log('error al buscar:', e?.message || e));
  };
  buscarAlVolver = () => {
    if (Date.now() - ultimaBusqueda >= AL_VOLVER) buscar();
  };
  setTimeout(buscar, 10_000);
  timer = setInterval(buscar, CADA);
  app.on('before-quit', () => clearInterval(timer));
}

/** Cuando el alumno vuelve a la ventana del campus. */
export function alVolverALaApp() {
  buscarAlVolver();
}

/** "Buscar actualizaciones" desde el menú o el cuadro de la IA. */
export async function buscarAhora() {
  if (!activo) {
    cambiar({ fase: 'no-disponible', mensaje: 'Las actualizaciones solo funcionan en la app instalada.' });
    return estado;
  }
  if (estado.fase === 'bajando' || estado.fase === 'lista') {
    avisar(estado);
    return estado;
  }
  cambiar({ fase: 'buscando' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    cambiar({ fase: 'error', mensaje: 'No pude buscar actualizaciones. Revisá tu conexión y probá de nuevo.' });
  }
  return estado;
}

/** Cierra la app e instala la versión ya bajada. */
export function reiniciarYActualizar() {
  if (estado.fase !== 'lista') return false;
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}
