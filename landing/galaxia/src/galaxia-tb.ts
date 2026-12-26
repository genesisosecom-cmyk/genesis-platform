// La galaxia del Test Builder para la sección del Test Builder: el mismo dibujo de la app (galaxyScene.ts),
// pero viva: los 13 agentes se pasan el trabajo de a uno. Cada paso dura STEP ms; cuando cambia, avisa al
// contenedor [data-tb] con el evento "tb:step" (detail = índice) para que el panel del agente se actualice.
// Se frena fuera de pantalla (animate) y con movimiento reducido queda quieta en el paso 4.
import { animate, fitCanvas, reducedMotion } from './canvas';
import { PATH, type AgentId } from './agents-lite';
import { createGalaxyScene, homeCam, type CamState, type StarState } from './galaxyScene';

const STEP = 3400;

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
    const zoom = narrow ? Math.max(0.62, Math.min(1, (w - 40) / 500)) : Math.max(0.55, Math.min(1, (w - 40) / 640));
    cam.cur.zoom = cam.to.zoom = zoom;
    // En compu el panel del agente flota a la derecha: la galaxia se acomoda en el resto.
    const pane = host.querySelector<HTMLElement>('.tbp5');
    const inset = pane && w >= 700 && getComputedStyle(pane).position === 'absolute' ? pane.offsetWidth + 10 : 0;
    const out = scene.paint(ctx, w, h, t, cam, { states, selected: sel, hover: null, inset, head, working, still, onlyLive: true });
    // Una línea de luz baja del agente activo hasta su ficha, que queda debajo de la galaxia.
    const hit = sel ? out.hits.find((x) => x.id === sel) : null;
    if (hit) {
      const x0 = hit.x, y0 = hit.y + 14, x1 = w / 2, y1 = h;
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(255,106,26,0.55)');
      g.addColorStop(1, 'rgba(255,106,26,0.75)');
      ctx.save();
      ctx.strokeStyle = g;
      ctx.lineWidth = 1;
      ctx.shadowColor = 'rgba(255,106,26,0.7)';
      ctx.shadowBlur = 8;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, x1, y1);
      ctx.stroke();
      ctx.restore();
    }
    if (idx !== last) { last = idx; host.dispatchEvent(new CustomEvent('tb:step', { detail: idx })); }
  });
}

document.querySelectorAll<HTMLCanvasElement>('canvas[data-galaxia-tb]').forEach(mount);
