// Ad Radar y Funnel Hacking en la landing: las pantallas reales de Anuncios de la app (app/src/ads/Explore.tsx
// y app/src/ads/BrandScraper.tsx, copia de la rama de prueba) con los datos de ejemplo de su demo (app/src/ads/demo.ts).
// Cada una se maneja sola: Explore busca y cambia de acceso rápido; Brand Scraper busca la marca de ejemplo,
// la abre y despliega su primer funnel. Se frenan fuera de pantalla y con movimiento reducido quedan quietas.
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
  if (quieto) return;
  const { espera, tipear, hasta } = vigilar(host);
  const q = <T extends Element>(s: string) => host.querySelector<T>(s);
  (async () => {
    const input = await hasta(() => q<HTMLInputElement>('.ex__search input'));
    for (;;) {
      await espera(2500);
      for (const txt of ['destornillador', 'organizador']) {
        await tipear(input, txt);
        await espera(400);
        q<HTMLButtonElement>('.ex__search button[type="submit"]')?.click();
        await espera(4500);
        escribir(input, '');
      }
      for (const i of [11, 6, 0]) {
        host.querySelectorAll<HTMLButtonElement>('.ex__preset')[i]?.click();
        await espera(4000);
      }
    }
  })();
}

function FunnelHacking() {
  const [marca, setMarca] = useState<number | null>(null);
  return <div className="ads ads--embedded"><BrandScraper brandId={marca} onPick={setMarca} /></div>;
}

function fh(host: HTMLElement) {
  caja(host, (w) => (w < 760 ? 760 : 720));
  createRoot(host).render(<FunnelHacking />);
  host.setAttribute('inert', '');
  if (quieto) return;
  const { espera, tipear, hasta } = vigilar(host);
  const q = <T extends Element>(s: string) => host.querySelector<T>(s);
  (async () => {
    for (;;) {
      const input = await hasta(() => q<HTMLInputElement>('.bs input'));
      await espera(1800);
      await tipear(input, 'Casa Norte');
      await espera(400);
      q<HTMLButtonElement>('.bs button[type="submit"]')?.click();
      (await hasta(() => q<HTMLButtonElement>('.bs__hit'))).click();
      await hasta(() => q('.bs__report'));
      await espera(3500);
      q<HTMLButtonElement>('.fn__toggle')?.click();
      await espera(6500);
      q<HTMLButtonElement>('.bs__back')?.click();
      await espera(600);
    }
  })();
}

const a = document.querySelector<HTMLElement>('[data-ar-app]');
if (a) ar(a);
const f = document.querySelector<HTMLElement>('[data-fh-app]');
if (f) fh(f);
