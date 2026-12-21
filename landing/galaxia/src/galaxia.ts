// La galaxia del Test Builder en la landing: el mismo dibujo de la app (galaxyScene.ts), quieta en el
// día 4 del test: los 12 primeros pasos hechos y el Analista leyendo el veredicto. Sin arrastre ni zoom.
import { animate, fitCanvas, reducedMotion } from './canvas';
import { PATH, type AgentId } from './agents-lite';
import { SHORT, createGalaxyScene, homeCam, type CamState, type StarState } from './galaxyScene';

// Nombres completos y cortos de cada paso. En pantalla angosta (celular) cada estrella muestra solo
// su número, menos el Analista, que es el paso en curso: así los nombres no se pisan.
const NAMES = new Map(PATH.map((a) => [a.id, a.name]));
const SHORTS = { ...SHORT };
let narrow: boolean | null = null;
function names(n: boolean) {
  if (n === narrow) return;
  narrow = n;
  PATH.forEach((a) => { a.name = n && a.id !== 'analista' ? '' : NAMES.get(a.id)!; });
  (Object.keys(SHORTS) as AgentId[]).forEach((id) => { SHORT[id] = n ? '' : SHORTS[id]; });
}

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
    // En la app la galaxia tiene toda la pantalla; acá entra en una tarjeta: se aleja la cámara
    // para que los nombres de los 13 pasos no se corten en los bordes.
    names(w < 560);
    const zoom = w < 560 ? Math.max(0.6, Math.min(1, (w - 60) / 520)) : Math.max(0.5, Math.min(1, (w - 40) / 700));
    cam.cur.zoom = cam.to.zoom = zoom;
    scene.paint(ctx, w, h, t, cam, { states, selected: null, hover: null, inset: 0, head, working, still: reducedMotion() });
  });
}

document.querySelectorAll<HTMLCanvasElement>('canvas[data-galaxia]').forEach(mount);
