import type { SVGProps } from 'react';

// Íconos de las publicaciones, trazados acá: los que la gente ya reconoce de cada red.
type P = SVGProps<SVGSVGElement>;
const linea = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const lleno = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true } as const;

export const Corazon = (p: P) => <svg {...linea} {...p}><path d="M12 20.3C6.4 16 3 12.9 3 9.1 3 6.4 5.1 4.4 7.6 4.4c1.8 0 3.4 1 4.4 2.7 1-1.7 2.6-2.7 4.4-2.7 2.5 0 4.6 2 4.6 4.7 0 3.8-3.4 6.9-9 11.2z" /></svg>;
export const Globo = (p: P) => <svg {...linea} {...p}><path d="M20.4 16.6A9.3 9.3 0 1 0 17 20.1l4 .9z" /></svg>;
export const Avion = (p: P) => <svg {...linea} {...p}><path d="M21.3 3.2L10.4 13.6M21.3 3.2l-6.6 17.6-4.3-7.2L3 9.4z" /></svg>;
export const Marcador = (p: P) => <svg {...linea} {...p}><path d="M5.5 3.5h13v17L12 14.6 5.5 20.5z" /></svg>;
export const Pulgar = (p: P) => <svg {...linea} {...p}><path d="M7 10.5v9.5H3.8v-9.5zM7 11.2l4.3-7.7c1.5 0 2.5 1.1 2.2 2.6l-.7 3.4h5.6c1.3 0 2.2 1.2 1.9 2.4l-1.6 6.3c-.2 1-1.1 1.7-2.1 1.7H7" /></svg>;
export const Reproducir = (p: P) => <svg {...lleno} {...p}><path d="M7 4.3c0-.8.9-1.3 1.6-.9l11.6 7.7c.6.4.6 1.3 0 1.7L8.6 20.6c-.7.4-1.6 0-1.6-.9z" /></svg>;
export const ReproducirLinea = (p: P) => <svg {...linea} {...p}><path d="M7.5 5l11 7-11 7z" /></svg>;
export const Fotos = (p: P) => <svg {...lleno} {...p}><path d="M8 2h11.5A2.5 2.5 0 0 1 22 4.5V16a1.5 1.5 0 0 1-3 0V5.5a.5.5 0 0 0-.5-.5H8a1.5 1.5 0 0 1 0-3z" /><rect x="2" y="7" width="15" height="15" rx="2.6" /></svg>;
export const Sonido = (p: P) => <svg {...linea} {...p}><path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11" /></svg>;
export const SinSonido = (p: P) => <svg {...linea} {...p}><path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" /></svg>;
export const Cuadricula = (p: P) => <svg {...linea} {...p}><rect x="4" y="4" width="16" height="16" rx="1.5" /><path d="M4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16" /></svg>;
export const Renglones = (p: P) => <svg {...linea} {...p}><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></svg>;
export const Flecha = (p: P) => <svg {...linea} {...p}><path d="M9 5.5l6.5 6.5L9 18.5" /></svg>;
