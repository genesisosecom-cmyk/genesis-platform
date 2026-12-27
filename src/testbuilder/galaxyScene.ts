// El dibujo de la galaxia del Test Builder, separado del componente para que se pueda probar y
// grabar fuera del navegador. Todo lo que se mueve vive acá: la entrada al abrir la página, el giro
// lento de los brazos, el titileo y los destellos, el núcleo que respira, el camino que avanza con
// un cometa, las ondas en el paso en curso, el anillo de la estrella elegida y la explosión verde
// cuando un paso queda listo. Con movimiento reducido se dibuja quieto, como antes.
import { seeded, type V3 } from '../brand/canvas';
import { PATH, type AgentId } from './agents';
import type { StepStatus } from './api';

export const TAU = Math.PI * 2;
const ARMS = 3;
export const ZMIN = 0.75, ZMAX = 5;
export const YAW = 0.3, PITCH = 0.62;
const INTRO_MS = 2400;
/** Giro de los brazos: una vuelta cada ~9 minutos, apenas se nota pero la galaxia está viva. */
const SPIN = 0.000012;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pad = (n: number) => String(n).padStart(2, '0');
const eOut = (x: number) => 1 - Math.pow(1 - x, 3);
const eBack = (x: number) => { const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const eInOut = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

export type Cam = { lx: number; lz: number; zoom: number };
export type CamState = { cur: Cam; to: Cam; vel: { x: number; z: number } };
export type Hit = { id: AgentId; x: number; y: number; r: number };
export type StarState = { status: StepStatus; waiting?: string };
export type SceneInput = {
  states: Partial<Record<AgentId, StarState>>;
  selected: AgentId | null;
  hover: AgentId | null;
  /** Píxeles de la derecha tapados por el chat flotante. */
  inset: number;
  /** Caja del encabezado en píxeles del lienzo (arriba, abajo y hasta dónde llega a lo ancho). */
  head: { top: number; bottom: number; right: number; railRight?: number; railBottom?: number };
  /** Movimiento reducido: se dibuja quieto. */
  still: boolean;
  /** Los agentes que están trabajando ahora mismo (el pedido corre aunque su chat no esté abierto). */
  working?: Partial<Record<AgentId, string>>;
};

/** Nombre corto de cada estrella en la galaxia. */
const SHORT: Partial<Record<AgentId, string>> = { buscador: 'Buscador', cotizacion: 'Cotización', creativos: 'Creativos · Fábrica' };

// Colores del brillo: hecho (verde), en curso (naranja) y por hacer (tenue).
const OR = ['rgba(255,226,190,1)', 'rgba(255,150,70,0.9)', 'rgba(240,100,31,0.25)'];
const GR = ['rgba(225,255,235,1)', 'rgba(127,220,170,0.85)', 'rgba(127,220,170,0.2)'];
const DIM = ['rgba(255,240,225,0.9)', 'rgba(255,190,140,0.5)', 'rgba(240,120,50,0.12)'];
/** Frenado: el paso espera algo (del alumno o de afuera). */
const AM = ['rgba(255,244,214,1)', 'rgba(255,210,122,0.85)', 'rgba(255,190,90,0.2)'];

/** En qué está cada paso, como en un stepper: hecho, en curso, frenado o por hacer. */
export type Fase = 'hecho' | 'curso' | 'frenado' | 'pendiente';
export function faseDe(status: StepStatus | undefined, esActual: boolean, trabajando: boolean): Fase {
  if (status === 'listo') return 'hecho';
  if (status === 'esperando' && !trabajando) return 'frenado';
  if (trabajando || status === 'trabajando' || esActual) return 'curso';
  return 'pendiente';
}

export const homeCam = (): Cam => ({ lx: 0, lz: 0, zoom: 1 });

/** Dónde vive cada agente: el camino da una vuelta alrededor del núcleo (Genesis AI). */
export function galaxyLayout() {
  const pos = new Map<AgentId, V3>();
  const N = PATH.length;
  PATH.forEach((a, i) => {
    const r = 0.42 + (i / (N - 1)) * 0.78;
    const ang = -1.25 + i * 0.47;
    pos.set(a.id, { x: Math.sin(ang) * r, y: 0, z: -Math.cos(ang) * r });
  });
  pos.set('genesis', { x: 0, y: 0, z: 0 });
  return pos;
}

type Dust = V3 & { c: number; s: number; ph: number; flare: boolean };

function galaxyDust() {
  const rnd = seeded('genesis-test-builder');
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const out: Dust[] = [];
  for (let i = 0; i < 3400; i++) {
    const arm = i % ARMS, r = 0.12 + Math.pow(rnd(), 0.75) * 1.25;
    const a = (arm / ARMS) * TAU + r * 2.6 + gauss() * (0.4 / (r + 0.4));
    out.push({ x: Math.sin(a) * r, y: gauss() * 0.04, z: -Math.cos(a) * r, c: r, s: 0.6 + rnd() * 1.3, ph: rnd() * TAU, flare: i % 90 === 7 });
  }
  return out;
}

type Pt = { x: number; y: number };
type Burst = { id: AgentId; t0: number; kind: 'done' | 'sel' };
type Shoot = { x: number; y: number; dx: number; dy: number; v: number; t0: number; life: number; len: number };

/** Largo acumulado de una línea quebrada, para moverse por ella a velocidad pareja. */
function arc(pts: Pt[]) {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return acc;
}
function along(pts: Pt[], acc: number[], d: number): Pt {
  if (d <= 0) return pts[0];
  const L = acc[acc.length - 1];
  if (d >= L) return pts[pts.length - 1];
  let i = 1;
  while (acc[i] < d) i++;
  const f = (d - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
  return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f };
}
/** Traza la línea entre los índices a y b, cortada en el índice fraccionario `lim`. */
function trace(ctx: CanvasRenderingContext2D, pts: (Pt | null)[], a: number, b: number, lim: number) {
  ctx.beginPath();
  let started = false;
  for (let i = a; i <= b && i <= Math.ceil(lim); i++) {
    const p = pts[i];
    if (!p) { started = false; continue; }
    let x = p.x, y = p.y;
    if (i > lim && i > a && pts[i - 1]) {
      const f = lim - (i - 1);
      x = pts[i - 1]!.x + (p.x - pts[i - 1]!.x) * f;
      y = pts[i - 1]!.y + (p.y - pts[i - 1]!.y) * f;
    }
    if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
  }
  ctx.stroke();
}

type Caja = { x0: number; x1: number; y0: number; y1: number };
const pisa = (a: Caja, b: Caja) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

export function createGalaxyScene() {
  const pos = galaxyLayout();
  const dust = galaxyDust();
  // Caja que ocupa el camino en pantalla (sin zoom ni cámara), para acomodarlo en el lugar libre.
  const ext = { xmin: Infinity, xmax: -Infinity, zmin: Infinity, zmax: -Infinity };
  for (const a of PATH) {
    const p = pos.get(a.id)!;
    const x1 = p.x * Math.cos(YAW) + p.z * Math.sin(YAW), z1 = -p.x * Math.sin(YAW) + p.z * Math.cos(YAW);
    ext.xmin = Math.min(ext.xmin, x1); ext.xmax = Math.max(ext.xmax, x1);
    ext.zmin = Math.min(ext.zmin, z1); ext.zmax = Math.max(ext.zmax, z1);
  }
  const rnd = seeded('estrella-fugaz');
  const anim = new Map<AgentId, { g: number; sel: number }>();
  const prev = new Map<AgentId, StepStatus>();
  let prevSel: AgentId | null = null;
  let primed = false;
  let t0 = -1, last = -1, insCur = NaN, nextShoot = 0;
  let layout: { b: number; cx: number; cy: number } | null = null;
  let shoot: Shoot | null = null;
  const bursts: Burst[] = [];
  // Dónde va el nombre de cada estrella respecto de su lugar de siempre (arriba): lo decide acomodarNombres.
  const lugares = new Map<AgentId, { x: number; y: number; tx: number; ty: number; cual: number; listo: boolean }>();
  for (const a of PATH) lugares.set(a.id, { x: 0, y: 0, tx: 0, ty: 0, cual: 0, listo: false });

  /** Elige para cada nombre el lugar donde menos pisa a los otros nombres y a las otras estrellas. */
  function acomodarNombres(Q: Pt[], anchos: number[], lift: number, w: number) {
    const puestas: Caja[] = [];
    PATH.forEach((a, i) => {
      const q = Q[i], tw = anchos[i], l = lugares.get(a.id)!;
      const lado = tw / 2 + 18;
      const opciones = [
        { x: 0, y: 0 }, { x: 0, y: lift + 34 }, { x: lado, y: lift + 4 }, { x: -lado, y: lift + 4 },
        { x: 0, y: -24 }, { x: 0, y: lift + 58 }, { x: lado * 0.7, y: -6 }, { x: -lado * 0.7, y: -6 }, { x: lado * 0.7, y: lift + 32 }, { x: -lado * 0.7, y: lift + 32 },
      ];
      let mejor = Infinity;
      let elegida: Caja | null = null;
      opciones.forEach((o, n) => {
        const x = q.x + o.x, y = q.y - lift + o.y;
        const c = { x0: x - tw / 2 - 3, x1: x + tw / 2 + 3, y0: y - 18, y1: y + 10 };
        let costo = n * 6 - (l.cual === n ? 30 : 0);
        for (const p of puestas) costo += pisa(c, p) * 4;
        Q.forEach((s, j) => { if (j !== i) costo += pisa(c, { x0: s.x - 7, x1: s.x + 7, y0: s.y - 7, y1: s.y + 7 }) * 1.5; });
        costo += (Math.max(0, 4 - c.x0) + Math.max(0, c.x1 - w + 4)) * 20;
        if (costo < mejor) { mejor = costo; elegida = c; l.tx = o.x; l.ty = o.y; l.cual = n; }
      });
      if (elegida) puestas.push(elegida);
    });
  }

  function paint(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, cam: CamState, input: SceneInput) {
    const { still } = input;
    if (t0 < 0) { t0 = t; nextShoot = t + 4500; }
    const dt = last < 0 ? 16.7 : clamp(t - last, 0, 64);
    last = t;
    const intro = still ? 1 : clamp((t - t0) / INTRO_MS, 0, 1);
    const life = t - t0;
    const ease = (r: number) => (still ? 1 : 1 - Math.pow(r, dt / 16.7));

    // Cámara: se acerca de a poco a donde tiene que ir; después de soltar un arrastre sigue un poco (inercia).
    const v = cam.vel;
    if (!still && Math.abs(v.x) + Math.abs(v.z) > 0) {
      cam.to.lx = clamp(cam.to.lx + v.x * dt, -1.6, 1.6);
      cam.to.lz = clamp(cam.to.lz + v.z * dt, -1.6, 1.6);
      cam.cur.lx = cam.to.lx;
      cam.cur.lz = cam.to.lz;
      const f = Math.pow(0.9, dt / 16.7);
      v.x *= f; v.z *= f;
      if (Math.abs(v.x) + Math.abs(v.z) < 1e-6) v.x = v.z = 0;
    }
    const k = ease(0.88);
    const c = cam;
    c.cur = { lx: c.cur.lx + (c.to.lx - c.cur.lx) * k, lz: c.cur.lz + (c.to.lz - c.cur.lz) * k, zoom: c.cur.zoom * Math.pow(c.to.zoom / c.cur.zoom, k) };
    const { lx, lz, zoom } = c.cur;

    ctx.clearRect(0, 0, w, h);
    if (Number.isNaN(insCur)) insCur = input.inset;
    insCur += (input.inset - insCur) * k;
    if (Math.abs(input.inset - insCur) < 0.5) insCur = input.inset;
    const free = Math.max(w * 0.4, w - insCur);
    // Vista inclinada (sin perspectiva), como en el diseño.
    const cyw = Math.cos(YAW), syw = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    // Las 13 estrellas con sus nombres entran enteras en el lugar libre: debajo del encabezado
    // (título, avance y selector de test) o a su derecha, lo que deje la galaxia más grande, sin
    // pisar los controles de abajo ni el chat.
    const kz = sp * 1.05;
    const boxH = (ext.zmax - ext.zmin) * kz, boxW = ext.xmax - ext.xmin;
    const padTop = 48, padBot = 70;
    const fit = (x0: number, x1: number, y0: number) => {
      const padX = Math.min(84, (x1 - x0) * 0.12);
      const aw = Math.max(60, x1 - x0 - 2 * padX), ah = Math.max(60, h - y0 - padTop - padBot);
      const b = Math.max(40, Math.min(w * 0.42, h * 0.66, free * 0.42, ah / boxH, aw / boxW));
      return { b, cx: x0 + padX - ext.xmin * b + (aw - boxW * b) / 2, cy: y0 + padTop - ext.zmin * kz * b + (ah - boxH * b) / 2 };
    };
    const hd = input.head;
    const railR = hd.railRight ?? 0, railB = hd.railBottom ?? 0;
    // Tres lugares posibles: debajo del encabezado y a la derecha de la tarjeta de Configuración,
    // debajo de la tarjeta a todo lo ancho, o a la derecha del encabezado. Gana el más grande.
    let lay = fit(railR ? railR + 12 : 0, free, Math.min(hd.bottom, h * 0.66));
    if (railR) {
      const below = fit(w < 700 ? 0 : Math.min(railR, 96), free, Math.min(Math.max(hd.bottom, railB), h * 0.6));
      if (below.b > lay.b * 1.08) lay = below;
    }
    if (hd.bottom > 0 && Math.max(hd.right, railR) < free * 0.75) {
      const side = fit(Math.max(hd.right, railR) + 16, free, Math.min(hd.top, h * 0.3));
      if (side.b > lay.b * 1.08) lay = side;
    }
    // La caja cambia de golpe al abrir el chat o achicar la ventana: la galaxia se acomoda suave.
    if (!layout || still) layout = { ...lay };
    else {
      layout.b += (lay.b - layout.b) * k;
      layout.cx += (lay.cx - layout.cx) * k;
      layout.cy += (lay.cy - layout.cy) * k;
    }
    const base = layout.b, cx = layout.cx, cy = layout.cy;
    const P = (p: V3) => {
      const x = (p.x - lx) * zoom, y = p.y * zoom, z = (p.z - lz) * zoom;
      const x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw;
      const y2 = y * cp - z1 * sp;
      return { x: cx + x1 * base, y: cy - y2 * base * 1.05 };
    };
    const glow = (x: number, y: number, R: number, a: number, col: string[]) => {
      if (R <= 0.5 || a <= 0) return;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, col[0]); g.addColorStop(0.22, col[1]); g.addColorStop(0.55, col[2]); g.addColorStop(1, 'rgba(240,100,31,0)');
      ctx.globalAlpha = a;
      ctx.fillStyle = g;
      ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
    };

    // Estados: un paso que pasa a listo explota en verde; elegir una estrella deja una onda.
    const status = (id: AgentId) => input.states[id]?.status ?? 'sin_empezar';
    if (!still && primed) {
      for (const a of PATH) {
        const s = status(a.id);
        if (s === 'listo' && prev.get(a.id) && prev.get(a.id) !== 'listo') bursts.push({ id: a.id, t0: t, kind: 'done' });
      }
      if (input.selected !== prevSel && input.selected && pos.has(input.selected)) bursts.push({ id: input.selected, t0: t, kind: 'sel' });
    }
    for (const a of PATH) prev.set(a.id, status(a.id));
    prevSel = input.selected;
    primed = true;

    // Núcleo que respira y brazos que giran despacio
    ctx.globalCompositeOperation = 'lighter';
    const core = P({ x: 0, y: 0, z: 0 });
    const coreE = still ? 1 : eBack(clamp(intro / 0.45, 0, 1));
    const breath = still ? 1 : 1 + 0.05 * Math.sin(t * 0.0011);
    glow(core.x, core.y, base * 0.9 * zoom * Math.max(0, coreE) * breath, 0.45 * clamp(coreE, 0, 1), OR);
    const rot = still ? 0 : -life * SPIN;
    const cR = Math.cos(rot), sR = Math.sin(rot);
    const sz = Math.min(2.2, Math.sqrt(zoom));
    const flares: { x: number; y: number; f: number }[] = [];
    for (const st of dust) {
      let e = 1, ca = cR, sa = sR;
      if (intro < 1) {
        // Entrada: el polvo aparece de adentro hacia afuera, girando hacia su lugar.
        e = eOut(clamp((intro - (st.c / 1.4) * 0.45) / 0.5, 0, 1));
        if (e <= 0) continue;
        const sw = rot + (1 - e) * 1.1;
        ca = Math.cos(sw); sa = Math.sin(sw);
      }
      const sc = 0.6 + 0.4 * e;
      const q = P({ x: (st.x * ca - st.z * sa) * sc, y: st.y, z: (st.x * sa + st.z * ca) * sc });
      if (q.x < -10 || q.x > w + 10 || q.y < -10 || q.y > h + 10) continue;
      const tw = still ? 0.85 : 0.7 + 0.3 * Math.sin(t * 0.0015 + st.ph);
      ctx.globalAlpha = (0.2 + 0.7 * Math.max(0, 1 - st.c / 1.4)) * tw * e;
      ctx.fillStyle = st.c < 0.3 ? '#fff1de' : st.c < 0.8 ? '#ffb27a' : '#ff7a2e';
      const s = st.s * sz;
      ctx.fillRect(q.x, q.y, s, s);
      if (st.flare && !still) {
        const f = Math.pow(Math.max(0, Math.sin(t * 0.0005 + st.ph * 3)), 40) * e;
        if (f > 0.03) flares.push({ x: q.x + s / 2, y: q.y + s / 2, f });
      }
    }
    // Destellos: algunas estrellas brillan un instante con una cruz de luz.
    for (const fl of flares) {
      glow(fl.x, fl.y, 10 * fl.f + 3, fl.f * 0.9, DIM);
      const L = 9 * fl.f;
      ctx.globalAlpha = fl.f * 0.8;
      ctx.fillStyle = '#fff1de';
      ctx.fillRect(fl.x - L, fl.y - 0.5, 2 * L, 1);
      ctx.fillRect(fl.x - 0.5, fl.y - L, 1, 2 * L);
    }

    // Estrella fugaz de vez en cuando
    if (!still && intro >= 1) {
      if (!shoot && t > nextShoot) {
        const ang = Math.PI * (0.64 + 0.14 * rnd());
        shoot = { x: w * (0.2 + 0.7 * rnd()), y: h * (0.06 + 0.3 * rnd()), dx: Math.cos(ang), dy: Math.sin(ang), v: 0.5 + 0.3 * rnd(), t0: t, life: 950, len: 90 + 50 * rnd() };
      }
      if (shoot) {
        const p = (t - shoot.t0) / shoot.life;
        if (p >= 1) { shoot = null; nextShoot = t + 7000 + rnd() * 8000; }
        else {
          const d = shoot.v * (t - shoot.t0);
          const hx = shoot.x + shoot.dx * d, hy = shoot.y + shoot.dy * d;
          const tx = hx - shoot.dx * shoot.len, ty = hy - shoot.dy * shoot.len;
          const g = ctx.createLinearGradient(hx, hy, tx, ty);
          g.addColorStop(0, 'rgba(255,236,215,0.9)');
          g.addColorStop(1, 'rgba(255,150,70,0)');
          ctx.globalAlpha = Math.sin(p * Math.PI);
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          glow(hx, hy, 6, Math.sin(p * Math.PI) * 0.8, DIM);
        }
      }
    }

    // El camino: lo recorrido queda firme y con brillo, lo que falta corre punteado hacia adelante.
    const N = PATH.length;
    const Q = PATH.map((a) => P(pos.get(a.id)!));
    let cur = PATH.findIndex((a) => status(a.id) !== 'listo');
    if (cur < 0) cur = N;
    const reveal = still ? N - 1 : clamp((intro - 0.25) / 0.55, 0, 1) * (N - 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    if (reveal > 0) {
      const doneTo = Math.min(cur, N - 1);
      if (doneTo > 0) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(127,220,170,0.12)';
        ctx.lineWidth = 6;
        ctx.globalAlpha = 1;
        trace(ctx, Q, 0, doneTo, reveal);
        ctx.strokeStyle = 'rgba(160,235,195,0.6)';
        ctx.lineWidth = 1.4;
        trace(ctx, Q, 0, doneTo, reveal);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 6]);
      ctx.lineDashOffset = still ? 0 : -life * 0.012;
      ctx.strokeStyle = 'rgba(255,170,110,0.4)';
      trace(ctx, Q, doneTo, N - 1, reveal);
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }

    // Cometa: recorre el camino hecho hasta el paso en curso (o sale del núcleo si recién empezás).
    if (!still && intro >= 1 && cur < N) {
      const pts: Pt[] = cur === 0 ? [core, Q[0]] : Q.slice(0, cur + 1);
      const acc = arc(pts);
      const L = acc[acc.length - 1];
      const travel = 1500 + 170 * (pts.length - 1), rest = 1700;
      const ph = (life - INTRO_MS) % (travel + rest);
      if (L > 4 && ph < travel) {
        const u = eInOut(ph / travel);
        const head = u * L;
        ctx.globalCompositeOperation = 'lighter';
        for (let j = 14; j >= 1; j--) {
          const p = along(pts, acc, head - j * 5);
          const a = (1 - j / 15) * 0.55 * Math.min(1, head / 30);
          ctx.globalAlpha = a;
          ctx.fillStyle = '#ffc89a';
          const r = 2.2 * (1 - j / 16);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.fill();
        }
        const hp = along(pts, acc, head);
        glow(hp.x, hp.y, 11, 0.9 * Math.sin(Math.min(1, ph / travel) * Math.PI) + 0.1, OR);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // Las estrellas de los agentes, con su nombre arriba
    const H: Hit[] = [];
    const fs = w < 520 ? 11 : 12;
    const kk = ease(0.8);
    const nombre = (a: (typeof PATH)[number], i: number, puntos: string) => {
      const live = Boolean(input.working?.[a.id]);
      return `${pad(i + 1)}  ${SHORT[a.id] ?? a.name}${live ? `  · trabajando${puntos}` : faseDe(status(a.id), i === cur, live) === 'frenado' ? '  · frenado' : ''}`;
    };
    ctx.font = `500 ${fs}px Geist, "DM Sans", system-ui, sans-serif`;
    acomodarNombres(Q, PATH.map((a, i) => ctx.measureText(nombre(a, i, '...')).width + 32), 20 * clamp(Math.sqrt(zoom), 1, 1.6), w);
    PATH.forEach((a, i) => {
      const appear = still ? 1 : clamp((intro - (0.32 + i * 0.035)) / 0.2, 0, 1);
      if (appear <= 0) return;
      const q = Q[i];
      if (q.x < -60 || q.x > w + 60 || q.y < -60 || q.y > h + 60) return;
      const st = status(a.id);
      const sel = input.selected === a.id, hov = input.hover === a.id;
      const fase = faseDe(st, i === cur, Boolean(input.working?.[a.id]));
      const done = fase === 'hecho', busy = fase === 'curso' || fase === 'frenado';
      const target = sel ? 38 : done ? 18 : busy ? 22 : hov ? 19 : 15;
      let an = anim.get(a.id);
      if (!an) { an = { g: target, sel: sel ? 1 : 0 }; anim.set(a.id, an); }
      an.g += (target - an.g) * kk;
      an.sel += ((sel ? 1 : 0) - an.sel) * kk;
      const pop = eBack(appear);
      const live = Boolean(input.working?.[a.id]);
      const pulse = (live || st === 'trabajando') && !still ? 0.5 + 0.5 * Math.sin(t * (live ? 0.009 : 0.006)) : 0;
      const z = clamp(Math.sqrt(zoom), 1, 1.6);
      ctx.globalCompositeOperation = 'lighter';
      glow(q.x, q.y, an.g * z * pop * (1 + pulse * 0.12), busy ? 0.8 + pulse * 0.2 : 1, done ? GR : fase === 'frenado' ? AM : sel || busy ? OR : DIM);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = appear;
      // Paso en curso: ondas que salen de la estrella, como un radar.
      if (i === cur && !still && intro >= 1) {
        for (let r = 0; r < 2; r++) {
          const p = (life * 0.00045 + r * 0.5) % 1;
          ctx.globalAlpha = (1 - p) * 0.45;
          ctx.strokeStyle = 'rgba(255,150,70,1)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(q.x, q.y, (12 + 34 * eOut(p)) * z, 0, TAU);
          ctx.stroke();
        }
        ctx.globalAlpha = appear;
      }
      // Trabajando ahora: un halo que late y tres chispas que giran alrededor de la estrella.
      if (live) {
        const zz = z * pop;
        ctx.globalCompositeOperation = 'lighter';
        glow(q.x, q.y, 30 * zz * (1 + pulse * 0.35), 0.35 + pulse * 0.25, OR);
        ctx.globalCompositeOperation = 'source-over';
        const base = still ? 0 : t * 0.0042;
        for (let k = 0; k < 3; k++) {
          for (let tr = 0; tr < 6; tr++) {
            const ang = base + (k * TAU) / 3 - tr * 0.09;
            ctx.globalAlpha = appear * (1 - tr / 6) * 0.9;
            ctx.fillStyle = tr === 0 ? '#fff1de' : 'rgba(255,150,70,1)';
            ctx.beginPath();
            ctx.arc(q.x + Math.cos(ang) * 19 * zz, q.y + Math.sin(ang) * 19 * zz * 0.62, (tr === 0 ? 2.2 : 1.6 - tr * 0.2) * zz, 0, TAU);
            ctx.fill();
          }
        }
        ctx.globalAlpha = appear;
      }
      if (an.sel > 0.01) {
        ctx.globalAlpha = an.sel;
        ctx.strokeStyle = 'rgba(255,106,26,0.9)';
        ctx.lineWidth = 2;
        ctx.shadowColor = 'rgba(255,106,26,0.9)';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 20 * z * (0.55 + 0.45 * eBack(clamp(an.sel, 0, 1))), 0, TAU);
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = appear;
      }
      if (done) {
        ctx.strokeStyle = 'rgba(127,220,170,0.8)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 11 * z * pop, 0, TAU);
        ctx.stroke();
      }
      if (fase === 'frenado') {
        const sp0 = still ? 0 : t * 0.001;
        ctx.strokeStyle = 'rgba(255,210,122,0.8)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(q.x, q.y, 14 * z, sp0, sp0 + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Nombre en una pastilla, que entra subiendo un poco
      const dots = live && !still ? '.'.repeat(1 + (Math.floor(t / 450) % 3)).padEnd(3, ' ') : '';
      const label = nombre(a, i, still ? '…' : dots);
      ctx.font = `500 ${fs}px Geist, "DM Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const lift = 20 + 10 * an.sel;
      // La pastilla lleva adelante la marca del estado (tilde, punto, pausa o círculo), como un stepper.
      const ico = 14;
      const tw = ctx.measureText(label).width + 18 + ico;
      // El lugar de siempre es arriba de la estrella. Si ahí pisa a otra pastilla, prueba abajo y a los costados.
      const lugar = lugares.get(a.id)!;
      const paso = still || !lugar.listo ? 1 : kk;
      lugar.x += (lugar.tx - lugar.x) * paso;
      lugar.y += (lugar.ty - lugar.y) * paso;
      lugar.listo = true;
      const tx = q.x + lugar.x;
      const ty = q.y - lift * z + lugar.y + (1 - appear) * 8;
      ctx.globalAlpha = appear;
      ctx.fillStyle = 'rgba(14,10,8,0.72)';
      ctx.strokeStyle = sel || live ? 'rgba(255,106,26,0.8)' : fase === 'frenado' ? 'rgba(255,210,122,0.55)' : hov ? 'rgba(255,170,110,0.45)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(tx - tw / 2, ty - 15, tw, 22, 11);
      ctx.fill();
      ctx.stroke();
      const ix = tx - tw / 2 + 13, iy = ty - 4;
      if (fase === 'hecho') {
        ctx.strokeStyle = '#7fdcaa';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ix - 3.5, iy);
        ctx.lineTo(ix - 1, iy + 2.6);
        ctx.lineTo(ix + 4, iy - 2.8);
        ctx.stroke();
      } else if (fase === 'frenado') {
        ctx.fillStyle = '#ffd27a';
        ctx.fillRect(ix - 3, iy - 3.5, 2, 7);
        ctx.fillRect(ix + 1, iy - 3.5, 2, 7);
      } else if (fase === 'curso') {
        ctx.fillStyle = '#ff8a45';
        ctx.beginPath();
        ctx.arc(ix, iy, 3 + (still ? 0 : 0.8 * (0.5 + 0.5 * Math.sin(t * 0.006))), 0, TAU);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ix, iy, 3, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = sel || live ? '#ff8a45' : done ? '#7fdcaa' : fase === 'frenado' ? '#ffd27a' : '#f3ece6';
      ctx.fillText(label, tx + ico / 2, ty);
      if (appear > 0.6) {
        H.push({ id: a.id, x: q.x, y: q.y, r: 22 * z });
        H.push({ id: a.id, x: tx, y: ty - 4, r: Math.max(14, tw / 2) });
      }
    });

    // Ondas de elegir y explosiones de paso listo
    for (let b = bursts.length - 1; b >= 0; b--) {
      const br = bursts[b];
      const p = (t - br.t0) / (br.kind === 'done' ? 1200 : 700);
      if (p >= 1) { bursts.splice(b, 1); continue; }
      const q = br.id === 'genesis' ? core : P(pos.get(br.id)!);
      const z = clamp(Math.sqrt(zoom), 1, 1.6);
      const e = eOut(p);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - p) * (br.kind === 'done' ? 0.7 : 0.55);
      ctx.strokeStyle = br.kind === 'done' ? 'rgba(127,220,170,1)' : 'rgba(255,130,60,1)';
      ctx.lineWidth = br.kind === 'done' ? 2 : 1.5;
      ctx.beginPath();
      ctx.arc(q.x, q.y, (br.kind === 'done' ? 14 + 52 * e : 20 + 36 * e) * z, 0, TAU);
      ctx.stroke();
      if (br.kind === 'done') {
        glow(q.x, q.y, 40 * z * (1 - p * 0.5), (1 - p) * 0.9, GR);
        ctx.fillStyle = '#c8f5dc';
        for (let j = 0; j < 20; j++) {
          const ang = (j / 20) * TAU + (j % 3) * 0.13;
          const d = (8 + (40 + (j % 4) * 8) * e) * z;
          ctx.globalAlpha = 1 - p;
          ctx.beginPath();
          ctx.arc(q.x + Math.cos(ang) * d, q.y + Math.sin(ang) * d * 0.8, 1.8 * (1 - p) + 0.3, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // Genesis AI en el núcleo
    ctx.globalAlpha = clamp(coreE, 0, 1);
    ctx.font = `500 11px Geist, "DM Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = input.selected === 'genesis' || input.hover === 'genesis' ? '#fff1de' : 'rgba(255,226,190,0.85)';
    ctx.fillText('Genesis AI', core.x, core.y + 4);
    ctx.globalAlpha = 1;
    if (intro > 0.3) H.push({ id: 'genesis', x: core.x, y: core.y, r: 34 });

    return { hits: H, scale: base * zoom, settled: intro >= 1 };
  }

  return { pos, paint };
}
