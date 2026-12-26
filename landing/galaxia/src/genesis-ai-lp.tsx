// Genesis AI en la landing: la pantalla real de la app (app/src/genesis-ai, copia de la rama de prueba)
// en su modo de ejemplo, que se maneja sola: escribe una pregunta en la caja, la manda, muestra cómo
// trabaja y la respuesta, y vuelve al inicio. Se frena fuera de pantalla y con movimiento reducido queda quieta.
import { createRoot } from 'react-dom/client';
import GenesisWorkspace from '../app/src/genesis-ai/GenesisWorkspace';
import './app-base.css';
import 'app-globals.css';

const PREGUNTA = 'Mi hook rate ya está arriba de 30 % y casi no vendo. ¿Qué reviso?';
const zz = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mount(host: HTMLElement) {
  createRoot(host).render(<GenesisWorkspace />);
  host.setAttribute('inert', '');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.35 }).observe(host);
  const enVista = async () => { while (!visible) await zz(250); };
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  const escribir = (ta: HTMLTextAreaElement, v: string) => { setter.call(ta, v); ta.dispatchEvent(new Event('input', { bubbles: true })); };
  const q = <T extends Element>(s: string) => host.querySelector<T>(s);
  (async () => {
    for (;;) {
      await enVista();
      await zz(1800);
      const ta = q<HTMLTextAreaElement>('.gai textarea');
      if (!ta) { await zz(300); continue; }
      for (let i = 1; i <= PREGUNTA.length; i++) { await enVista(); escribir(ta, PREGUNTA.slice(0, i)); await zz(34); }
      await zz(450);
      q<HTMLButtonElement>('.gai-comp__send')?.click();
      // El pedido de ejemplo tarda unos 8 s; después la respuesta queda a la vista.
      await zz(1500);
      while (q('.gai-comp__stop')) await zz(250);
      await zz(7000);
      await enVista();
      [...host.querySelectorAll<HTMLButtonElement>('.gai__tools .gai-btn')].find((b) => b.textContent?.includes('Nuevo chat'))?.click();
      await zz(900);
      window.dispatchEvent(new Event('gai-demo-reset'));
      await zz(500);
    }
  })();
}

document.querySelectorAll<HTMLElement>('[data-gai-app]').forEach(mount);
