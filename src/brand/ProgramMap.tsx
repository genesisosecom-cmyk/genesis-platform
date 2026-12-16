import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Module } from '../data/content';
import { animate, fitCanvas, glowSprite, seeded } from './canvas';

type MapNode = {
  key: string;
  kind: 'core' | 'module' | 'lesson';
  label: string;
  sub?: string;
  to?: string;
  x: number; // posición base, en unidades (-1..1)
  y: number;
  state: 'done' | 'now' | 'idle';
  ph: number;
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * El programa como una red: la semilla de Genesis en el centro, los módulos alrededor
 * y sus clases en racimo. Lo visto brilla en verde y la clase que sigue late en naranja.
 */
export default function ProgramMap({
  modules,
  isCompleted,
  current,
}: {
  modules: Module[];
  isCompleted: (m: string, l: string) => boolean;
  current?: { moduleId: string; lessonId: string };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const navigate = useNavigate();
  const [hover, setHover] = useState<{ n: MapNode; x: number; y: number } | null>(null);
  const hoverRef = useRef<MapNode | null>(null);
  const screen = useRef<{ n: MapNode; x: number; y: number; r: number }[]>([]);

  const { nodes, edges } = useMemo(() => {
    const rnd = seeded('genesis-map');
    const nodes: MapNode[] = [{ key: 'core', kind: 'core', label: 'Genesis', x: 0, y: 0, state: 'idle', ph: 0 }];
    const edges: [number, number][] = [];
    const M = Math.max(1, modules.length);
    modules.forEach((m, mi) => {
      const a = -Math.PI / 2 + (mi / M) * Math.PI * 2;
      const mx = Math.cos(a) * 0.6, my = Math.sin(a) * 0.6;
      const done = m.lessons.length > 0 && m.lessons.every((l) => isCompleted(m.id, l.id));
      const mIdx = nodes.length;
      nodes.push({ key: m.id, kind: 'module', label: m.title, sub: `Módulo ${pad(m.number)}`, to: `/modulos/${m.id}`, x: mx, y: my, state: done ? 'done' : current?.moduleId === m.id ? 'now' : 'idle', ph: rnd() * 6.28 });
      edges.push([0, mIdx]);
      if (mi > 0) edges.push([mIdx - 1 - modules[mi - 1].lessons.length, mIdx]);
      const L = m.lessons.length;
      m.lessons.forEach((l, li) => {
        // Las clases se abren en abanico hacia afuera del módulo.
        const spread = Math.min(Math.PI * 0.9, 0.22 * L);
        const la = a + (L > 1 ? (li / (L - 1) - 0.5) * spread : 0);
        const d = 0.2 + (li % 2) * 0.08 + rnd() * 0.03;
        const lIdx = nodes.length;
        const isNow = current?.moduleId === m.id && current.lessonId === l.id;
        nodes.push({ key: `${m.id}/${l.id}`, kind: 'lesson', label: l.title, sub: `Clase ${li + 1} · Módulo ${pad(m.number)}`, to: `/modulos/${m.id}/${l.id}`, x: mx + Math.cos(la) * d, y: my + Math.sin(la) * d, state: isCompleted(m.id, l.id) ? 'done' : isNow ? 'now' : 'idle', ph: rnd() * 6.28 });
        edges.push([mIdx, lIdx]);
        if (li > 0) edges.push([lIdx - 1, lIdx]);
      });
    });
    if (modules.length > 2) {
      const first = 1;
      const lastIdx = nodes.findIndex((n) => n.key === modules[modules.length - 1].id);
      edges.push([lastIdx, first]);
    }
    return { nodes, edges };
  }, [modules, isCompleted, current?.moduleId, current?.lessonId]);

  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const rnd = seeded('genesis-dust');
    const dust = Array.from({ length: 140 }, () => ({ x: rnd(), y: rnd(), r: rnd() * 1.1 + 0.2, ph: rnd() * 6.28 }));
    const pulses = edges.map((_, i) => ({ off: (i * 0.137) % 1, sp: 0.00009 + ((i * 7) % 5) * 0.00002 }));
    return animate(cv, (t) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      // Escala distinta en cada eje para que la red llene el recuadro sin salirse.
      const Sx = Math.min(w * 0.42, h * 0.9), Sy = h * 0.4;
      const S = Math.min(Sx, Sy);
      const cx = w / 2, cy = h / 2;
      const P = nodes.map((n) => ({
        x: cx + n.x * Sx + Math.sin(t * 0.00035 + n.ph) * (n.kind === 'lesson' ? 3 : 1.5),
        y: cy + n.y * Sy + Math.cos(t * 0.0003 + n.ph) * (n.kind === 'lesson' ? 3 : 1.5),
      }));
      // Polvo
      for (const d of dust) {
        ctx.fillStyle = `rgba(255,210,175,${0.08 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.001 + d.ph))})`;
        ctx.fillRect(d.x * w, d.y * h, d.r, d.r);
      }
      // Conexiones
      const hv = hoverRef.current;
      edges.forEach(([i, j]) => {
        const lit = hv && (nodes[i] === hv || nodes[j] === hv);
        const done = nodes[i].state === 'done' && nodes[j].state === 'done';
        ctx.strokeStyle = lit ? 'rgba(255,150,80,0.7)' : done ? 'rgba(127,220,170,0.22)' : 'rgba(255,140,70,0.13)';
        ctx.lineWidth = lit ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(P[i].x, P[i].y);
        ctx.lineTo(P[j].x, P[j].y);
        ctx.stroke();
      });
      ctx.globalCompositeOperation = 'lighter';
      // Impulsos
      edges.forEach(([i, j], k) => {
        if (k % 2) return;
        const p = pulses[k];
        const f = (p.off + t * p.sp) % 1;
        ctx.globalAlpha = Math.sin(f * Math.PI) * 0.8;
        const x = P[i].x + (P[j].x - P[i].x) * f, y = P[i].y + (P[j].y - P[i].y) * f;
        ctx.drawImage(sp, x - 5, y - 5, 10, 10);
      });
      // Nodos
      const hits: typeof screen.current = [];
      nodes.forEach((n, i) => {
        const p = P[i];
        let s: number;
        if (n.kind === 'core') {
          s = S * 0.16 * (1 + Math.sin(t * 0.0022) * 0.05);
          ctx.globalAlpha = 1;
          ctx.drawImage(sp, p.x - s, p.y - s, s * 2, s * 2);
          ctx.drawImage(sp, p.x - s * 0.5, p.y - s * 0.5, s, s);
          hits.push({ n, x: p.x, y: p.y, r: s * 0.5 });
          return;
        }
        const base = n.kind === 'module' ? 15 : 6;
        const beat = n.state === 'now' ? 1 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.004)) : 1;
        s = base * beat * (hv === n ? 1.4 : 1);
        if (n.state === 'done') {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#7fdcaa';
          ctx.shadowColor = 'rgba(127,220,170,0.8)';
          ctx.shadowBlur = n.kind === 'module' ? 16 : 8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, n.kind === 'module' ? 5 : 2.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.globalCompositeOperation = 'lighter';
        } else {
          ctx.globalAlpha = n.state === 'now' ? 1 : n.kind === 'module' ? 0.75 : 0.4;
          ctx.drawImage(sp, p.x - s, p.y - s, s * 2, s * 2);
        }
        if (n.state === 'now') {
          // Onda que se expande desde la clase que sigue
          const k = (t * 0.0006) % 1;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = 'rgba(240,100,31,0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 6 + k * 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalCompositeOperation = 'lighter';
        }
        hits.push({ n, x: p.x, y: p.y, r: Math.max(10, base) });
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // Nombres de los módulos, siempre visibles
      ctx.font = '500 12px "DM Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      nodes.forEach((n, i) => {
        if (n.kind !== 'module') return;
        const p = P[i];
        // El nombre va del lado del centro: las clases se abren hacia afuera.
        const below = n.y < -0.05;
        const max = w < 500 ? 20 : 30;
        const label = n.label.length > max ? n.label.slice(0, max - 1) + '…' : n.label;
        ctx.fillStyle = n.state === 'now' ? '#f0641f' : n.state === 'done' ? '#7fdcaa' : 'rgba(243,236,230,0.85)';
        ctx.fillText(label, p.x, p.y + (below ? 30 : -20));
      });
      screen.current = hits;
    });
  }, [nodes, edges]);

  const pick = (e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best: { n: MapNode; d: number; x: number; y: number } | null = null;
    for (const h of screen.current) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < h.r + 6 && (!best || d < best.d)) best = { n: h.n, d, x: h.x, y: h.y };
    }
    return best;
  };

  return (
    <div className="pmap">
      <canvas
        ref={ref}
        className={`pmap__canvas${hover?.n.to ? ' is-link' : ''}`}
        role="img"
        aria-label="Mapa del programa: módulos y clases, con lo que ya viste marcado"
        onPointerMove={(e) => {
          const b = pick(e);
          hoverRef.current = b?.n ?? null;
          setHover(b ? { n: b.n, x: b.x, y: b.y } : null);
        }}
        onPointerLeave={() => { hoverRef.current = null; setHover(null); }}
        onClick={(e) => { const b = pick(e); if (b?.n.to) navigate(b.n.to); }}
      />
      {hover && hover.n.kind !== 'core' && (
        <div className="pmap__tip" style={{ left: hover.x, top: hover.y }}>
          <span className="pmap__tip-sub">{hover.n.sub}{hover.n.state === 'done' ? ' · Vista' : hover.n.state === 'now' ? ' · Sigue' : ''}</span>
          <span className="pmap__tip-title">{hover.n.label}</span>
        </div>
      )}
      <ul className="pmap__legend" aria-hidden="true">
        <li><i className="dot dot--done" /> Vista</li>
        <li><i className="dot dot--now" /> La que sigue</li>
        <li><i className="dot" /> Por ver</li>
      </ul>
      {/* Para teclado y lectores de pantalla: la misma información como lista */}
      <nav className="sr-only" aria-label="Módulos del programa">
        <ul>{nodes.filter((n) => n.kind === 'module').map((n) => <li key={n.key}><a href={n.to}>{n.sub}: {n.label}</a></li>)}</ul>
      </nav>
    </div>
  );
}
