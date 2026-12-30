/**
 * El campus (alumnos) y el admin (equipo) son dos apps separadas que comparten la misma base de Supabase.
 * Cada una sabe dónde vive la otra para mandar a cada usuario a la que le corresponde.
 * Sin estas variables los links entre apps no se muestran.
 */
const trimSlash = (u: string | undefined) => (u ? u.replace(/\/+$/, '') : '');
export const CAMPUS_URL = trimSlash(import.meta.env.VITE_CAMPUS_URL as string | undefined);
export const ADMIN_URL = trimSlash(import.meta.env.VITE_ADMIN_URL as string | undefined);

/**
 * CONTACTO DE SOPORTE: el único lugar donde se carga. Todas las pantallas de acceso lo leen de acá
 * (components/Soporte.tsx). Con los dos vacíos, ninguna pantalla ofrece escribir a nadie.
 *   whatsapp  número con código de país, como se muestra (el link se arma solo con los dígitos)
 *   mail      dirección que alguien del equipo lea todos los días
 */
export const SOPORTE: { whatsapp: string; mail: string } = { whatsapp: '+54 9 2267 63-7954', mail: '' };

/** El link de "Soporte" en la barra de la app: abre el WhatsApp del equipo afuera de la app. */
export const SOPORTE_LINK = 'https://wa.link/sss9o4';

/** Lo que el comprador escribe a mano en su computadora para bajar la app (también va en los mails: lp/correos.ts). */
export const DIRECCION_COMPU = 'app.genesisecom.com/descargar';

/** Donde el comprador ve, cancela o reactiva su suscripción (entra con su cuenta de Whop). */
export const WHOP_COMPRAS_URL = 'https://whop.com/@me/settings/orders/';
