// Configuración de la app de escritorio del campus Genesis.

/** Web del campus que carga la ventana. Se puede cambiar con GENESIS_CAMPUS_URL
 * (por ejemplo http://localhost:5173 para probar contra `npm run dev`). */
export const CAMPUS_URL = process.env.GENESIS_CAMPUS_URL || 'https://genesis-platform-pi.vercel.app';

export const CAMPUS_ORIGIN = new URL(CAMPUS_URL).origin;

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
