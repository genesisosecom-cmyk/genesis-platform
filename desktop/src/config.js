// Configuración de la app de escritorio del campus Genesis.

/** Web del campus que carga la ventana. Se puede cambiar con GENESIS_CAMPUS_URL
 * (por ejemplo http://localhost:5173 para probar contra `npm run dev`). */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Versión de prueba: si al lado de este archivo hay un campus-prueba.json (lo arma el build de
// prueba y no va al repo), la app abre esa vista previa. { "url": "...", "inicio": "..." }
// "inicio" es el link para compartir de Vercel, que deja entrar a la vista previa sin login.
const pruebaFile = fileURLToPath(new URL('./campus-prueba.json', import.meta.url));
const prueba = (() => {
  try { return existsSync(pruebaFile) ? JSON.parse(readFileSync(pruebaFile, 'utf8')) : null; } catch { return null; }
})();

export const CAMPUS_URL = process.env.GENESIS_CAMPUS_URL || prueba?.url || 'https://genesis-platform-pi.vercel.app';

/** Solo en la versión de prueba: sitios de inicio de sesión de Vercel que se abren dentro de la
 * ventana (si vence el link para compartir, el que prueba entra con su cuenta de Vercel ahí mismo). */
export const LOGIN_HOSTS = Array.isArray(prueba?.login) ? prueba.login.map(String) : [];

/** Primera página que abre la ventana (en la versión de prueba, el link para compartir). */
export const CAMPUS_START_URL = process.env.GENESIS_CAMPUS_START_URL || prueba?.inicio || CAMPUS_URL;

export const CAMPUS_ORIGIN = new URL(CAMPUS_URL).origin;

/** Solo en la versión de prueba: clave de Vercel ("Protection Bypass for Automation" del proyecto
 * genesis-platform) para abrir la vista previa sin iniciar sesión en Vercel. Va en
 * campus-prueba.json, que no se sube al repo. Se revoca desde Vercel si hace falta. */
export const VERCEL_BYPASS = typeof prueba?.bypass === 'string' ? prueba.bypass : '';

/** Carpeta web de donde baja las actualizaciones (latest.yml + instalador). Vacío = los releases
 * de GitHub de package.json > build.publish. */
// En la versión de prueba, "actualizaciones": false la apaga (así nunca se pisa con la versión de alumnos).
export const UPDATE_URL = process.env.GENESIS_UPDATE_URL || (prueba?.actualizaciones === false ? false : prueba?.actualizaciones || '');

/** Releases de GitHub de donde baja las versiones nuevas cuando no hay UPDATE_URL (tiene que ser
 * un repo público: la app no lleva ninguna clave de GitHub). */
export const UPDATE_GITHUB = { owner: 'genesisosecom-cmyk', repo: 'genesis-platform' };

/** Rutas que no van en la app de escritorio: el dashboard de admin y las
 * herramientas del equipo de ventas. Se abren en el navegador. */
export const BLOCKED_PREFIXES = ['/admin', '/sdr', '/closer', '/sops'];

/** Rutas que son de la web pública (formularios para leads). */
export const WEB_ONLY_PREFIXES = ['/f/'];

export function isBlockedPath(pathname) {
  return BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function isWebOnlyPath(pathname) {
  return WEB_ONLY_PREFIXES.some((p) => pathname.startsWith(p));
}
