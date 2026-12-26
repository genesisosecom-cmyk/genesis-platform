// Las escenas de las portadas de módulo. Cada módulo usa una distinta (por su número),
// así dos módulos seguidos nunca se parecen. Todas en la paleta naranja de Genesis.
import { glowSprite, proj, rot, seeded, type V3 } from './canvas';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void;
type Scene = (rnd: () => number) => Draw;

const TAU = Math.PI * 2;
const glow = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, a = 1) => {
  ctx.globalAlpha = a;
  ctx.drawImage(glowSprite(), x - s, y - s, s * 2, s * 2);
};
const backdrop = (ctx: CanvasRenderingContext2D, w: number, h: number, fx: number, fy: number, hue: number, k = 0.34) => {
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0a0705';
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(fx * w, fy * h, 0, fx * w, fy * h, w * 0.62);
  g.addColorStop(0, `hsla(${hue},95%,48%,${k})`);
  g.addColorStop(0.5, `hsla(${hue - 4},90%,28%,${k * 0.35})`);
  g.addColorStop(1, 'rgba(10,7,5,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
};
const dust = (rnd: () => number, n = 50) => Array.from({ length: n }, () => ({ x: rnd(), y: rnd(), r: rnd() * 0.9 + 0.2, ph: rnd() * TAU }));
const drawDust = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, d: ReturnType<typeof dust>) => {
  for (const s of d) {
    ctx.globalAlpha = 0.12 + 0.3 * (0.5 + 0.5 * Math.sin(t * 0.0012 + s.ph));
    ctx.fillStyle = '#ffd6b4';
    ctx.fillRect(s.x * w, s.y * h, s.r, s.r);
  }
};

/** 0 · La semilla: una esfera de partículas que gira. */
const sphere: Scene = (rnd) => {
  const pts: V3[] = [];
  const N = 520;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    pts.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r });
  }
  const d = dust(rnd);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.68, 0.5, 22);
    drawDust(ctx, w, h, t, d);
    ctx.globalCompositeOperation = 'lighter';
    const R = h * 0.36, cx = w * 0.68, cy = h * 0.5;
    for (const p of pts) {
      const q = proj(rot(p, t * 0.00025, 0.35), cx, cy, R);
      const front = (1 - q.z) / 2;
      ctx.globalAlpha = 0.15 + front * 0.75;
      ctx.fillStyle = front > 0.6 ? '#ffd2a8' : '#ff7a2e';
      ctx.fillRect(q.x, q.y, 1.4 * q.s, 1.4 * q.s);
    }
    glow(ctx, cx, cy, R * 0.9, 0.55 + 0.1 * Math.sin(t * 0.002));
  };
};

/** 1 · La hélice: dos hebras con peldaños, en diagonal. */
const helix: Scene = (rnd) => {
  const d = dust(rnd);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.62, 0.5, 18);
    drawDust(ctx, w, h, t, d);
    const cx = w * 0.64, cy = h * 0.5, R = h * 0.42;
    const tilt = -0.55, c = Math.cos(tilt), s = Math.sin(tilt);
    const N = 46;
    const P = (i: number, off: number) => {
      const a = i * 0.34 + t * 0.0007 + off, y = (i / (N - 1) - 0.5) * 3;
      const p = rot({ x: Math.cos(a) * 0.38, y, z: Math.sin(a) * 0.38 }, 0, 0);
      const x2 = p.x * c - p.y * s, y2 = p.x * s + p.y * c;
      return proj({ x: x2, y: y2, z: p.z }, cx, cy, R);
    };
    ctx.lineWidth = 0.8;
    for (let i = 0; i < N; i += 2) {
      const a = P(i, 0), b = P(i, Math.PI);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#ff8a45';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < N; i++) for (const off of [0, Math.PI]) {
      const q = P(i, off);
      glow(ctx, q.x, q.y, 6 * q.s, 0.35 + (1 - q.z) * 0.35);
    }
  };
};

/** 2 · El terreno: una malla que ondula hacia el horizonte, con un sol. */
const terrain: Scene = (rnd) => {
  const ph = rnd() * TAU;
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 0.38, 24, 0.4);
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, w * 0.66, h * 0.4, h * 0.34, 0.8);
    const rows = 22, cols = 48;
    for (let r = 0; r < rows; r++) {
      const z = r / rows; // 0 cerca, 1 lejos
      const persp = 1 / (0.35 + z * 2.2);
      ctx.beginPath();
      for (let c2 = 0; c2 <= cols; c2++) {
        const u = c2 / cols - 0.5;
        const hgt = Math.sin(u * 7 + ph + t * 0.0006) * Math.cos(z * 9 - t * 0.0009) * 0.5 + Math.sin(u * 15 + z * 4) * 0.12;
        const x = w * 0.5 + u * w * 1.6 * persp;
        const y = h * 0.46 + (0.55 - hgt * 0.25) * h * persp * 0.9;
        c2 ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.globalAlpha = 0.08 + (1 - z) * 0.4;
      ctx.strokeStyle = '#ff8a45';
      ctx.lineWidth = 0.6 + (1 - z) * 0.6;
      ctx.stroke();
    }
  };
};

/** 3 · Anillos: un planeta de luz con anillos de partículas. */
const rings: Scene = (rnd) => {
  const parts = Array.from({ length: 420 }, (_, i) => ({ ring: i % 3, a: rnd() * TAU, r: [1.25, 1.55, 1.85][i % 3] + (rnd() - 0.5) * 0.12 }));
  const d = dust(rnd, 70);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 0.5, 20);
    drawDust(ctx, w, h, t, d);
    ctx.globalCompositeOperation = 'lighter';
    const cx = w * 0.66, cy = h * 0.5, R = h * 0.26;
    const planet = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, 0, cx, cy, R);
    planet.addColorStop(0, 'rgba(255,214,170,0.95)');
    planet.addColorStop(0.5, 'rgba(255,106,26,0.75)');
    planet.addColorStop(1, 'rgba(120,30,5,0.1)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = planet;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    glow(ctx, cx, cy, R * 2.2, 0.35);
    for (const p of parts) {
      const a = p.a + t * 0.0002 * (3 - p.ring);
      const q = proj(rot({ x: Math.cos(a) * p.r, y: 0, z: Math.sin(a) * p.r }, 0, 1.2), cx, cy, R, 6);
      const behind = q.z > 0 && Math.hypot(q.x - cx, q.y - cy) < R;
      if (behind) continue;
      ctx.globalAlpha = 0.25 + (1 - q.z / 2) * 0.3;
      ctx.fillStyle = '#ffc699';
      ctx.fillRect(q.x, q.y, 1.3, 1.3);
    }
  };
};

/** 4 · La red neuronal. */
const network: Scene = (rnd) => {
  const fx = 0.66, fy = 0.5;
  const nodes = Array.from({ length: 64 }, () => {
    const a = rnd() * TAU, dd = Math.pow(rnd(), 0.7) * 0.4;
    return { x: fx + Math.cos(a) * dd * 0.85, y: fy + Math.sin(a) * dd * 1.15, r: 0.6 + rnd() * 1.4, ph: rnd() * TAU, hub: rnd() < 0.1 };
  });
  const edges: [number, number][] = [];
  nodes.forEach((a, i) => {
    nodes.map((b, j) => ({ j, d: (a.x - b.x) ** 2 + ((a.y - b.y) * 0.56) ** 2 })).filter((o) => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 2).forEach(({ j }) => edges.push([i, j]));
  });
  const pulses = Array.from({ length: 10 }, () => ({ e: Math.floor(rnd() * edges.length), off: rnd(), sp: 0.00015 + rnd() * 0.0002 }));
  const d = dust(rnd);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, fx, fy, 16);
    drawDust(ctx, w, h, t, d);
    const P = nodes.map((n) => ({ x: n.x * w + Math.sin(t * 0.0004 + n.ph) * 3, y: n.y * h + Math.cos(t * 0.00035 + n.ph) * 3 }));
    ctx.globalAlpha = 1;
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = 'rgba(255,140,70,0.2)';
    for (const [i, j] of edges) { ctx.beginPath(); ctx.moveTo(P[i].x, P[i].y); ctx.lineTo(P[j].x, P[j].y); ctx.stroke(); }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of pulses) {
      const [i, j] = edges[p.e], k = (p.off + t * p.sp) % 1;
      glow(ctx, P[i].x + (P[j].x - P[i].x) * k, P[i].y + (P[j].y - P[i].y) * k, 7, Math.sin(k * Math.PI));
    }
    nodes.forEach((n, i) => glow(ctx, P[i].x, P[i].y, (n.hub ? 11 : 4) * n.r, n.hub ? 0.85 : 0.5));
  };
};

/** 5 · El vórtice: partículas que caen en espiral hacia un centro de luz. */
const vortex: Scene = (rnd) => {
  const parts = Array.from({ length: 360 }, () => ({ a: rnd() * TAU, z: rnd(), r: 0.6 + rnd() * 0.6, sp: 0.00008 + rnd() * 0.00008 }));
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 0.5, 26, 0.3);
    ctx.globalCompositeOperation = 'lighter';
    const cx = w * 0.66, cy = h * 0.5;
    for (const p of parts) {
      const z = (p.z - t * p.sp + 10) % 1; // 1 lejos, 0 cerca
      const k = 0.05 + z;
      const a = p.a + z * 4 + t * 0.0002;
      const x = cx + (Math.cos(a) * p.r * h * 0.32) / k * 0.35;
      const y = cy + (Math.sin(a) * p.r * h * 0.32) / k * 0.35;
      if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
      ctx.globalAlpha = Math.min(1, (1 - z) * 1.2) * 0.8;
      ctx.fillStyle = z < 0.3 ? '#ffd2a8' : '#ff7a2e';
      const s = Math.max(0.8, 2.2 * (1 - z));
      ctx.fillRect(x, y, s, s);
    }
    glow(ctx, cx, cy, h * 0.3, 0.7 + 0.15 * Math.sin(t * 0.002));
  };
};

/** 6 · Columnas: una grilla de barras de luz que suben y bajan. */
const columns: Scene = (rnd) => {
  const ph = rnd() * TAU;
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.64, 0.7, 20, 0.3);
    ctx.globalCompositeOperation = 'lighter';
    const n = 9, cx = w * 0.64, base = h * 0.78;
    const cells: { x: number; y: number; hh: number; z: number }[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const u = (i - (n - 1) / 2) / n, v = (j - (n - 1) / 2) / n;
      const p = rot({ x: u * 2, y: 0, z: v * 2 }, 0.785, 0.55);
      const q = proj(p, cx, base - h * 0.2, h * 0.5);
      const hh = (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(i * 0.9 + j * 0.6 + ph + t * 0.0012))) * h * 0.3 * (1 - Math.hypot(u, v));
      cells.push({ x: q.x, y: q.y, hh, z: q.z });
    }
    cells.sort((a, b) => b.z - a.z);
    for (const c of cells) {
      if (c.hh <= 0) continue;
      const g = ctx.createLinearGradient(0, c.y, 0, c.y - c.hh);
      g.addColorStop(0, 'rgba(255,106,26,0)');
      g.addColorStop(1, 'rgba(255,150,80,0.55)');
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = g;
      ctx.fillRect(c.x - 1.5, c.y - c.hh, 3, c.hh);
      glow(ctx, c.x, c.y - c.hh, 7, 0.8);
    }
  };
};

/** 7 · Brasas: chispas que suben desde una línea de fuego. */
const embers: Scene = (rnd) => {
  const parts = Array.from({ length: 150 }, () => ({ x: 0.3 + rnd() * 0.7, off: rnd(), sp: 0.00005 + rnd() * 0.00009, sw: rnd() * TAU, s: 0.6 + rnd() * 1.6 }));
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 1.05, 18, 0.55);
    ctx.globalCompositeOperation = 'lighter';
    const line = ctx.createLinearGradient(0, h, 0, h * 0.75);
    line.addColorStop(0, 'rgba(255,106,26,0.55)');
    line.addColorStop(1, 'rgba(255,106,26,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = line;
    ctx.fillRect(0, h * 0.75, w, h * 0.25);
    for (const p of parts) {
      const k = (p.off + t * p.sp) % 1;
      const x = p.x * w + Math.sin(k * 6 + p.sw) * 18;
      const y = h * (1 - k * 1.05);
      glow(ctx, x, y, 3.5 * p.s, (1 - k) * 0.9);
    }
  };
};

/** 8 · Ondas: anillos que se abren sobre un plano, como un sonar. */
const ripples: Scene = (rnd) => {
  const d = dust(rnd, 60);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 0.55, 22);
    drawDust(ctx, w, h, t, d);
    ctx.globalCompositeOperation = 'lighter';
    const cx = w * 0.66, cy = h * 0.58;
    for (let i = 0; i < 7; i++) {
      const k = ((t * 0.00012 + i / 7) % 1);
      const rx = k * w * 0.62, ry = rx * 0.32;
      ctx.globalAlpha = (1 - k) * 0.7;
      ctx.strokeStyle = '#ff8a45';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.stroke();
      for (let j = 0; j < 10; j++) {
        const a = j * 0.63 + i;
        glow(ctx, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, 4, (1 - k) * 0.7);
      }
    }
    glow(ctx, cx, cy - h * 0.06, h * 0.18, 0.9);
    ctx.globalAlpha = 0.5;
    const beam = ctx.createLinearGradient(0, 0, 0, cy);
    beam.addColorStop(0, 'rgba(255,106,26,0)');
    beam.addColorStop(1, 'rgba(255,170,110,0.5)');
    ctx.fillStyle = beam;
    ctx.fillRect(cx - 1, 0, 2, cy - h * 0.06);
  };
};

/** 9 · Nudo: una cinta de luz que se enrosca en 3D. */
const knot: Scene = (rnd) => {
  const pq = [[2, 3], [3, 4], [2, 5]][Math.floor(rnd() * 3)];
  const N = 360;
  const pts: V3[] = Array.from({ length: N }, (_, i) => {
    const u = (i / N) * TAU, [p, q] = pq, r = 0.6 + 0.3 * Math.cos(q * u);
    return { x: r * Math.cos(p * u), y: r * Math.sin(p * u), z: 0.3 * Math.sin(q * u) };
  });
  const d = dust(rnd);
  return (ctx, w, h, t) => {
    backdrop(ctx, w, h, 0.66, 0.5, 20);
    drawDust(ctx, w, h, t, d);
    const cx = w * 0.66, cy = h * 0.5, R = h * 0.42;
    const Q = pts.map((p) => proj(rot(p, t * 0.0003, 0.5 + Math.sin(t * 0.0002) * 0.2), cx, cy, R));
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 1;
    for (let i = 0; i < N; i++) {
      const a = Q[i], b = Q[(i + 1) % N];
      ctx.globalAlpha = 0.15 + (1 - a.z) * 0.35;
      ctx.strokeStyle = '#ff8a45';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const k = Math.floor((t * 0.05) % N);
    for (let j = 0; j < 24; j++) {
      const q = Q[(k - j * 3 + N * 10) % N];
      glow(ctx, q.x, q.y, 6, (1 - j / 24) * 0.9);
    }
  };
};

const SCENES: Scene[] = [sphere, helix, terrain, rings, network, vortex, columns, embers, ripples, knot];

export function coverScene(id: string, number: number): Draw {
  const rnd = seeded(id);
  const idx = ((Math.max(1, number) - 1) % SCENES.length + SCENES.length) % SCENES.length;
  const draw = SCENES[idx](rnd);
  return (ctx, w, h, t) => {
    draw(ctx, w, h, t);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
}
