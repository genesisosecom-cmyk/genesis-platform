// La galaxia del Test Builder en la landing: el mismo dibujo de la app (galaxyScene.ts), quieta en el
// día 4 del test: los 12 primeros pasos hechos y el Analista leyendo el veredicto. Sin arrastre ni zoom.
import { animate, fitCanvas, reducedMotion } from './canvas';
import { PATH, type AgentId } from './agents-lite';
import { createGalaxyScene, homeCam, type CamState, type StarState } from './galaxyScene';

function mount(cv: HTMLCanvasElement) {
  const scene = createGalaxyScene();
  const cam: CamState = { cur: homeCam(), to: homeCam(), vel: { x: 0, z: 0 } };
  const states: Partial<Record<AgentId, StarState>> = {};
  PATH.forEach((a) => { states[a.id] = { status: a.id === 'analista' ? 'trabajando' : 'listo' }; });
  const working: Partial<Record<AgentId, string>> = { analista: 'Lectura y veredicto' };
  const head = { top: 0, bottom: 0, right: 0 };
  animate(cv, (t) => {
    const { ctx, w, h } = fitCanvas(cv);
    if (!w || !h) return;
    scene.paint(ctx, w, h, t, cam, { states, selected: null, hover: null, inset: 0, head, working, still: reducedMotion() });
  });
}

document.querySelectorAll<HTMLCanvasElement>('canvas[data-galaxia]').forEach(mount);
