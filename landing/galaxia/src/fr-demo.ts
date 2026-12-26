// Datos de ejemplo del Fast Roadmap en la landing: el módulo con las clases que ya nombra la landing
// (sin contenido de las clases ni links de video) y un progreso que se maneja desde fast-roadmap-lp.tsx.
// Reemplaza a ContentContext y ProgressContext de la app, que leen de Supabase.
import { useSyncExternalStore } from 'react';
import type { Module } from '../app/src/data/content';

const TITULOS = ['Búsqueda y validación del producto', 'Investigación de mercado', 'Setup fiscal', 'Marca y packaging', 'Tienda y oferta', 'Creativos de testeo'];
export const MODULO = {
  id: 'fast-roadmap', number: 1, title: 'Fast Roadmap', subtitle: '', published: true, sections: [],
  // La landing dice 21 clases: el módulo cuenta 21 y muestra solo las 6 que ya nombra la landing (el resto no se ve).
  lessons: Array.from({ length: 21 }, (_, i) => ({ id: `c${i + 1}`, title: TITULOS[i] ?? `Clase ${i + 1}`, duration: 0, resources: [], published: true })),
} as unknown as Module;

let estado = { clase: 'c1', hechas: new Set<string>() };
const subs = new Set<() => void>();
const avisar = () => subs.forEach((f) => f());
export const fr = {
  get: () => estado,
  ir: (clase: string) => { estado = { ...estado, clase }; avisar(); },
  marcar: (clase: string) => { const h = new Set(estado.hechas); h.has(clase) ? h.delete(clase) : h.add(clase); estado = { ...estado, hechas: h }; avisar(); },
  reiniciar: () => { estado = { clase: 'c1', hechas: new Set() }; avisar(); },
};
const sub = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
const usar = () => useSyncExternalStore(sub, fr.get);

export function useContent() {
  return { loading: false, modules: [MODULO], tools: [], totalLessons: MODULO.lessons.length, findModule: () => MODULO, reload() {} };
}
export function useProgress() {
  const e = usar();
  return {
    isCompleted: (_m: string, l: string) => e.hechas.has(l),
    toggleCompleted: (_m: string, l: string) => fr.marcar(l),
    markWatched() {},
    moduleProgress: (m: Module) => { const done = m.lessons.filter((l) => e.hechas.has(l.id)).length, total = m.lessons.length; return { done, total, percent: Math.round((done / total) * 100) }; },
  };
}
export function useParams() { const e = usar(); return { moduleId: MODULO.id, lessonId: e.clase }; }
export const Navigate = () => null;
export const openFileOrLink = () => {};
