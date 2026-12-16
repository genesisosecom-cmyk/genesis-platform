import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Module } from '../data/content';
import { animate, fitCanvas, glowSprite, proj, reducedMotion, rot, seeded, type V3 } from './canvas';

type MapNode = {
  key: string;
  kind: 'core' | 'module' | 'lesson';
  label: string;
  sub?: string;
  to?: string;
  p: V3;
  mod: number; // índice del módulo (-1 el centro)
  yaw: number; // ángulo del módulo alrededor del centro
  state: 'done' | 'now' | 'idle';
  ph: number;
};

const pad = (n: number) => String(n).padStart(2, '0');
const TAU = Math.PI * 2;

/**
 * El programa como una red en 3D: el orbe de Genesis en el centro, los módulos en órbita
 * y sus clases en racimo. Lo visto brilla en verde y la clase que sigue late en naranja.
 * Se puede girar arrastrando; `focus` trae un módulo al frente.
 */
export default function ProgramMap({
  modules,
  isCompleted,
  current,
  focus,
  onFocus,
}: {
  modules: Module[];
  isCompleted: (m: string, l: string) => boolean;
  current?: { moduleId: string; lessonId: string };
  focus?: string | null;
  onFocus?: (moduleId: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const navigate = useNavigate();
  const [hover, setHover] = useState<{ n: MapNode; x: number; y: number } | null>(null);
  const hoverRef = useRef<MapNode | null>(null);
  const screen = useRef<{ n: MapNode; x: number; y: number; r: number }[]>([]);
  const view = useRef({ yaw: 0, pitch: 0.38, target: null as number | null, drag: null as null | { x: number; y: number; yaw: number; pitch: number; moved: boolean } });

  const nodes = useMemo(() => {
    const rnd = seeded('genesis-map');
    const out: MapNode[] = [{ key: 'core', kind: 'core', label: 'Genesis', p: { x: 0, y: 0, z: 0 }, mod: -1, yaw: 0, state: 'idle', ph: 0 }];
    const M = Math.max(1, modules.length);
    modules.forEach((m, mi) => {
      const a = (mi / M) * TAU;
      const y = (mi % 2 ? 0.16 : -0.16);
      const mp = { x: Math.sin(a), y, z: -Math.cos(a) };
      const done = m.lessons.length > 0 && m.lessons.every((l) => isCompleted(m.id, l.id));
      out.push({ key: m.id, kind: 'module', label: m.title, sub: `Módulo ${pad(m.number)}`, to: `/modulos/${m.id}`, p: mp, mod: mi, yaw: a, state: done ? 'done' : current?.moduleId === m.id ? 'now' : 'idle', ph: rnd() * TAU });
      const L = m.lessons.length;
      m.lessons.forEach((l, li) => {
        // Las clases forman un racimo hacia afuera del módulo.
        const b = (li / Math.max(1, L)) * TAU + rnd() * 0.3;
        const ring = 0.16 + (li % 3) * 0.06;
        const out1 = 0.3 + rnd() * 0.12;
        const p = {
          x: mp.x * (1 + out1) + Math.cos(a) * Math.cos(b) * ring,
          y: mp.y + Math.sin(b) * ring,
          z: mp.z * (1 + out1) + Math.sin(a) * Math.cos(b) * ring,
        };
        const isNow = current?.moduleId === m.id && current.lessonId === l.id;
        out.push({ key: `${m.id}/${l.id}`, kind: 'lesson', label: l.title, sub: `Clase ${li + 1} · Módulo ${pad(m.number)}`, to: `/modulos/${m.id}/${l.id}`, p, mod: mi, yaw: a, state: isCompleted(m.id, l.id) ? 'done' : isNow ? 'now' : 'idle', ph: rnd() * TAU });
      });
    });
    return out;
  }, [modules, isCompleted, current?.moduleId, current?.lessonId]);

  const edges = useMemo(() => {
    const e: [number, number][] = [];
    const modIdx = nodes.map((n, i) => (n.kind === 'module' ? i : -1)).filter((i) => i >= 0);
    modIdx.forEach((i, k) => {
      e.push([0, i]);
      e.push([i, modIdx[(k + 1) % modIdx.length]]);
    });
    let prev = -1;
    nodes.forEach((n, i) => {
      if (n.kind === 'module') prev = i;
      else if (n.kind === 'lesson') {
        e.push([modIdx.find((m) => nodes[m].mod === n.mod)!, i]);
        if (prev >= 0 && nodes[prev].kind === 'lesson' && nodes[prev].mod === n.mod) e.push([prev, i]);
        prev = i;
      }
    });
    return e;
  }, [nodes]);

  // Traer al frente el módulo elegido.
  useEffect(() => {
    const n = nodes.find((x) => x.key === focus);
    if (n) view.current.target = n.yaw;
  }, [focus, nodes]);

  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const rnd = seeded('genesis-dust');
    const dust = Array.from({ length: 220 }, () => ({ p: { x: (rnd() - 0.5) * 5, y: (rnd() - 0.5) * 2.4, z: (rnd() - 0.5) * 5 }, ph: rnd() * TAU }));
    const pulses = edges.map((_, i) => ({ off: (i * 0.137) % 1, sp: 0.00012 + ((i * 7) % 5) * 0.00003 }));
    const still = reducedMotion();
    let last = performance.now();
    return animate(cv, (t) => {
      const dt = Math.min(64, t - last);
      last = t;
      const v = view.current;
      if (v.target != null && !v.drag) {
        // Camino más corto hacia el ángulo pedido.
        let d = ((v.target - v.yaw) % TAU + TAU * 1.5) % TAU - Math.PI;
        v.yaw += d * Math.min(1, dt * 0.004);
        if (Math.abs(d) < 0.002) v.target = null;
      }
      if (v.target == null && !v.drag && !hoverRef.current && !still) {
        v.yaw += dt * 0.00003;
      }
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const R = Math.min(w * 0.34, h * 0.5);
      const cx = w / 2, cy = h * 0.44;
      const P = nodes.map((n) => {
        const wob = n.kind === 'lesson' ? 0.012 : 0.006;
        const p = { x: n.p.x + Math.sin(t * 0.0005 + n.ph) * wob, y: n.p.y + Math.cos(t * 0.00045 + n.ph) * wob, z: n.p.z };
        return proj(rot(p, v.yaw, v.pitch), cx, cy, R);
      });
      const depthA = (z: number) => 0.35 + 0.65 * (1 - (z + 1.4) / 2.8);
      // Polvo en 3D
      for (const d of dust) {
        const q = proj(rot(d.p, v.yaw * 0.6, v.pitch), cx, cy, R);
        if (q.z < -2.9) continue;
        ctx.globalAlpha = (0.1 + 0.25 * (0.5 + 0.5 * Math.sin(t * 0.001 + d.ph))) * Math.min(1, q.s);
        ctx.fillStyle = '#ffd2b0';
        ctx.fillRect(q.x, q.y, 1.1 * q.s, 1.1 * q.s);
      }
      // Órbita de los módulos
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = 'rgba(255,140,70,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * TAU;
        const q = proj(rot({ x: Math.sin(a) * 1.0, y: 0, z: -Math.cos(a) * 1.0 }, v.yaw, v.pitch), cx, cy, R);
        i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
      }
      ctx.stroke();
      // Conexiones
      const hv = hoverRef.current;
      const fmod = nodes.find((n) => n.key === focus)?.mod ?? -2;
      edges.forEach(([i, j]) => {
        const a = nodes[i], b = nodes[j];
        const lit = (hv && (a === hv || b === hv)) || (a.mod === fmod && b.mod === fmod);
        const done = a.state === 'done' && b.state === 'done';
        ctx.globalAlpha = depthA((P[i].z + P[j].z) / 2) * (lit ? 1 : 0.8);
        ctx.strokeStyle = lit ? 'rgba(255,150,80,0.6)' : done ? 'rgba(127,220,170,0.25)' : 'rgba(255,140,70,0.14)';
        ctx.lineWidth = lit ? 1.1 : 0.7;
        ctx.beginPath();
        ctx.moveTo(P[i].x, P[i].y);
        ctx.lineTo(P[j].x, P[j].y);
        ctx.stroke();
      });
      ctx.globalCompositeOperation = 'lighter';
      edges.forEach(([i, j], k) => {
        if (k % 2) return;
        const p = pulses[k], f = (p.off + t * p.sp) % 1;
        ctx.globalAlpha = Math.sin(f * Math.PI) * 0.7 * depthA(P[i].z);
        const x = P[i].x + (P[j].x - P[i].x) * f, y = P[i].y + (P[j].y - P[i].y) * f;
        ctx.drawImage(sp, x - 5, y - 5, 10, 10);
      });
      // Nodos, de atrás hacia adelante
      const order = nodes.map((_, i) => i).sort((a, b) => P[b].z - P[a].z);
      const hits: typeof screen.current = [];
      for (const i of order) {
        const n = nodes[i], q = P[i];
        const da = depthA(q.z);
        if (n.kind === 'core') {
          // El orbe de Genesis: anillo naranja con halo
          const r = R * 0.075 * q.s;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.8;
          ctx.drawImage(sp, q.x - r * 3.2, q.y - r * 3.2, r * 6.4, r * 6.4);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          ctx.strokeStyle = '#ff6a1a';
          ctx.lineWidth = Math.max(2, r * 0.28);
          ctx.shadowColor = 'rgba(255,106,26,0.9)';
          ctx.shadowBlur = 18;
          ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, TAU); ctx.stroke();
          ctx.shadowBlur = 0;
          const a = t * 0.0012;
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(sp, q.x + Math.cos(a) * r - 8, q.y + Math.sin(a) * r - 8, 16, 16);
          hits.push({ n, x: q.x, y: q.y, r });
          continue;
        }
        const base = (n.kind === 'module' ? 15 : 6) * q.s;
        const beat = n.state === 'now' ? 1 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.004)) : 1;
        const s = base * beat * (hv === n ? 1.4 : 1);
        if (n.state === 'done') {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = da;
          ctx.fillStyle = '#7fdcaa';
          ctx.shadowColor = 'rgba(127,220,170,0.8)';
          ctx.shadowBlur = n.kind === 'module' ? 16 : 8;
          ctx.beginPath(); ctx.arc(q.x, q.y, (n.kind === 'module' ? 5 : 2.4) * q.s, 0, TAU); ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = (n.state === 'now' ? 1 : n.kind === 'module' ? 0.85 : 0.45) * da;
          ctx.drawImage(sp, q.x - s, q.y - s, s * 2, s * 2);
        }
        if (n.state === 'now') {
          const k = (t * 0.0006) % 1;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = (1 - k) * da;
          ctx.strokeStyle = 'rgba(255,106,26,0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(q.x, q.y, 6 + k * 22, 0, TAU); ctx.stroke();
        }
        hits.push({ n, x: q.x, y: q.y, r: Math.max(10, base) });
      }
      // Nombres de los módulos, que se apagan cuando quedan atrás
      ctx.globalCompositeOperation = 'source-over';
      ctx.font = `500 ${w < 500 ? 11 : 13}px Geist, "DM Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const max = w < 500 ? 18 : 28;
      nodes.forEach((n, i) => {
        if (n.kind !== 'module') return;
        const q = P[i];
        const label = n.label.length > max ? n.label.slice(0, max - 1) + '…' : n.label;
        ctx.globalAlpha = Math.max(0.12, depthA(q.z)) * (n.mod === fmod || fmod < -1 ? 1 : 0.55);
        ctx.fillStyle = n.state === 'now' || n.mod === fmod ? '#ff8a45' : n.state === 'done' ? '#7fdcaa' : '#f3ece6';
        ctx.fillText(label, q.x, q.y + 26 * q.s + 6);
      });
      ctx.globalAlpha = 1;
      screen.current = hits.reverse();
    });
  }, [nodes, edges, focus]);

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
        aria-label="Mapa del programa en 3D: módulos y clases, con lo que ya viste marcado. Arrastrá para girarlo."
        onPointerDown={(e) => {
          const v = view.current;
          v.drag = { x: e.clientX, y: e.clientY, yaw: v.yaw, pitch: v.pitch, moved: false };
          v.target = null;
        }}
        onPointerMove={(e) => {
          const v = view.current;
          if (v.drag && (e.buttons & 1)) {
            const dx = e.clientX - v.drag.x, dy = e.clientY - v.drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) v.drag.moved = true;
            v.yaw = v.drag.yaw + dx * 0.008;
            v.pitch = Math.max(-0.2, Math.min(1.1, v.drag.pitch + dy * 0.005));
            return;
          }
          const b = pick(e);
          hoverRef.current = b?.n ?? null;
          setHover(b ? { n: b.n, x: b.x, y: b.y } : null);
        }}
        onPointerUp={(e) => {
          const v = view.current;
          const moved = v.drag?.moved;
          v.drag = null;
          if (moved) return;
          const b = pick(e);
          if (!b?.n.to) return;
          if (b.n.kind === 'module' && onFocus && focus !== b.n.key) onFocus(b.n.key);
          else navigate(b.n.to);
        }}
        onPointerLeave={() => { hoverRef.current = null; setHover(null); view.current.drag = null; }}
      />
      {hover && hover.n.kind !== 'core' && (
        <div className="pmap__tip" style={{ left: hover.x, top: hover.y }}>
          <span className="pmap__tip-sub">{hover.n.sub}{hover.n.state === 'done' ? ' · Vista' : hover.n.state === 'now' ? ' · La que sigue' : ''}</span>
          <span className="pmap__tip-title">{hover.n.label}</span>
        </div>
      )}
      <ul className="pmap__legend" aria-hidden="true">
        <li><i className="dot dot--done" /> Vista</li>
        <li><i className="dot dot--now" /> La que sigue</li>
        <li><i className="dot" /> Por ver</li>
        <li className="pmap__hint">Arrastrá para girar</li>
      </ul>
    </div>
  );
}
