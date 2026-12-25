// Mac: segunda protección, además de la de Electron, que según su documentación no vale para todas las
// versiones de macOS. Es la misma función del sistema que usa Chrome (native/captura-mac.c, se compila al
// armar la app de Mac).
// Si falta el archivo o el sistema no tiene la función, queda solo la protección de Electron.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let nativo;

function cargar() {
  if (nativo !== undefined) return nativo;
  nativo = null;
  if (process.platform !== 'darwin') return nativo;
  const aca = path.dirname(fileURLToPath(import.meta.url));
  for (const archivo of [path.join(process.resourcesPath || '', 'captura-mac', 'captura.node'), path.join(aca, '..', 'build', 'captura-mac', 'captura.node')]) {
    try {
      nativo = require(archivo);
      break;
    } catch {
      // Se prueba el siguiente.
    }
  }
  if (!nativo) console.warn('Módulos: falta la protección de captura para Mac.');
  return nativo;
}

/** Saca (o vuelve a poner) la ventana en las capturas. Devuelve si el sistema lo aceptó. */
export function excluir(win, activa) {
  const n = cargar();
  if (!n) return false;
  const id = Number(win.getMediaSourceId().split(':')[1]);
  const { width, height } = win.getBounds();
  return n.excluir(id, width, height, activa);
}
