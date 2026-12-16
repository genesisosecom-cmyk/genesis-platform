import { useContent } from '../content/ContentContext';
import { useProgress } from './ProgressContext';
import type { Lesson, Module } from '../data/content';

/** La clase para seguir: la última que vio sin completar o, si no, la primera sin completar. */
export function useResume(): { module: Module; lesson: Lesson; index: number } | null {
  const { lastWatched, isCompleted } = useProgress();
  const { modules, findModule } = useContent();
  const m = findModule(lastWatched?.moduleId);
  const i = m ? m.lessons.findIndex((x) => x.id === lastWatched?.lessonId) : -1;
  if (m && i >= 0 && !isCompleted(m.id, m.lessons[i].id)) return { module: m, lesson: m.lessons[i], index: i };
  for (const mod of modules) {
    const k = mod.lessons.findIndex((x) => !isCompleted(mod.id, x.id));
    if (k >= 0) return { module: mod, lesson: mod.lessons[k], index: k };
  }
  return null;
}
