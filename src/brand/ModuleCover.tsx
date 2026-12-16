import { useEffect, useRef } from 'react';
import { animate, fitCanvas, glowSprite, seeded } from './canvas';

type Node = { x: number; y: number; r: number; ph: number; hub: boolean };

/** Arma la red de una portada: cada módulo tiene su propia forma, siempre igual para el mismo id. */
function buildNetwork(seed: string, number: number) {
  const rnd = seeded(seed);
  const shape = number % 4; // 0 racimo, 1 anillo, 2 espiral, 3 onda
  const fx = 0.62 + rnd() * 0.18, fy = 0.42 + rnd() * 0.16; // foco a la derecha: el texto va a la izquierda
  const nodes: Node[] = [];
  const N = 70;
  for (let i = 0; i < N; i++) {
    let x: number, y: number;
    const k = i / N;
    if (shape === 0) {
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.7) * 0.42;
      x = fx + Math.cos(a) * d * 0.9; y = fy + Math.sin(a) * d * 1.1;
    } else if (shape === 1) {
      const a = k * Math.PI * 2 * 1.02 + rnd() * 0.2, d = 0.22 + (rnd() - 0.5) * 0.1 + (i % 3 === 0 ? -0.12 : 0);
      x = fx + Math.cos(a) * d; y = fy + Math.sin(a) * d * 1.35;
    } else if (shape === 2) {
      const a = k * Math.PI * 5, d = 0.04 + k * 0.4;
      x = fx + Math.cos(a) * d * 0.85 + (rnd() - 0.5) * 0.04; y = fy + Math.sin(a) * d * 1.05 + (rnd() - 0.5) * 0.04;
    } else {
      x = 0.25 + k * 0.85 + (rnd() - 0.5) * 0.05;
      y = fy + Math.sin(k * Math.PI * 2.4 + rnd() * 0.3) * 0.2 + (rnd() - 0.5) * 0.14;
    }
    nodes.push({ x, y, r: 0.6 + rnd() * 1.4, ph: rnd() * Math.PI * 2, hub: rnd() < 0.08 });
  }
  nodes.push({ x: fx, y: fy, r: 3, ph: 0, hub: true }); // la semilla del módulo
  // Aristas: cada nodo con sus 2-3 vecinos más cercanos.
  const edges: [number, number][] = [];
  nodes.forEach((a, i) => {
    const near = nodes
      .map((b, j) => ({ j, d: (a.x - b.x) ** 2 + ((a.y - b.y) * 0.56) ** 2 }))
      .filter((o) => o.j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, a.hub ? 4 : 2);
    near.forEach(({ j }) => { if (i < j || !edges.some(([p, q]) => p === j && q === i)) edges.push([i, j]); });
  });
  const pulses = Array.from({ length: 9 }, () => ({ e: Math.floor(rnd() * edges.length), off: rnd(), sp: 0.00012 + rnd() * 0.0002 }));
  const stars = Array.from({ length: 60 }, () => ({ x: rnd(), y: rnd(), r: rnd() * 0.9 + 0.2, ph: rnd() * 6.28 }));
  return { nodes, edges, pulses, stars, fx, fy, hueShift: (rnd() - 0.5) * 16 };
}

/**
 * Portada de un módulo. Si el módulo tiene imagen propia (subida desde el admin) se usa esa;
 * si no, una red neuronal animada en naranja, distinta para cada módulo.
 */
export default function ModuleCover({ id, number, coverUrl, className = '' }: { id: string; number: number; coverUrl?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (coverUrl) return;
    const cv = ref.current!;
    const net = buildNetwork(id, number);
    const sp = glowSprite();
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      // Fondo: negro cálido con una brasa detrás del foco
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#0b0806';
      ctx.fillRect(0, 0, w, h);
      const bg = ctx.createRadialGradient(net.fx * w, net.fy * h, 0, net.fx * w, net.fy * h, w * 0.6);
      bg.addColorStop(0, `hsla(${20 + net.hueShift},90%,45%,0.32)`);
      bg.addColorStop(0.45, `hsla(${18 + net.hueShift},85%,30%,0.12)`);
      bg.addColorStop(1, 'rgba(11,8,6,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Polvo de estrellas que titila
      for (const s of net.stars) {
        const a = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.0012 + s.ph));
        ctx.fillStyle = `rgba(255,214,180,${a})`;
        ctx.fillRect(s.x * w, s.y * h, s.r, s.r);
      }
      const drift = (n: Node) => ({
        x: n.x * w + Math.sin(t * 0.0004 + n.ph) * 3,
        y: n.y * h + Math.cos(t * 0.00035 + n.ph) * 3,
      });
      const pos = net.nodes.map(drift);
      // Sinapsis
      ctx.lineWidth = 0.7;
      for (const [i, j] of net.edges) {
        const a = pos[i], b = pos[j];
        const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        g.addColorStop(0, 'rgba(255,140,70,0.28)');
        g.addColorStop(1, 'rgba(255,140,70,0.06)');
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'lighter';
      // Impulsos que viajan por la red
      for (const p of net.pulses) {
        const [i, j] = net.edges[p.e];
        const k = (p.off + t * p.sp) % 1;
        const x = pos[i].x + (pos[j].x - pos[i].x) * k, y = pos[i].y + (pos[j].y - pos[i].y) * k;
        ctx.globalAlpha = Math.sin(k * Math.PI);
        ctx.drawImage(sp, x - 7, y - 7, 14, 14);
      }
      // Neuronas
      net.nodes.forEach((n, i) => {
        const p = pos[i];
        const tw = 0.6 + 0.4 * Math.sin(t * 0.002 + n.ph);
        const s = (n.hub ? 10 : 4) * n.r * (n.hub ? tw : 1);
        ctx.globalAlpha = n.hub ? 0.9 : 0.45 + tw * 0.3;
        ctx.drawImage(sp, p.x - s, p.y - s, s * 2, s * 2);
      });
      // Destello de la semilla
      const seed = pos[pos.length - 1];
      const fl = 0.5 + 0.5 * Math.sin(t * 0.0011);
      ctx.globalAlpha = 0.25 + fl * 0.4;
      const L = Math.min(w, h) * 0.45;
      const gx = ctx.createLinearGradient(seed.x - L, 0, seed.x + L, 0);
      gx.addColorStop(0, 'rgba(255,190,140,0)');
      gx.addColorStop(0.5, 'rgba(255,232,210,0.85)');
      gx.addColorStop(1, 'rgba(255,190,140,0)');
      ctx.fillStyle = gx;
      ctx.fillRect(seed.x - L, seed.y - 0.6, L * 2, 1.2);
      const gy = ctx.createLinearGradient(0, seed.y - L * 0.5, 0, seed.y + L * 0.5);
      gy.addColorStop(0, 'rgba(255,190,140,0)');
      gy.addColorStop(0.5, 'rgba(255,232,210,0.7)');
      gy.addColorStop(1, 'rgba(255,190,140,0)');
      ctx.fillStyle = gy;
      ctx.fillRect(seed.x - 0.6, seed.y - L * 0.5, 1.2, L);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    });
  }, [id, number, coverUrl]);

  return (
    <div className={`cover ${className}`} aria-hidden="true">
      {coverUrl ? <img src={coverUrl} alt="" className="cover__img" loading="lazy" /> : <canvas ref={ref} className="cover__canvas" />}
      <div className="cover__shade" />
    </div>
  );
}
