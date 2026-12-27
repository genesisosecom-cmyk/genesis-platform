// Lo que puede hacer una página adentro de la app: los permisos del sistema y qué direcciones puede usar el campus.

/** Copiar al portapapeles y poner el video en pantalla completa. Cámara, micrófono, ubicación, avisos y lo demás, no. */
const PERMITIDOS = new Set(['clipboard-sanitized-write', 'fullscreen']);

export function limitarPermisos(sesion) {
  sesion.setPermissionRequestHandler((_wc, permiso, cb) => cb(PERMITIDOS.has(permiso)));
  sesion.setPermissionCheckHandler((_wc, permiso) => PERMITIDOS.has(permiso));
}

/** La Content-Security-Policy del campus: solo corre código del campus y solo le habla a Supabase. */
export function politicaDeContenido({ local = false } = {}) {
  const extra = local ? ' http://localhost:* ws://localhost:*' : '';
  return [
    `default-src 'self'`,
    `script-src 'self'${local ? " 'unsafe-inline' 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' data: https://fonts.gstatic.com`,
    `img-src 'self' https: data: blob:${extra}`,
    `media-src 'self' https: data: blob:${extra}`,
    `frame-src 'self' https: blob: data:`,
    `worker-src 'self' blob:`,
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co blob: data:${extra}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
  ].join('; ');
}
