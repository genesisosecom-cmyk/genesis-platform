import type { De } from '../anuncios-low/api';

/** De dónde vino una venta. La regla está en la base (private.low_origen) y es la misma para todas las pantallas. */
export interface OrigenVenta { de: De; anuncio: string | null; campana: string | null; cuenta: string | null; fuente: string | null }

export const ORIGEN: Record<De, string> = {
  anuncio: 'Anuncio', meta: 'Meta, sin saber qué anuncio', redes: 'Facebook o Instagram, sin anuncio', otro: 'Otro link', directo: 'Directo o sin dato',
};

export const SIN_IDENTIFICAR = 'Sin identificar';
/** El nombre corto: el anuncio, el link propio, o que no se pudo identificar. */
export const nombreOrigen = (o: OrigenVenta) => (o.de === 'anuncio' || (o.de === 'meta' && o.anuncio) ? o.anuncio! : o.de === 'otro' && o.fuente ? o.fuente : SIN_IDENTIFICAR);
/** Lo que va debajo: campaña y cuenta, o por qué no se sabe. Dos cuentas pueden tener anuncios con el mismo nombre. */
export const detalleOrigen = (o: OrigenVenta) =>
  o.de === 'anuncio' ? [o.campana, o.cuenta].filter(Boolean).join(' · ')
    : o.de === 'meta' && o.anuncio ? [o.campana, 'de una cuenta que no se lee'].filter(Boolean).join(' · ')
    : [ORIGEN[o.de], o.de === 'otro' ? o.campana : null].filter(Boolean).join(' · ');
