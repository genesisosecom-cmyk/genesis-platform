// Contactos en la landing: el componente real de la app (app/src/testbuilder/Contactos.tsx, copia de la rama de prueba)
// en su modo de ejemplo, abierto. Se maneja solo: reclama el Laboratorio, muestra los datos de ejemplo y vuelve a empezar.
// Se frena fuera de pantalla y con movimiento reducido queda quieto.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Contactos from '../app/src/testbuilder/Contactos';
import { caja } from './caja';
import './app-base.css';
import 'app-globals.css';
import '../app/src/testbuilder/testbuilder.css';

const zz = (ms: number) => new Promise((r) => setTimeout(r, ms));
let reiniciar = () => {};
function Vuelta() {
  const [n, setN] = useState(0);
  reiniciar = () => setN((x) => x + 1);
  return <div className="tb2"><Contactos key={n} demo /></div>;
}

const host = document.querySelector<HTMLElement>('[data-ct-app]');
if (host) {
  caja(host, (w) => (w < 760 ? 640 : 600));
  createRoot(host).render(<Vuelta />);
  host.setAttribute('inert', '');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let visible = false;
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.3 }).observe(host);
    const espera = async (ms: number) => { for (let t = 0; t < ms; t += 100) { while (!visible) await zz(250); await zz(100); } };
    (async () => {
      for (;;) {
        await espera(2600);
        // Un clic en cualquier parte de la página cierra el desplegable, como en la app: si quedó cerrado, se abre de nuevo.
        if (!host.querySelector('.tbc__pop')) host.querySelector<HTMLButtonElement>('.tbc > button')?.click();
        await espera(300);
        host.querySelectorAll<HTMLButtonElement>('.tbc__claim')[0]?.click();
        for (let t = 0; t < 6000; t += 500) {
          await espera(500);
          if (!host.querySelector('.tbc__pop')) host.querySelector<HTMLButtonElement>('.tbc > button')?.click();
        }
        reiniciar();
        await espera(400);
      }
    })();
  }
}
