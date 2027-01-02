/** Piezas comunes de los gráficos del admin: crear elementos, escalas, curvas, vidrio dibujado, cartel y toque. */

const NS = 'http://www.w3.org/2000/svg';
type Attrs = Record<string, string | number | null | undefined>;
type Hijo = Node | string | null | undefined;

/** Elemento SVG. Los atributos en null no se ponen. */
export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...hijos: Hijo[]): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, String(v));
  e.append(...hijos.filter((x): x is Node | string => x != null));
  return e;
}
/** Elemento HTML. El texto entra siempre como texto, nunca como HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...hijos: Hijo[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, String(v));
  e.append(...hijos.filter((x): x is Node | string => x != null));
  return e;
}

let serie = 0;
/** Id único para degradados y recortes. */
export const nuevoId = () => `lum${++serie}`;

export type Formato = (v: number | null) => string;
export const esNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const n1 = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 });
export const quieto = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** El naranja de la marca se enciende hacia la luz de la llama; los demás colores, solo hacia el blanco. */
export const esMarca = (c: string) => /--chart-1\b/.test(c);
export const luzDe = (c: string) => (esMarca(c) ? 'lum-s-luz' : 'lum-s-luz2');

/** Escala que arranca en cero y termina en un número redondo. */
export function escala(vals: (number | null | undefined)[]) {
  const ok = vals.filter(esNum);
  const max = Math.max(0, ...ok);
  const min = Math.min(0, ...ok);
  const bruto = (max - min || 1) / 3;
  const p = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= bruto * 0.999) ?? 10 * p;
  const tope = Math.ceil(max / paso - 1e-9) * paso || paso;
  const piso = Math.floor(min / paso + 1e-9) * paso;
  const marcas: number[] = [];
  for (let v = piso; v <= tope + paso / 1e6; v += paso) marcas.push(Number(v.toPrecision(12)));
  return { piso, tope, marcas };
}

/** El número del eje, corto: US$ 12.000 se escribe $12k. */
export function corto(v: number, f: Formato) {
  if (!v) return '0';
  const largo = String(f(v));
  if (largo.length <= 6 && !/US/.test(largo)) return largo;
  const pre = (largo.replace(/^[-−]\s*/, '').match(/^[^\d-]+/) ?? [''])[0].trim();
  const suf = /%/.test(largo) ? '%' : '';
  const a = Math.abs(v);
  const c = a >= 1e6 ? `${n1(a / 1e6)}M` : a >= 1e3 ? `${n1(a / 1e3)}k` : n1(a);
  const moneda = pre.replace(/^(US\$|USD)$/, '$');
  return `${v < 0 ? '-' : ''}${moneda}${moneda && moneda !== '$' ? ' ' : ''}${c}${suf}`;
}

export const FUENTE_EJE = "400 11.5px 'Inter Tight', Inter, sans-serif";
const FUENTE_NUM = "500 12.5px 'Inter Tight', Inter, sans-serif";
let lapiz: CanvasRenderingContext2D | null = null;
export function ancho(t: string, fuente = FUENTE_NUM) {
  lapiz ??= document.createElement('canvas').getContext('2d');
  if (!lapiz) return t.length * 7;
  lapiz.font = fuente;
  return lapiz.measureText(t).width;
}
export function recorte(t: string, w: number, fuente: string) {
  if (ancho(t, fuente) <= w) return t;
  let a = t;
  while (a.length > 1 && ancho(`${a}…`, fuente) > w) a = a.slice(0, -1);
  return `${a.trimEnd()}…`;
}

export type Punto = [number, number];
/** Curva monótona: pasa por los datos y no inventa picos. Devuelve el trazo y su altura en cada x. */
export function curva(p: Punto[]): { d: string; en: (x: number) => number } {
  const n = p.length;
  if (n === 1) return { d: `M${p[0][0]},${p[0][1]}`, en: () => p[0][1] };
  const dx: number[] = [];
  const m: number[] = [];
  const t: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) d += `C${p[i][0] + dx[i] / 3},${p[i][1] + (t[i] * dx[i]) / 3} ${p[i + 1][0] - dx[i] / 3},${p[i + 1][1] - (t[i + 1] * dx[i]) / 3} ${p[i + 1][0]},${p[i + 1][1]}`;
  const en = (x: number) => {
    let i = 0;
    while (i < n - 2 && x > p[i + 1][0]) i++;
    const u = lim((x - p[i][0]) / dx[i], 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p[i][1] + (u3 - 2 * u2 + u) * dx[i] * t[i] + (-2 * u3 + 3 * u2) * p[i + 1][1] + (u3 - u2) * dx[i] * t[i + 1];
  };
  return { d, en };
}

/** Degradado vertical en píxeles del gráfico: más arriba, más encendido. */
export const grad = (id: string, c: string, y1: number, y2: number, paradas: [number, string, number][]) =>
  s('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1, y2, style: `--c:${c}` }, ...paradas.map(([o, k, op]) => s('stop', { offset: o, class: k, 'stop-opacity': op })));

/** Reflejo del vidrio, de esquina a esquina. */
export const reflejo = (id: string, a: number, b: number) =>
  s('linearGradient', { id, x1: 0, x2: 1, y1: 0, y2: 1 }, ...([[0, a], [0.42, 0.03], [0.75, 0], [1, b]] as const).map(([o, op]) => s('stop', { offset: o, 'stop-color': '#fff', 'stop-opacity': op })));

/** Borde de una pieza de vidrio: línea fina y filo de luz en dos esquinas opuestas. */
export const canto = (x: number, y: number, w: number, hh: number, r: number) => [
  s('rect', { x: x + 0.5, y: y + 0.5, width: w - 1, height: hh - 1, rx: r, class: 'lum-g-borde' }),
  s('path', { class: 'lum-g-filo', d: `M${x + 1.2},${y + Math.min(hh * 0.45, r + 34)}V${y + r}A${r},${r} 0 0 1 ${x + r},${y + 1.2}` }),
  s('path', { class: 'lum-g-filo', opacity: 0.5, d: `M${x + w - 1.2},${y + hh - Math.min(hh * 0.3, r + 16)}V${y + hh - r}A${r},${r} 0 0 1 ${x + w - r},${y + hh - 1.2}` }),
];

export type Fila = { c: string; n: string; v: string } | { evento: string };
/** Cartel de vidrio con los valores. Va arriba del punto, para no tapar el dato. */
export function cartel(caja: HTMLElement) {
  const e = h('div', { class: 'lum-chip', 'aria-hidden': 'true' });
  caja.append(e);
  return {
    ver(titulo: string, filas: Fila[], x: number, y: number) {
      e.replaceChildren(
        ...(titulo ? [h('b', {}, titulo)] : []),
        ...filas.map((f) => ('evento' in f ? h('p', { class: 'lum-ev' }, f.evento) : h('p', { style: `--c:${f.c}` }, h('i'), h('span', {}, f.n), h('strong', {}, f.v)))),
      );
      const w = e.offsetWidth;
      const izq = lim(x - w / 2, -6, Math.max(-6, caja.clientWidth - w + 6));
      e.style.transform = `translate(${Math.round(izq)}px,${Math.round(y - e.offsetHeight)}px)`;
      e.classList.add('on');
    },
    ocultar() { e.classList.remove('on'); },
  };
}

/** Mouse, dedo y flechas del teclado: avisa en qué dato se está (−1, en ninguno). */
export function tocar(el: HTMLElement, cual: (x: number, y: number) => number, n: number, ver: (i: number) => void, salir: () => void) {
  let i = -1;
  let espera = 0;
  const ir = (k: number) => {
    if (k === i) return;
    i = k;
    if (k < 0) salir();
    else ver(k);
  };
  const mover = (e: PointerEvent) => {
    window.clearTimeout(espera);
    const r = el.getBoundingClientRect();
    ir(cual(e.clientX - r.left, e.clientY - r.top));
  };
  el.addEventListener('pointermove', mover);
  el.addEventListener('pointerdown', mover);
  // Con el dedo, el cartel queda un momento después de levantarlo.
  el.addEventListener('pointerleave', (e) => {
    window.clearTimeout(espera);
    if (e.pointerType === 'touch') espera = window.setTimeout(() => ir(-1), 2600);
    else ir(-1);
  });
  el.addEventListener('pointercancel', () => ir(-1));
  el.tabIndex = 0;
  el.addEventListener('keydown', (e) => {
    const p = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
    if (p) {
      e.preventDefault();
      ir(lim((i < 0 ? (p > 0 ? -1 : n) : i) + p, 0, n - 1));
    } else if (e.key === 'Escape') ir(-1);
  });
  el.addEventListener('blur', () => ir(-1));
}
