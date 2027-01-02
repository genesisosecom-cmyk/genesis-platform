/**
 * Los gráficos del admin: brasa adentro de vidrio (elegido por Santi el 2/1/2027).
 * Cada función dibuja en un contenedor vacío con los datos que le pasa su componente (ver Lienzo.tsx).
 * La altura, el largo o la cantidad de marcas encendidas es siempre el dato; el vidrio nunca lo deforma.
 */
import {
  ancho, canto, cartel, corto, curva, escala, esMarca, esNum, FUENTE_EJE, grad, h, lim, luzDe, n1, nuevoId, quieto, recorte, reflejo, s, tocar, type Formato, type Punto,
} from './utiles';

export interface SerieLum { name: string; values: (number | null)[]; c: string }

// ---------- Líneas y áreas: cortina de filamentos con una lupa de vidrio ----------

export interface DatosTiempo { rotulos: string[]; series: SerieLum[]; format: Formato; alto: number; label: string; marcas: { i: number; label: string }[] }

const LUPA = 46;
export function tiempo(caja: HTMLElement, p: DatosTiempo) {
  const id = nuevoId();
  const W = caja.clientWidth;
  const H = p.alto;
  const n = p.rotulos.length;
  const S = p.series;
  const E = escala(S.flatMap((x) => x.values));
  const ejes = E.marcas.map((v) => corto(v, p.format));
  const izq = Math.max(...ejes.map((t) => ancho(t, FUENTE_EJE))) + 12;
  const der = LUPA / 2 + 4;
  const arriba = 22;
  const y0 = H - 30;
  const xs = p.rotulos.map((_, i) => (n === 1 ? (izq + W - der) / 2 : izq + 10 + (i * (W - der - izq - 10)) / (n - 1)));
  const Y = (v: number) => y0 - ((v - E.piso) / (E.tope - E.piso)) * (y0 - arriba);
  const cero = Y(0);

  const defs = s('defs');
  const svg = s('svg', { height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': p.label }, defs);
  E.marcas.forEach((v, i) => svg.append(
    s('line', { class: v === 0 ? 'lum-base' : 'lum-grid', x1: izq, x2: W - 2, y1: Y(v), y2: Y(v) }),
    s('text', { x: izq - 9, y: Y(v) + 4, 'text-anchor': 'end' }, ejes[i]),
  ));

  // Un día sin dato corta la línea en tramos.
  const tramos = S.map((x) => {
    const r: Punto[][] = [];
    let a: Punto[] = [];
    for (let i = 0; i < n; i++) {
      const v = x.values[i];
      if (esNum(v)) a.push([xs[i], Y(v)]);
      else if (a.length) { r.push(a); a = []; }
    }
    if (a.length) r.push(a);
    return r.map((pts) => ({ pts, ...curva(pts) }));
  });

  const tinta = s('g', { id: `${id}-t` });
  svg.append(tinta);
  // La cortina va solo en la primera serie: con más de una se ensucia. El filamento fuerte es un dato; los finos, la curva.
  if (S.length) {
    defs.append(grad(`${id}-f`, S[0].c, arriba, cero, [[0, luzDe(S[0].c), 1], [0.4, 'lum-s-c', 0.8], [1, 'lum-s-c', 0.05]]));
    const g = s('g', { opacity: S.length > 1 ? 0.5 : 1 });
    const paso = W < 480 ? 4.6 : 5.4;
    for (const t of tramos[0]) {
      const pts = t.pts;
      const pocos = pts.length < 40;
      const lugares: [number, boolean][] = [];
      if (pts.length > 1) {
        const k = Math.max(1, Math.round((pts[pts.length - 1][0] - pts[0][0]) / (pts.length - 1) / paso));
        for (let i = 0; i < pts.length - 1; i++) for (let m = 0; m < k; m++) lugares.push([pts[i][0] + (m * (pts[i + 1][0] - pts[i][0])) / k, !m]);
      }
      lugares.push([pts[pts.length - 1][0], true]);
      for (const [x, dato] of lugares) {
        const y = t.en(x);
        if (Math.abs(cero - y) < 1.5) continue;
        const fuerte = dato && pocos;
        g.append(s('line', { class: `lum-fil${fuerte ? ' dia' : ''}`, style: `--i:${Math.round(((x - izq) / W) * 500)}`, x1: x, x2: x + 0.01, y1: cero, y2: y + (y < cero ? 1.5 : -1.5), stroke: `url(#${id}-f)`, opacity: fuerte ? 1 : 0.5 }));
      }
    }
    tinta.append(g);
  }
  S.forEach((x, j) => {
    defs.append(grad(`${id}-l${j}`, x.c, arriba, cero, [[0, luzDe(x.c), 1], [0.5, 'lum-s-c', 1], [1, 'lum-s-c', 1]]));
    tramos[j].forEach((t) => {
      const g = s('g', { style: `--c:${x.c}` });
      for (const [w, o] of [[13, 0.05], [8, 0.08], [5, 0.13]]) g.append(s('path', { class: 'lum-halo', d: t.d, pathLength: 1, 'stroke-width': w, 'stroke-opacity': o }));
      g.append(s('path', { class: 'lum-linea', d: t.d, pathLength: 1, style: `stroke:url(#${id}-l${j})` }));
      if (t.pts.length === 1) g.append(s('circle', { cx: t.pts[0][0], cy: t.pts[0][1], r: 4, class: 'lum-brasa' }));
      tinta.append(g);
    });
  });
  for (const m of p.marcas) {
    const x = xs[m.i];
    if (x === undefined) continue;
    tinta.append(s('g', { class: 'lum-marca' }, s('line', { x1: x, x2: x, y1: arriba - 8, y2: y0 }), s('path', { d: `M${x} ${arriba - 14}l4.5 4.5-4.5 4.5-4.5-4.5z` })));
  }

  // Rótulos del eje: los que entran, con el último siempre.
  const hueco = Math.max(...p.rotulos.map((t) => ancho(t, FUENTE_EJE))) + 16;
  const cada = Math.max(1, Math.ceil((n - 1) / Math.max(1, Math.min(6, Math.floor((W - izq - der) / hueco)))));
  const van: number[] = [];
  for (let i = n - 1; i >= 0; i -= cada) van.push(i);
  if (van[van.length - 1] > 0 && xs[van[van.length - 1]] - xs[0] > hueco) van.push(0);
  for (const i of van) {
    const borde = i === n - 1 && xs[i] + hueco / 2 > W;
    svg.append(s('text', { x: borde ? W : xs[i], y: H - 7, 'text-anchor': borde ? 'end' : 'middle' }, p.rotulos[i]));
  }

  // La lupa estira a lo ancho lo que tiene debajo. A lo alto no toca nada.
  const r = LUPA / 2;
  const ly = arriba - 15;
  const lh = y0 - ly + 9;
  defs.append(s('clipPath', { id: `${id}-c` }, s('rect', { x: -r + 1, y: ly + 1, width: LUPA - 2, height: lh - 2, rx: r - 1 })), reflejo(`${id}-b`, 0.26, 0.13));
  const copia = s('use', { href: `#${id}-t` });
  const medida = { x: -r, y: ly, width: LUPA, height: lh };
  const lupa = s('g', { class: 'lum-lupa', 'pointer-events': 'none' },
    s('rect', { class: 'lum-sombra', x: -r + 2, y: ly + 7, width: LUPA - 4, height: lh - 2, rx: r }),
    s('g', { 'clip-path': `url(#${id}-c)` }, s('rect', { class: 'lum-g-tapa', ...medida }), s('rect', { class: 'lum-g-cuerpo', ...medida }), copia, s('rect', { ...medida, fill: `url(#${id}-b)` })),
    ...canto(-r, ly, LUPA, lh, r));
  const puntas = s('g', { class: 'lum-puntas', 'pointer-events': 'none' });
  svg.append(lupa, puntas);
  caja.append(svg);

  let ultimo = n - 1;
  while (ultimo > 0 && !S.some((x) => esNum(x.values[ultimo]))) ultimo--;
  let pos = xs[ultimo];
  let meta = pos;
  let vel = 0;
  let cuadro = 0;
  const poner = () => {
    lupa.setAttribute('transform', `translate(${pos.toFixed(2)},0)`);
    copia.setAttribute('transform', `scale(1.7,1) translate(${(-pos).toFixed(2)},0)`);
  };
  const andar = () => {
    vel = (vel + (meta - pos) * 0.2) * 0.62;
    pos += vel;
    const llego = Math.abs(vel) < 0.05 && Math.abs(meta - pos) < 0.2;
    if (llego) { pos = meta; vel = 0; }
    poner();
    cuadro = llego || !svg.isConnected ? 0 : requestAnimationFrame(andar);
  };
  const ir = (i: number) => {
    meta = xs[i];
    if (quieto()) { pos = meta; poner(); } else if (!cuadro && meta !== pos) cuadro = requestAnimationFrame(andar);
    puntas.replaceChildren(...S.flatMap((x) => {
      const v = x.values[i];
      if (!esNum(v)) return [];
      return [s('circle', { class: 'lum-aro late', style: `--c:${x.c}`, cx: xs[i], cy: Y(v), r: 9 }), s('circle', { class: 'lum-brasa', style: `--c:${x.c}`, cx: xs[i], cy: Y(v), r: 4.2 })];
    }));
  };
  poner();
  ir(ultimo);
  const ch = cartel(caja);
  const cerca = (x: number) => xs.reduce((m, q, i) => (Math.abs(q - x) < Math.abs(xs[m] - x) ? i : m), 0);
  tocar(caja, cerca, n, (i) => {
    ir(i);
    ch.ver(p.rotulos[i], [
      ...S.map((x) => ({ c: x.c, n: x.name, v: p.format(x.values[i] ?? null) })),
      ...p.marcas.filter((m) => m.i === i).flatMap((m) => m.label.split('\n').map((t) => ({ evento: `◆ ${t}` }))),
    ], xs[i], ly - 7);
  }, () => { ir(ultimo); ch.ocultar(); });
}

// ---------- Barras: tubos de vidrio que se llenan ----------

export interface DatosBarras { categorias: string[]; series: SerieLum[]; format: Formato; alto: number; label: string }

export function barras(caja: HTMLElement, p: DatosBarras) {
  const id = nuevoId();
  const W = caja.clientWidth;
  const H = p.alto;
  const C = p.categorias;
  const S = p.series;
  const n = C.length;
  const k = S.length;
  const E = escala(S.flatMap((x) => x.values));
  const ejes = E.marcas.map((v) => corto(v, p.format));
  const izq = Math.max(...ejes.map((t) => ancho(t, FUENTE_EJE))) + 12;
  const arriba = 26;
  const y0 = H - 32;
  const banda = (W - izq - 4) / n;
  const junta = W < 480 ? 5 : 8;
  const w = lim((banda * 0.8 - junta * (k - 1)) / k, 4, n * k <= 8 ? 46 : 34);
  const Y = (v: number) => y0 - ((v - E.piso) / (E.tope - E.piso)) * (y0 - arriba);
  const cero = Y(0);
  const r = Math.min(11, w / 2);

  // Desde la segunda serie, la barra lleva además la trama: se distinguen sin depender del color.
  const defs = s('defs', {},
    s('pattern', { id: `${id}-p`, patternUnits: 'userSpaceOnUse', width: 7, height: 7, patternTransform: 'rotate(45)' }, s('line', { class: 'lum-raya', x1: 1, x2: 1, y1: 0, y2: 7 })),
    ...S.map((x, j) => grad(`${id}-g${j}`, x.c, arriba, y0, [[0, luzDe(x.c), 1], [0.42, 'lum-s-c', 1], [1, 'lum-s-honda', 1]])));
  const svg = s('svg', { height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': p.label }, defs);
  E.marcas.forEach((v, i) => svg.append(
    s('line', { class: v === 0 && E.piso < 0 ? 'lum-base' : 'lum-grid', x1: izq, x2: W, y1: Y(v), y2: Y(v) }),
    s('text', { x: izq - 9, y: Y(v) + 4, 'text-anchor': 'end' }, ejes[i]),
  ));
  const textos = S.map((x) => C.map((_, i) => corto(x.values[i] ?? 0, p.format)));
  const conNumero = n * k <= 12 && Math.max(...textos.flat().map((t) => ancho(t))) <= w + junta - 1 + (k === 1 ? banda * 0.3 : 0);

  const grupos = C.map((_, i) => {
    const g = s('g', { class: 'lum-grupo' });
    const x0 = izq + banda * (i + 0.5) - (w * k + junta * (k - 1)) / 2;
    S.forEach((x, j) => {
      const v = x.values[i] ?? 0;
      const bx = x0 + j * (w + junta);
      const top = Math.min(Y(v), cero);
      const alto = Math.abs(cero - Y(v));
      const aire = Math.min(3, w * 0.12);
      const b = s('g', { style: `--c:${x.c};--i:${i * 70 + j * 60}`, opacity: v ? null : 0.38 }, s('rect', { class: 'lum-g-cuerpo', x: bx, y: arriba - 4, width: w, height: y0 - arriba + 4 + aire, rx: r }));
      if (v) {
        defs.append(s('clipPath', { id: `${id}-c${i}-${j}` }, s('rect', { x: bx + aire, y: arriba - 4 + aire, width: w - aire * 2, height: y0 - arriba + 4 - aire, rx: Math.max(1, r - aire) })));
        const liquido = s('g', { class: `lum-liq${v < 0 ? ' baja' : ''}` }, s('rect', { x: bx, y: top, width: w, height: alto, fill: `url(#${id}-g${j})` }));
        if (j) liquido.append(s('rect', { x: bx, y: top, width: w, height: alto, fill: `url(#${id}-p)` }));
        const borde = Math.min(3, Math.max(1.5, alto));
        liquido.append(s('rect', { class: esMarca(x.c) ? 'lum-menisco' : 'lum-menisco b', x: bx, y: v < 0 ? top + alto - borde : top, width: w, height: borde, rx: 1.5 }));
        b.append(s('g', { 'clip-path': `url(#${id}-c${i}-${j})` }, liquido));
      }
      b.append(s('rect', { class: 'lum-g-borde lum-tubo', x: bx + 0.5, y: arriba - 3.5, width: w - 1, height: y0 - arriba + 3 + aire, rx: r - 0.5 }));
      if (w >= 18 && v) b.append(s('rect', { class: 'lum-g-brillo', x: bx + w * 0.2, y: arriba + 4, width: Math.max(1.5, w * 0.09), height: (y0 - arriba) * 0.62, rx: 1.5 }));
      if (conNumero) b.append(s('text', { class: 'lum-num lum-val', x: bx + w / 2, y: arriba - 11, 'text-anchor': 'middle' }, textos[j][i]));
      g.append(b);
    });
    return g;
  });
  svg.append(...grupos);

  const mayor = Math.max(...C.map((c) => ancho(c, FUENTE_EJE)));
  const salto = banda >= 44 || mayor <= banda - 4 ? 1 : Math.ceil((Math.min(mayor, 60) + 8) / banda);
  C.forEach((c, i) => { if (i % salto === 0) svg.append(s('text', { x: izq + banda * (i + 0.5), y: H - 9, 'text-anchor': 'middle' }, recorte(c, banda * salto - 6, FUENTE_EJE))); });
  caja.append(svg);

  const ch = cartel(caja);
  tocar(caja, (x) => lim(Math.floor((x - izq) / banda), 0, n - 1), n, (i) => {
    grupos.forEach((g, m) => { g.classList.toggle('off', m !== i); g.classList.toggle('on', m === i); });
    ch.ver(C[i], S.map((x) => ({ c: x.c, n: x.name, v: p.format(x.values[i] ?? 0) })), izq + banda * (i + 0.5), 4);
  }, () => { grupos.forEach((g) => g.classList.remove('off', 'on')); ch.ocultar(); });
}

// ---------- Embudo: cien hilos, cada uno es el 1% ----------

export interface DatosEmbudo { pasos: { label: string; value: number }[]; format: Formato }

const HILOS = 100;
export function embudo(caja: HTMLElement, p: DatosEmbudo) {
  const P = p.pasos;
  const n = P.length;
  const W = caja.clientWidth;
  // En el celular, con más de 3 pasos, el embudo baja en vez de ir de costado.
  const baja = W < 620 && n > 3;
  const pct = P.map((x) => (x.value / P[0].value) * 100);
  const viven = pct.map((q) => (q > 0 ? lim(Math.round(q), 1, HILOS) : 0));
  const largo = baja ? 76 * n : W;
  const grosor = baja ? Math.min(150, W * 0.42) : 150;
  const sep = grosor / HILOS;
  const H = baja ? largo : grosor + 104;
  const medio = baja ? W / 2 : 52 + grosor / 2;
  const tramo = largo / n;
  const en = (i: number) => tramo * (i + 0.5);
  const id = nuevoId();
  const xy = (t: number, o: number) => (baja ? `${(medio + o).toFixed(1)},${t.toFixed(1)}` : `${t.toFixed(1)},${(medio + o).toFixed(1)}`);

  const svg = s('svg', { height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': P.map((x, i) => `${x.label}: ${p.format(x.value)}, ${n1(pct[i])}% del primer paso`).join('. ') },
    s('defs', {},
      s('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: baja ? 0 : largo, y2: baja ? largo : 0, style: '--c:var(--chart-1);--luz-n:36%' }, s('stop', { offset: 0, class: 'lum-s-luz' }), s('stop', { offset: 0.3, class: 'lum-s-c' }), s('stop', { offset: 1, class: 'lum-s-c' })),
      reflejo(`${id}-v`, 0.24, 0.1)));
  const caen = s('g');
  const brillan = s('g');
  const cuerpo = s('g', { stroke: `url(#${id})` });
  const hilos: { j: number; el: SVGElement }[] = [];
  for (let j = 0; j < HILOS; j++) {
    const o = (j % 2 ? 1 : -1) * Math.ceil(j / 2) * sep;
    const lado = o < 0 ? -1 : 1;
    // Tramos en los que este hilo sigue: un paso puede traer más gente que el anterior.
    let desde: number | null = null;
    for (let i = 0; i <= n; i++) {
      const vivo = i < n && j < viven[i];
      if (vivo && desde === null) desde = i;
      if (vivo || desde === null) continue;
      const t0 = desde === 0 ? 0 : en(desde) - tramo * 0.42;
      // Los de afuera se van primero: así el embudo se afina de a poco.
      const rango = i === n ? 0 : (j - viven[i]) / Math.max(1, viven[i - 1] - viven[i]);
      const t1 = i === n ? largo : en(i - 1) + tramo * (0.14 + 0.62 * (1 - rango) ** 0.8) + ((j * 37) % 7);
      const el = s('path', { class: 'lum-hilo', style: `--w:${Math.max(0.8, sep * 0.62).toFixed(2)};--i:${Math.round(Math.abs(o) * 4)}`, d: `M${xy(t0, o + 0.01)}L${xy(t1, o)}`, pathLength: 100 });
      hilos.push({ j, el });
      cuerpo.append(el);
      if (i < n) {
        const q = (baja ? 7 : 9) + ((j * 53) % (baja ? 8 : 13));
        const e = Math.min(tramo * 0.3, 46);
        const fin = o + lado * q;
        caen.append(s('path', { class: 'lum-cae', d: `M${xy(t1, o)}C${xy(t1 + e * 0.55, o)} ${xy(t1 + e * 0.7, o + lado * q * 0.5)} ${xy(t1 + e, fin)}` }), s('circle', { class: 'lum-chispa', cx: baja ? medio + fin : t1 + e, cy: baja ? t1 + e : medio + fin, r: 0.9 }));
      }
      desde = null;
    }
    if (j % 9 === 0 || j < 3) {
      const corte = viven.findIndex((q) => j >= q);
      const t1 = corte < 0 ? largo : en(corte - 1) + tramo * 0.14;
      brillan.append(s('path', { class: 'lum-luz', pathLength: 100, style: `--d:${((t1 / largo) * 5 + 1.6).toFixed(1)}s;--i:${(j * 431) % 5200}`, d: `M${xy(0, o + 0.01)}L${xy(t1, o)}` }));
    }
  }
  svg.append(caen, cuerpo, brillan);
  const marco = h('div', { class: 'lum-emb' }, svg);
  caja.append(marco);

  const botones = P.map((x, i) => {
    // Una chapa de vidrio por paso, del tamaño de lo que pasa.
    const g = Math.max(34, viven[i] * sep + 22);
    const t = en(i);
    const gw = Math.max(g, 66);
    const [qx, qy, qw, qh] = baja ? [medio - gw / 2, t - 15, gw, 30] : [t - 26, medio - g / 2, 52, g];
    const rr = Math.min(qw / 2, qh / 2, 20);
    svg.append(s('g', {}, s('rect', { class: 'lum-g-cuerpo', x: qx, y: qy, width: qw, height: qh, rx: rr }), s('rect', { x: qx, y: qy, width: qw, height: qh, rx: rr, fill: `url(#${id}-v)` }), ...canto(qx, qy, qw, qh, rr)));
    const num = h('strong', {}, p.format(x.value));
    const nombre = h('span', {}, x.label);
    if (baja) {
      const ala = Math.max(64, (W - Math.max(grosor, 66)) / 2 - 8);
      marco.append(h('div', { class: 'lum-paso', style: `left:0;top:${t}px;transform:translateY(-50%)` }, num), h('div', { class: 'lum-paso', style: `right:0;top:${t}px;transform:translateY(-50%);width:${ala}px;text-align:right` }, nombre));
    } else {
      const ca = `transform:translateX(-50%);text-align:center;width:${tramo - 6}px`;
      marco.append(h('div', { class: 'lum-paso', style: `left:${t}px;top:0;${ca}` }, num), h('div', { class: 'lum-paso', style: `left:${t}px;top:${H - 40}px;${ca}` }, nombre));
    }
    const b = h('button', { type: 'button', class: 'lum-pct', style: baja ? `left:${medio}px;top:${t}px` : `left:${t}px;top:${medio}px`, 'aria-label': `${x.label}: ${p.format(x.value)}, ${n1(pct[i])}%` }, `${n1(pct[i])}%`);
    marco.append(b);
    return { b, y: baja ? t - 19 : medio - g / 2 - 4, x: baja ? medio : t };
  });
  const ch = cartel(marco);
  const apagar = (i: number) => {
    marco.classList.toggle('apaga', i >= 0);
    hilos.forEach(({ j, el }) => el.classList.toggle('fuera', i >= 0 && j >= viven[i]));
  };
  const chau = () => { apagar(-1); ch.ocultar(); };
  botones.forEach(({ b, x, y }, i) => {
    const ver = () => {
      apagar(i);
      const antes = i ? P[i - 1].value : 0;
      ch.ver('', [{ c: 'var(--chart-1)', n: antes ? 'Del paso anterior' : 'Punto de partida', v: antes ? `${n1((P[i].value / antes) * 100)}%` : '' }], x, y);
    };
    b.addEventListener('pointerenter', ver);
    b.addEventListener('focus', ver);
    b.addEventListener('click', ver);
    b.addEventListener('pointerleave', chau);
    b.addEventListener('blur', chau);
  });
}

// ---------- Abanico de filamentos: medidores y anillos ----------

function abanico(g: SVGElement, o: { cx: number; cy: number; r0: number; r1: number; desde: number; hasta: number; total: number; parte: number; c: string; w: number; demora?: number }) {
  const lleno = o.parte * o.total;
  const vuelta = o.hasta - o.desde >= 6.28;
  for (let i = 0; i < o.total; i++) {
    const a = o.desde + ((o.hasta - o.desde) * i) / (o.total - (vuelta ? 0 : 1));
    const cuanto = lim(lleno - i, 0, 1);
    const fin = cuanto > 0 && lleno - i <= 1;
    const linea = { x1: o.cx + o.r0 * Math.cos(a), y1: o.cy + o.r0 * Math.sin(a), x2: o.cx + o.r1 * Math.cos(a), y2: o.cy + o.r1 * Math.sin(a) };
    g.append(s('line', { class: 'lum-tic no', ...linea, 'stroke-width': o.w }));
    if (!cuanto) continue;
    const luz = lim((i / Math.max(1, lleno)) ** 1.6 * 62, 0, 62);
    const mezcla = esMarca(o.c) ? `var(--luz) ${fin ? 84 : Math.round(luz * 0.85)}%` : `#ffffff ${fin ? 46 : Math.round(luz * 0.4)}%`;
    g.append(s('line', { class: 'lum-tic', ...linea, 'stroke-width': fin ? o.w * 1.35 : o.w, opacity: fin && cuanto < 1 ? Math.max(0.45, cuanto) : 1, style: `--i:${(o.demora ?? 0) + i * 11};stroke:color-mix(in oklab, ${mezcla}, ${o.c})` }));
  }
}

export function medidor(caja: HTMLElement, p: { parte: number; c: string }) {
  const g = s('g');
  abanico(g, { cx: 64, cy: 66, r0: 38, r1: 55.5, desde: Math.PI, hasta: 2 * Math.PI, total: 41, parte: p.parte, c: p.c, w: 2.3 });
  caja.append(s('svg', { viewBox: '0 0 128 72', 'aria-hidden': 'true' },
    s('path', { class: 'lum-g-cuerpo', d: 'M3 66A61 61 0 0 1 125 66L95 66A31 31 0 0 0 33 66Z' }),
    s('path', { class: 'lum-g-borde', d: 'M2.5 66A61.5 61.5 0 0 1 125.5 66' }),
    s('path', { class: 'lum-g-filo', d: 'M5.6 46A61.5 61.5 0 0 1 48 6.7', opacity: 0.8 }),
    s('path', { class: 'lum-g-borde', d: 'M34.5 66A29.5 29.5 0 0 1 93.5 66', opacity: 0.7 }),
    g));
}

export interface DatosAnillos { items: { label: string; value: number; max: number; c: string }[]; centro: string; lado: number }

export function anillos(caja: HTMLElement, p: DatosAnillos) {
  const D = p.lado;
  const n = p.items.length;
  const m = D / 2;
  const paso = Math.min(15, (m - 44) / n);
  const total = p.items.reduce((a, x) => a + x.value, 0);
  const svg = s('svg', { viewBox: `0 0 ${D} ${D}`, role: 'img', 'aria-label': p.items.map((x) => `${x.label}: ${x.value.toLocaleString('es-AR')}`).join(', ') },
    s('circle', { class: 'lum-g-cuerpo', cx: m, cy: m, r: m - 1 }),
    s('circle', { class: 'lum-g-borde', cx: m, cy: m, r: m - 1 }),
    s('path', { class: 'lum-g-filo', d: `M${D * 0.035},${D * 0.36}A${m - 1},${m - 1} 0 0 1 ${D * 0.36},${D * 0.035}` }),
    s('path', { class: 'lum-g-filo', opacity: 0.45, d: `M${D * 0.965},${D * 0.64}A${m - 1},${m - 1} 0 0 1 ${D * 0.64},${D * 0.965}` }));
  const grupos = p.items.map((x, i) => {
    const g = s('g', { class: 'lum-grupo' });
    const r1 = m - 7 - i * paso;
    abanico(g, { cx: m, cy: m, r0: r1 - paso + 4, r1, desde: -Math.PI / 2, hasta: 1.5 * Math.PI, total: Math.max(36, Math.round(r1 * 0.82)), parte: lim(x.value / Math.max(1, x.max), 0, 1), c: x.c, w: 2.7, demora: i * 90 });
    svg.append(g);
    return g;
  });
  const r = m - 8 - n * paso;
  svg.append(s('circle', { class: 'lum-g-cuerpo', cx: m, cy: m, r }), s('circle', { class: 'lum-g-borde', cx: m, cy: m, r }));
  const num = h('strong');
  const nombre = h('span');
  caja.append(svg, h('div', { class: 'lum-centro' }, num, nombre));
  const ver = (i: number) => {
    num.textContent = (i < 0 ? total : p.items[i].value).toLocaleString('es-AR');
    num.style.fontSize = num.textContent.length > 6 ? '17px' : '';
    nombre.textContent = recorte(i < 0 ? p.centro : p.items[i].label, r * 1.7, "400 12px 'Inter Tight', Inter, sans-serif");
    grupos.forEach((g, k) => g.classList.toggle('off', i >= 0 && k !== i));
  };
  ver(-1);
  tocar(caja, (x, y) => { const i = Math.floor((m - 7 - Math.hypot(x - m, y - m)) / paso); return i >= 0 && i < n ? i : -1; }, n, ver, () => ver(-1));
}

// ---------- Mini gráfico de las tarjetas ----------

export function mini(caja: HTMLElement, p: { values: (number | null)[]; c: string; alto: number }) {
  const W = caja.clientWidth;
  const H = p.alto;
  const ok = p.values.filter(esNum);
  const id = nuevoId();
  const max = Math.max(...ok);
  const min = Math.min(0, ...ok);
  const pts = p.values.flatMap((v, i): Punto[] => (esNum(v) ? [[4 + (i * (W - 12)) / (p.values.length - 1), H - 1 - ((v - min) / (max - min || 1)) * (H - 9)]] : []));
  const k = curva(pts);
  const u = pts[pts.length - 1];
  const svg = s('svg', { height: H, viewBox: `0 0 ${W} ${H}`, style: `--c:${p.c}`, 'aria-hidden': 'true' }, s('defs', {}, grad(id, p.c, 4, H, [[0, luzDe(p.c), 0.95], [0.45, 'lum-s-c', 0.7], [1, 'lum-s-c', 0.06]])));
  for (let x = pts[0][0]; x <= u[0] + 0.1; x += 4.2) {
    const y = k.en(x);
    if (H - y > 1.5) svg.append(s('line', { class: 'lum-fil', style: `--i:${Math.round((x / W) * 400)}`, x1: x, x2: x + 0.01, y1: H, y2: y + 1, stroke: `url(#${id})` }));
  }
  svg.append(s('path', { class: 'lum-linea fina', d: k.d, pathLength: 1 }), s('g', { class: 'lum-puntas' }, s('circle', { class: 'lum-aro', cx: u[0], cy: u[1], r: 7 }), s('circle', { class: 'lum-brasa chica', cx: u[0], cy: u[1], r: 3.2 })));
  caja.append(svg);
}

// ---------- Cien puntos: cada uno es el 1% ----------

export function puntos(caja: HTMLElement, p: { pct: number; orden: number }) {
  const svg = s('svg', { viewBox: '0 0 119 29', 'aria-hidden': 'true' });
  for (let k = 0; k < 100; k++) {
    const cuanto = lim(p.pct - k, 0, 1);
    const fin = p.pct - k <= 1;
    const en = { cx: 2.5 + Math.floor(k / 5) * 6, cy: 26.5 - (k % 5) * 6 };
    if (cuanto < 1) svg.append(s('circle', { class: 'lum-pto', ...en, r: 1.55 }));
    if (cuanto > 0) svg.append(s('circle', { class: `lum-pto si${fin ? ' fin' : ''}`, style: `--i:${p.orden * 60 + k * 7}`, ...en, r: fin ? 2.5 : 2.05, opacity: cuanto < 1 ? Math.max(0.4, cuanto) : 1 }));
  }
  caja.append(svg);
}
