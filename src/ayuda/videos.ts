// Los videos tutoriales: el link va acá y el video aparece solo donde corresponde. Mientras está vacío no se
// muestra nada (ni un recuadro de "próximamente"). Acepta Loom, YouTube, Vimeo o un mp4.
// Los guiones están en el plan de videos; el orden es el de prioridad para grabar.
export const VIDEOS = {
  /** Instalar la app en Windows (página de descarga). */
  'instalar-windows': '',
  /** Conectar tu Claude (Primeros pasos y página de descarga). */
  'conectar-claude': '',
  /** Empezar tu primer test (Test Builder sin tests). */
  'primer-test': '',
  /** Genesis AI y Anuncios (solo plan completo). */
  'genesis-ai': '',
  shopify: '',
  'meta-conector': '',
  fabrica: '',
  lanzador: '',
  analista: '',
} satisfies Record<string, string>;

export type VideoId = keyof typeof VIDEOS;

export const videoDe = (id: string): string => (VIDEOS as Record<string, string>)[id] ?? '';
