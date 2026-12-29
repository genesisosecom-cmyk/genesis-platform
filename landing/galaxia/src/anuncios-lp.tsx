// Ad Radar y Funnel Hacking en la landing: las pantallas reales de Anuncios de la app (app/src/ads/Explore.tsx
// y app/src/ads/BrandScraper.tsx, copia de la rama de prueba) con anuncios reales y públicos guardados en src/anuncios-demo.js.
// Cada una se maneja sola: Explore arranca en Suplementos y busca; Brand Scraper arranca con la marca abierta. Se frenan fuera de pantalla y con movimiento reducido quedan quietas.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Explore from '../app/src/ads/Explore';
import BrandScraper from '../app/src/ads/BrandScraper';
import { caja } from './caja';
import './app-base.css';
import 'app-globals.css';

const zz = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
const escribir = (el: HTMLInputElement, v: string) => { setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };

function vigilar(host: HTMLElement) {
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.3 }).observe(host);
  const enVista = async () => { while (!visible) await zz(250); };
  const espera = async (ms: number) => { for (let t = 0; t < ms; t += 100) { await enVista(); await zz(100); } };
  const tipear = async (el: HTMLInputElement, txt: string) => { for (let i = 1; i <= txt.length; i++) { await enVista(); escribir(el, txt.slice(0, i)); await zz(70); } };
  const hasta = async <T,>(f: () => T | null | undefined) => { for (;;) { const v = f(); if (v) return v; await zz(150); } };
  return { enVista, espera, tipear, hasta };
}

function ar(host: HTMLElement) {
  caja(host, (w) => (w < 760 ? 760 : 720));
  createRoot(host).render(<div className="ads ads--embedded"><Explore onBrand={() => {}} /></div>);
  host.setAttribute('inert', '');
  const { espera, tipear, hasta } = vigilar(host);
  const q = <T extends Element>(s: string) => host.querySelector<T>(s);
  // Un acceso rápido por su lugar: espera a que se pueda tocar y lo deja a la vista en la fila.
  const acceso = async (i: number) => {
    const b = await hasta(() => { const x = host.querySelectorAll<HTMLButtonElement>('.ex__preset')[i]; return x && !x.disabled ? x : null; });
    b.click();
    b.parentElement!.scrollLeft = b.offsetLeft - b.parentElement!.offsetLeft - 16;
  };
  (async () => {
    const input = await hasta(() => q<HTMLInputElement>('.ex__search input'));
    await acceso(11);
    if (quieto) return;
    for (;;) {
      await espera(5000);
      q<HTMLButtonElement>('.ex__applied .ex__link')?.click();
      for (const txt of ['metabolae', 'ag1', 'resilia']) {
        await tipear(input, txt);
        await espera(400);
        q<HTMLButtonElement>('.ex__search button[type="submit"]')?.click();
        await espera(4500);
      }
      await acceso(11);
    }
  })();
}

// La marca de ejemplo ya está abierta de entrada (nada depende de que arranque la animación); después
// la pantalla baja sola por sus funnels y vuelve arriba.
function FunnelHacking() {
  const [marca, setMarca] = useState<number | null>(1);
  return <div className="ads ads--embedded"><BrandScraper brandId={marca} onPick={setMarca} /></div>;
}

function fh(host: HTMLElement) {
  caja(host, (w) => (w < 760 ? 760 : 720));
  createRoot(host).render(<FunnelHacking />);
  host.setAttribute('inert', '');
  const { espera, hasta } = vigilar(host);
  const q = <T extends Element>(s: string) => host.querySelector<T>(s);
  (async () => {
    escribir(await hasta(() => q<HTMLInputElement>('.bs input')), 'Metabolae');
    await hasta(() => q('.fn'));
    if (quieto) return;
    const tira = q<HTMLElement>('.ads')!;
    tira.style.transition = 'transform 1.5s cubic-bezier(.6,0,.2,1)';
    const ir = async (el: Element | null, ms: number) => {
      const s = host.getBoundingClientRect().width / host.offsetWidth || 1;
      const y = el ? (el.getBoundingClientRect().top - tira.getBoundingClientRect().top) / s - 20 : 0;
      tira.style.transform = `translateY(${-Math.max(0, Math.round(y))}px)`;
      await espera(ms);
    };
    for (;;) {
      await ir(null, 4000);
      const f = host.querySelectorAll('.fn');
      if (host.offsetWidth < 760) {
        await ir(f[0].querySelector('.fn__step--page'), 4000);
        await ir(f[0].querySelector('.fn__step--next'), 4000);
      } else await ir(f[0], 4500);
      await ir(f[1], 4500);
      await ir(f[2], 4500);
    }
  })();
}

const a = document.querySelector<HTMLElement>('[data-ar-app]');
if (a) ar(a);
const f = document.querySelector<HTMLElement>('[data-fh-app]');
if (f) fh(f);
