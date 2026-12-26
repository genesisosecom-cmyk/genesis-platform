// La galaxia del Test Builder para la sección del Test Builder: el mismo dibujo de la app (galaxyScene.ts),
// pero viva: los 13 agentes se pasan el trabajo de a uno. Cada paso dura STEP ms; cuando cambia, avisa al
// contenedor [data-tb] con el evento "tb:step" (detail = índice) para que el panel del agente se actualice.
// Se frena fuera de pantalla (animate) y con movimiento reducido queda quieta en el paso 4.
import { animate, fitCanvas, reducedMotion } from './canvas';
import { PATH, type AgentId } from './agents-lite';
import { SHORT, createGalaxyScene, homeCam, type CamState, type StarState } from './galaxyScene';

const STEP = 3400;
const NAMES = new Map(PATH.map((a) => [a.id, a.name]));
const SHORTS = { ...SHORT };

function mount(cv: HTMLCanvasElement) {
  const host = (cv.closest('[data-tb]') as HTMLElement) || cv.parentElement!;
  const scene = createGalaxyScene();
  const cam: CamState = { cur: homeCam(), to: homeCam(), vel: { x: 0, z: 0 } };
  const head = { top: 0, bottom: 0, right: 0 };
  const still = reducedMotion();
  let t0 = -1, last = -2;
  animate(cv, (t) => {
    const { ctx, w, h } = fitCanvas(cv);
    if (!w || !h) return;
    if (t0 < 0) t0 = t;
    const n = PATH.length;
    // Una vuelta: los 13 pasos y un compás con todo hecho; después arranca de nuevo.
    const idx = still ? 3 : Math.floor(Math.max(0, t - t0 - 900) / STEP) % (n + 1);
    const sel: AgentId | null = idx < n ? PATH[idx].id : null;
    const states: Partial<Record<AgentId, StarState>> = {};
    PATH.forEach((a, i) => { states[a.id] = { status: i < idx ? 'listo' : i === idx ? 'trabajando' : 'sin_empezar' }; });
    const working: Partial<Record<AgentId, string>> = sel ? { [sel]: 'Trabajando' } : {};
    // En angosto solo se lee el nombre del paso en curso: así no se pisan.
    const narrow = w < 560;
    PATH.forEach((a) => { a.name = narrow && a.id !== sel ? '' : NAMES.get(a.id)!; });
    (Object.keys(SHORTS) as AgentId[]).forEach((id) => { SHORT[id] = narrow && id !== sel ? '' : SHORTS[id]; });
    const zoom = narrow ? Math.max(0.62, Math.min(1, (w - 40) / 500)) : Math.max(0.55, Math.min(1, (w - 40) / 640));
    cam.cur.zoom = cam.to.zoom = zoom;
    // En compu el panel del agente flota a la derecha: la galaxia se acomoda en el resto.
    const pane = host.querySelector<HTMLElement>('.tbp5');
    const inset = pane && w >= 700 && getComputedStyle(pane).position === 'absolute' ? pane.offsetWidth + 10 : 0;
    scene.paint(ctx, w, h, t, cam, { states, selected: sel, hover: null, inset, head, working, still });
    if (idx !== last) { last = idx; host.dispatchEvent(new CustomEvent('tb:step', { detail: idx })); }
  });
}

document.querySelectorAll<HTMLCanvasElement>('canvas[data-galaxia-tb]').forEach(mount);
