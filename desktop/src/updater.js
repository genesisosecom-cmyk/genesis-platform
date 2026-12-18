// Actualización automática de la app de escritorio.
//
// Al abrir (y después cada 4 horas) busca si hay una versión nueva. Si hay, la baja en segundo
// plano y, cuando termina, ofrece reiniciar. Si el alumno elige "Después", se instala sola al
// cerrar la app. Así nadie tiene que volver a bajar el instalador.
//
// De dónde baja:
//   - Normal: los releases de GitHub que dice "publish" en package.json.
//   - Con GENESIS_UPDATE_URL, o "actualizaciones" en campus-prueba.json: una carpeta web con
//     latest.yml y el instalador (sirve para probar sin publicar nada).
// En desarrollo (npm start) no hace nada.
import { app, dialog, BrowserWindow } from 'electron';
import electronUpdater from 'electron-updater';
import { UPDATE_GITHUB, UPDATE_URL } from './config.js';

const { autoUpdater } = electronUpdater;
const CADA = 4 * 60 * 60 * 1000;
let preguntando = false;
let timer = null;

function log(...args) {
  console.log('[actualizacion]', ...args);
}

export function iniciarActualizaciones({ forzar = false } = {}) {
  if (!app.isPackaged && !forzar && !process.env.GENESIS_UPDATE_DEV) return;
  if (process.env.GENESIS_NO_UPDATE || UPDATE_URL === false) return;

  // El instalador se arma sin electron-builder (desde Linux), así que no trae app-update.yml:
  // el origen se fija acá.
  if (UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: UPDATE_URL });
  else autoUpdater.setFeedURL({ provider: 'github', ...UPDATE_GITHUB, releaseType: 'release' });
  if (!app.isPackaged) autoUpdater.forceDevUpdateConfig = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} };

  autoUpdater.on('update-available', (info) => log('hay versión nueva', info.version));
  autoUpdater.on('update-not-available', () => log('ya está la última versión'));
  autoUpdater.on('error', (e) => log('no se pudo buscar o bajar la actualización:', e?.message || e));
  autoUpdater.on('update-downloaded', (info) => avisar(info.version));

  const buscar = () => autoUpdater.checkForUpdates().catch((e) => log('error al buscar:', e?.message || e));
  setTimeout(buscar, 10_000);
  timer = setInterval(buscar, CADA);
  app.on('before-quit', () => clearInterval(timer));
}

async function avisar(version) {
  if (preguntando) return;
  preguntando = true;
  const ventana = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
  const { response } = await dialog.showMessageBox(ventana ?? undefined, {
    type: 'info',
    title: 'Genesis Campus',
    message: `Hay una versión nueva del campus (${version}).`,
    detail: 'Ya está descargada. Reiniciá ahora para usarla, o se instala sola cuando cierres la app.',
    buttons: ['Reiniciar ahora', 'Después'],
    defaultId: 0,
    cancelId: 1,
  });
  preguntando = false;
  if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
}

/** Para el menú "Buscar actualizaciones". */
export async function buscarAhora() {
  if (!app.isPackaged && !process.env.GENESIS_UPDATE_DEV) {
    await dialog.showMessageBox({ type: 'info', message: 'Las actualizaciones solo funcionan en la app instalada.' });
    return;
  }
  try {
    const r = await autoUpdater.checkForUpdates();
    const nueva = r?.updateInfo?.version;
    if (!nueva || nueva === app.getVersion()) {
      await dialog.showMessageBox({ type: 'info', message: `Ya tenés la última versión (${app.getVersion()}).` });
    } else {
      await dialog.showMessageBox({ type: 'info', message: `Bajando la versión ${nueva}. Te aviso cuando esté lista.` });
    }
  } catch (e) {
    await dialog.showMessageBox({ type: 'warning', message: 'No pude buscar actualizaciones.', detail: String(e?.message || e) });
  }
}
