// Los tutoriales por pasos: una captura real y una acción por paso. Las capturas salen de la app con datos de ejemplo
// (sin mails, claves, códigos ni datos de alumnos) y van en src/ayuda/img como <tutorial>-<paso>.webp.
export type PasoTutorial = {
  titulo: string;
  texto: string;
  /** Nombre del archivo en ./img, sin la extensión. */
  img: string;
  /** La dirección de la captura: la completa conFotos. */
  src?: string;
  /** Lo que se ve, para quien no puede ver la imagen. */
  alt?: string;
  /** Medidas de la captura: reservan el lugar antes de que cargue. Sin medidas, el paso todavía no tiene captura y va solo con texto. */
  w?: number;
  h?: number;
  /** Dónde hay que tocar, en % de la captura: [izquierda, arriba, ancho, alto]. */
  marca?: [number, number, number, number];
};
export type Tutorial = { titulo: string; pasos: PasoTutorial[] };

/** Le pone a cada paso la dirección de su captura. */
export function conFotos<K extends string>(fotos: Record<string, string>, t: Record<K, Tutorial>): Record<K, Tutorial> {
  for (const k in t) for (const p of t[k].pasos) p.src = fotos[`./img/${p.img}.webp`];
  return t;
}
