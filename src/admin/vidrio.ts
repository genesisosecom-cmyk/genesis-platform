/**
 * Vidrio líquido del admin. Va solo en piezas que flotan sobre contenido: ver .claude/marca.md.
 * El vidrio (desenfoque, color y filo de luz) es CSS y anda en todos lados: .vidrio en vidrio.css.
 * Esto suma la lente: el borde curva lo que pasa por detrás. Solo Chrome, Edge y Android saben
 * usar un filtro SVG sobre el fondo; en Safari, iPhone y Firefox queda el vidrio sin la curva.
 */
import { useCallback, useRef } from 'react';
import './vidrio.css';

const NS = 'http://www.w3.org/2000/svg';
let n = 0;
let caja: SVGSVGElement | null = null;

const conLente = () => typeof navigator !== 'undefined' && 'userAgentData' in navigator && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');

/** Cuánto y hacia dónde corre cada punto: nada en el centro, cada vez más cerca del filo. */
const mapas = new Map<string, string>();
function mapa(w: number, h: number, radio: number, borde: number) {
  const clave = `${w}x${h}x${radio}x${borde}`;
  const ya = mapas.get(clave);
  if (ya) return ya;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(w, h);
  const r = Math.min(radio, w / 2, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
      const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
      const largo = Math.hypot(ax, ay);
      const adentro = r - largo - Math.min(Math.max(qx, qy), 0); // distancia al filo
      let dx = 0, dy = 0;
      if (adentro < borde) {
        const t = 1 - Math.max(0, adentro) / borde;
        const fuerza = 1 - Math.sqrt(1 - t * t);
        const nx = largo > 0 ? ax / largo : qx > qy ? 1 : 0, ny = largo > 0 ? ay / largo : qx > qy ? 0 : 1;
        dx = -nx * Math.sign(px) * fuerza;
        dy = -ny * Math.sign(py) * fuerza;
      }
      const i = (y * w + x) * 4;
      img.data[i] = 128 + dx * 127; img.data[i + 1] = 128 + dy * 127; img.data[i + 2] = 128; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  if (mapas.size > 24) mapas.clear();
  mapas.set(clave, url);
  return url;
}

function crear(tag: string, attrs: Record<string, string>) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** Ref para una pieza con clase .vidrio: le agrega la lente donde el navegador puede. */
export function useVidrio<T extends HTMLElement>({ borde = 16, fuerza = 34 }: { borde?: number; fuerza?: number } = {}) {
  const soltar = useRef<(() => void) | null>(null);
  return useCallback((el: T | null) => {
    soltar.current?.();
    soltar.current = null;
    if (!el || !conLente()) return;
    if (!caja) {
      caja = crear('svg', { width: '0', height: '0', 'aria-hidden': 'true', style: 'position:absolute' }) as SVGSVGElement;
      document.body.append(caja);
    }
    const id = `vidrio-${++n}`;
    const filtro = crear('filter', { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', x: '0', y: '0' });
    const imagen = crear('feImage', { x: '0', y: '0', preserveAspectRatio: 'none', result: 'mapa' });
    filtro.append(imagen, crear('feDisplacementMap', { in: 'SourceGraphic', in2: 'mapa', scale: String(fuerza * 2), xChannelSelector: 'R', yChannelSelector: 'G' }));
    caja.append(filtro);
    const medir = () => {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      for (const e of [filtro, imagen]) { e.setAttribute('width', String(w)); e.setAttribute('height', String(h)); }
      imagen.setAttribute('href', mapa(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, borde));
      el.style.setProperty('--v-lente', `url(#${id})`);
    };
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    soltar.current = () => { o.disconnect(); filtro.remove(); };
  }, [borde, fuerza]);
}
