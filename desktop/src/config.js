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

/** "prueba" (vista previa, para el equipo) o "alumnos" (la oficial). Lo decide campus-prueba.json. */
export const CANAL = prueba ? 'prueba' : 'alumnos';

/** Identidad en Windows. Tiene que ser igual al appId con el que se arma cada app (package.json y la acción
 * app-escritorio.yml): el acceso directo lleva ese id y Windows saca de ahí el nombre y el ícono de la barra
 * de tareas. Si no coincide, muestra el nombre que se guardó la primera vez que vio el .exe. */
export const APP_ID = CANAL === 'prueba' ? 'com.genesis.campus.desktop.prueba' : 'com.genesis.campus.desktop';

/** Carpeta de datos de cada app (sesión del campus, ajustes, Fábrica). Van separadas para que las dos puedan
 * estar instaladas y abiertas en la misma compu. La de prueba usa la de siempre: nadie pierde su sesión. */
export const CARPETA_DATOS = CANAL === 'prueba' ? 'Genesis Campus' : 'Genesis Campus App';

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

/** Dirección pública del bucket de Cloudflare R2 donde quedan las versiones de la app (lo llena la
 * acción .github/workflows/app-escritorio.yml). Cada canal tiene su carpeta: "alumnos" y "prueba".
 * Es la dirección de desarrollo de R2 (r2.dev): para los alumnos conviene un dominio propio. */
export const UPDATE_BASE = process.env.GENESIS_UPDATE_BASE || 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev';

/** Carpeta con latest.yml y el instalador. En la versión de prueba la fija "actualizaciones" de
 * campus-prueba.json (false la apaga, así nunca se pisa con la versión de alumnos). */
export const UPDATE_URL = process.env.GENESIS_UPDATE_URL
  || (prueba ? (prueba.actualizaciones === false ? false : prueba.actualizaciones || (UPDATE_BASE && `${UPDATE_BASE}/prueba/`))
    : UPDATE_BASE && `${UPDATE_BASE}/alumnos/`);

/** Rutas que no van en la app de escritorio: el dashboard de admin y las
 * herramientas del equipo de ventas. Se abren en el navegador. */
export const BLOCKED_PREFIXES = ['/admin', '/sdr', '/closer', '/sops'];

/** Rutas que son de la web pública: formularios, landings, pagos y descarga de la app. No se abren adentro de
 * la app: van al navegador. */
export const WEB_ONLY_PREFIXES = ['/f/', '/lp/', '/api/', '/activar', '/descargar'];

export function isBlockedPath(pathname) {
  return BLOCKED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function isWebOnlyPath(pathname) {
  return WEB_ONLY_PREFIXES.some((p) => pathname.startsWith(p));
}
