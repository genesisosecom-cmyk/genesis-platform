/** Enlace del botón "Solicitar acceso" en el login. */
export const REQUEST_ACCESS_URL = 'mailto:hola@genesis.com?subject=Solicitud%20de%20acceso';

/**
 * El campus (alumnos) y el admin (equipo) son dos apps separadas que comparten la misma base de Supabase.
 * Cada una sabe dónde vive la otra para mandar a cada usuario a la que le corresponde.
 * Sin estas variables los links entre apps no se muestran.
 */
const trimSlash = (u: string | undefined) => (u ? u.replace(/\/+$/, '') : '');
export const CAMPUS_URL = trimSlash(import.meta.env.VITE_CAMPUS_URL as string | undefined);
export const ADMIN_URL = trimSlash(import.meta.env.VITE_ADMIN_URL as string | undefined);
