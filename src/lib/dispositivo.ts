const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
/** Celular o tablet: ahí no se puede instalar la app. El iPad se presenta como Mac: se lo distingue por la pantalla táctil. */
export const ES_CELULAR = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
