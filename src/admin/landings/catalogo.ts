/**
 * Las landings del low ticket. Para sumar una: agregarla acá, en LANDINGS de supabase/functions/lp, en la restricción
 * lp_events_landing_check y, si entra en el reparto de los anuncios, en middleware.js. Para terminar un testeo: moverla a ARCHIVADAS. Los datos quedan siempre.
 */
export interface Landing {
  id: string;
  nombre: string;
  /** Qué ve la persona, en orden. */
  que: string;
  /** Link propio, para verla o mandar gente solo a esta. En los anuncios va SITIO. */
  link: string;
}

/** La dirección que va en los anuncios: reparte mitad y mitad entre las activas (middleware.js). */
export const SITIO = 'https://app.genesisecom.com';

export const ACTIVAS: Landing[] = [
  { id: 'checkout-completa', nombre: 'Checkout arriba', que: 'Titular, video, pago y abajo todo el resto', link: `${SITIO}/lp/checkout-completa` },
  { id: 'checkout-corta', nombre: 'Checkout y nada más', que: 'Titular, video y pago. Termina ahí', link: `${SITIO}/lp/checkout-corta` },
];

/** Testeos terminados: salen de la vista principal y conservan sus números. */
export const ARCHIVADAS: { id: string; nombre: string }[] = [
  { id: 'vsl3', nombre: 'Principal' },
  { id: 'vsl2', nombre: 'VSL con galaxia' },
  { id: 'vsl', nombre: 'VSL' },
  { id: 'producto', nombre: 'Página de producto' },
  { id: 'digital', nombre: 'Producto digital' },
];

/** Los 3 titulares que se reparten al azar en las activas (?t=1, 2 o 3 fija uno). Mismo texto que la portada. */
export const TITULARES: { id: string; texto: string }[] = [
  { id: 't1', texto: 'Armá tu testeo completo de ecommerce en menos de 24 horas con IA' },
  { id: 't2', texto: '13 agentes de IA arman tu ecommerce con el método con el que facturé más de 5 millones de dólares' },
  { id: 't3', texto: 'Arrancá tu ecommerce desde cero en menos de 14 días, sin pagar miles de dólares por una mentoría' },
];

export const NOMBRE_LANDING: Record<string, string> = Object.fromEntries([...ACTIVAS, ...ARCHIVADAS].map((l) => [l.id, l.nombre]));
/** El link de una landing con un titular fijo. */
export const conTitular = (link: string, t: string) => `${link}${link === SITIO ? '/' : ''}?t=${t.slice(1)}`;
