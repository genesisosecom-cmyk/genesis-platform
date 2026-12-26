// Fast Roadmap en la landing: la pantalla real de la clase de la app (app/src/pages/ModuleDetailPage.tsx, copia de la
// rama de prueba) con las clases que ya nombra la landing y sin videos. Se maneja sola: marca la clase como
// completada, pasa a la siguiente y al terminar vuelve a empezar. Se frena fuera de pantalla; con movimiento reducido queda quieta.
import { createRoot } from 'react-dom/client';
import ModuleDetailPage from '../app/src/pages/ModuleDetailPage';
import { fr, MODULO } from './fr-demo';
import { caja } from './caja';
import './app-base.css';
import 'app-globals.css';

const zz = (ms: number) => new Promise((r) => setTimeout(r, ms));
const host = document.querySelector<HTMLElement>('[data-fr-app]');
if (host) {
  caja(host, (w) => (w < 760 ? 1280 : 880));
  createRoot(host).render(<ModuleDetailPage />);
  host.setAttribute('inert', '');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let visible = false;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.25 }).observe(host);
    const espera = async (ms: number) => { for (let t = 0; t < ms; t += 100) { while (!visible) await zz(250); await zz(100); } };
    (async () => {
      for (;;) {
        for (const l of MODULO.lessons.slice(0, 6)) {
          fr.ir(l.id);
          await espera(2200);
          fr.marcar(l.id);
          await espera(1600);
        }
        await espera(2600);
        fr.reiniciar();
        await espera(800);
      }
    })();
  }
}
