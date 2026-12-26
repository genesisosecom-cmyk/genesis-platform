// Test Builder en la landing: la pantalla real de la app (app/src/pages/TestBuilderPage.tsx, copia de la rama
// de prueba) en su modo de ejemplo, con el test "Canela en cápsulas" de la demo de la app.
// Se maneja sola: el Validador trabaja (el mismo pedido de ejemplo que la demo de la app con ?trabajando=validador),
// muestra su paso, y la galaxia pasa al Investigador y a Cotización abriendo la pestaña de cada uno.
// Se frena fuera de pantalla y con movimiento reducido queda quieta en el Validador.
import { createRoot } from 'react-dom/client';
import TestBuilderPage from '../app/src/pages/TestBuilderPage';
import { patchRun, runKey } from '../app/src/testbuilder/runs';
import './app-base.css';
import 'app-globals.css';

// El pedido de ejemplo de la app (TestBuilderPage, ?trabajando=validador&escribiendo), tal cual.
const PASOS = ['Leyendo tu test', 'Leyendo el método', 'Buscando anuncios que ya escalan', 'Buscando en la Biblioteca de anuncios de Meta'];
const TEXTO = 'Miré la Biblioteca de anuncios de Meta en Argentina: hay **4 marcas** vendiendo canela de Ceilán, la más grande con 38 anuncios activos desde agosto.';
const zz = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tamaño: con 1000 px o más, o en celular, la app va a su ancho real; entre 760 y 1000 px se arma a 1000 y se achica
 *  entera, para que se vea la versión de compu de la app y no una disposición que la app no tiene. */
function medir(box: HTMLElement, host: HTMLElement) {
  const W = box.clientWidth, H = W < 760 ? 700 : 740;
  const ancho = W >= 1000 || W < 760 ? W : 1000, s = W / ancho;
  host.style.width = `${ancho}px`;
  host.style.height = `${H}px`;
  host.style.transform = s === 1 ? '' : `scale(${s})`;
  box.style.height = `${Math.round(H * s)}px`;
}

function mount(host: HTMLElement) {
  const box = host.parentElement!;
  medir(box, host);
  new ResizeObserver(() => medir(box, host)).observe(box);
  createRoot(host).render(<TestBuilderPage demo />);
  host.setAttribute('inert', '');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.3 }).observe(host);
  const enVista = async () => { while (!visible) await zz(250); };
  const espera = async (ms: number) => { for (let t = 0; t < ms; t += 100) { await enVista(); await zz(100); } };
  const seg = (i: number) => host.querySelectorAll<HTMLButtonElement>('.tbh__seg')[i];
  const pestaña = (txt: string) => [...host.querySelectorAll<HTMLButtonElement>('.tbp__tabs button')].find((b) => b.textContent === txt);
  const key = runKey('validador', 'demo');
  const base = { agent: 'validador' as const, testId: 'demo' };

  (async () => {
    while (!seg(1)) await zz(200);
    for (;;) {
      await enVista();
      seg(1).click();
      pestaña('Chat')?.click();
      await espera(1800);
      // El Validador trabaja: los pasos de a uno, después escribe.
      const startedAt = Date.now();
      patchRun(key, base, { busy: true, startedAt, live: '', savedLine: null, activity: PASOS[0], steps: [{ label: PASOS[0], at: 0, done: false }] });
      for (let i = 1; i < PASOS.length; i++) {
        await espera(1300);
        patchRun(key, base, (r) => ({ activity: PASOS[i], steps: [...r.steps.map((s) => ({ ...s, done: true })), { label: PASOS[i], at: Date.now() - startedAt, done: false }] }));
      }
      await espera(1500);
      patchRun(key, base, (r) => ({ activity: null, steps: r.steps.map((s) => ({ ...s, done: true })) }));
      for (let i = 2; i <= TEXTO.length; i += 2) { await enVista(); patchRun(key, base, { live: TEXTO.slice(0, i) }); await zz(28); }
      await espera(700);
      patchRun(key, base, { busy: false, live: '', savedLine: { id: 'demo-lp', role: 'assistant', content: TEXTO } });
      await espera(3500);
      pestaña('El paso')?.click();
      await espera(4000);
      // La galaxia pasa al Investigador (frenado, te espera) y a Cotización.
      for (const i of [2, 3]) {
        seg(i).click();
        await zz(350);
        pestaña('El paso')?.click();
        await espera(4200);
      }
      patchRun(key, base, { savedLine: null });
    }
  })();
}

const host = document.querySelector<HTMLElement>('[data-tb-app]');
if (host) mount(host);
