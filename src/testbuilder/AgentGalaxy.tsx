import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, fitCanvas, glowSprite, proj, reducedMotion, rot, seeded, type V3 } from '../brand/canvas';
import { AGENT, PATH, type AgentId } from './agents';
import type { StepStatus } from './api';

const TAU = Math.PI * 2;
const ARMS = 3;
const armAngle = (arm: number, r: number) => (arm / ARMS) * TAU + r * 2.2;
const pad = (n: number) => String(n).padStart(2, '0');
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ZMIN = 0.75, ZMAX = 7;
const YAW = 0.35, PITCH = 0.85;

type Cam = { lx: number; lz: number; zoom: number };
type Hit = { id: AgentId; x: number; y: number; r: number };
export type StarState = { status: StepStatus; waiting?: string };

/** Dónde vive cada agente en la galaxia: el camino sobre un brazo, Configuración cerca del núcleo. */
function layout() {
  const pos = new Map<AgentId, V3>();
  const N = PATH.length;
  PATH.forEach((a, i) => {
    const r = 0.42 + (i / (N - 1)) * 1.75;
    const ang = armAngle(0, r);
    pos.set(a.id, { x: Math.sin(ang) * r, y: 0, z: -Math.cos(ang) * r });
  });
  const ca = armAngle(1.5, 0.5);
  pos.set('configuracion', { x: Math.sin(ca) * 0.5, y: 0, z: -Math.cos(ca) * 0.5 });
  pos.set('genesis', { x: 0, y: 0, z: 0 });
  return pos;
}

/** La vista de toda la galaxia: centrada en el camino. */
function home(pos: Map<AgentId, V3>): Cam {
  const ps = [...pos.values()];
  const xs = ps.map((p) => p.x), zs = ps.map((p) => p.z);
  return { lx: (Math.min(...xs) + Math.max(...xs)) / 2, lz: (Math.min(...zs) + Math.max(...zs)) / 2, zoom: 1 };
}

/**
 * Los agentes del Test Builder como una galaxia: Genesis AI en el núcleo, el camino de los 13 pasos
 * sobre un brazo de la espiral y Configuración al costado. Se mueve arrastrando, con la rueda o
 * pellizcando, y con los botones de zoom.
 */
export default function AgentGalaxy({
  states,
  selected,
  onSelect,
}: {
  states: Partial<Record<AgentId, StarState>>;
  selected: AgentId | null;
  onSelect: (id: AgentId) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pos = useMemo(layout, []);
  const hits = useRef<Hit[]>([]);
  const statesRef = useRef(states);
  statesRef.current = states;
  const selRef = useRef(selected);
  selRef.current = selected;
  const [hover, setHover] = useState<{ id: AgentId; x: number; y: number } | null>(null);
  const hoverRef = useRef<AgentId | null>(null);
  hoverRef.current = hover?.id ?? null;
  const cam = useRef<{ cur: Cam; to: Cam }>(null as never);
  if (!cam.current) cam.current = { cur: home(pos), to: home(pos) };
  const scaleRef = useRef(1);
  // Con movimiento reducido el lienzo no se anima: se vuelve a dibujar a mano después de cada cambio.
  const paintRef = useRef<((t: number) => void) | null>(null);
  const kick = () => { if (reducedMotion() && paintRef.current) requestAnimationFrame((t) => paintRef.current?.(t)); };
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const stars = useMemo(() => {
    const rnd = seeded('genesis-test-builder');
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const out: (V3 & { c: number; s: number; ph: number })[] = [];
    for (let i = 0; i < 2200; i++) {
      const arm = i % ARMS, r = 0.1 + Math.pow(rnd(), 0.75) * 2.4;
      const a = armAngle(arm, r) + gauss() * (0.4 / (r + 0.4));
      const rr = r + gauss() * 0.08;
      out.push({ x: Math.sin(a) * rr, y: gauss() * 0.06, z: -Math.cos(a) * rr, c: r, s: 0.5 + rnd() * 1.3, ph: rnd() * TAU });
    }
    for (let i = 0; i < 500; i++) {
      const a = rnd() * TAU, r = Math.abs(gauss()) * 0.3;
      out.push({ x: Math.sin(a) * r, y: gauss() * 0.07, z: -Math.cos(a) * r, c: r * 0.5, s: 0.5 + rnd() * 1.2, ph: rnd() * TAU });
    }
    return out;
  }, []);

  // Al elegir un agente, la cámara va hasta él.
  useEffect(() => {
    if (!selected) return;
    const p = pos.get(selected);
    if (!p) return;
    const c = cam.current;
    c.to = { lx: p.x, lz: p.z, zoom: Math.max(c.to.zoom, selected === 'genesis' ? 1.4 : 2.6) };
    if (reducedMotion()) c.cur = { ...c.to };
    kick();
  }, [selected, pos]);

  // Dibujo
  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const paint = (t: number) => {
      const c = cam.current;
      const k = reducedMotion() ? 1 : 0.12;
      c.cur = { lx: c.cur.lx + (c.to.lx - c.cur.lx) * k, lz: c.cur.lz + (c.to.lz - c.cur.lz) * k, zoom: c.cur.zoom * Math.pow(c.to.zoom / c.cur.zoom, k) };
      const { lx, lz, zoom } = c.cur;
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const base = Math.min(w, h * 1.6) * 0.24;
      scaleRef.current = base * zoom;
      const cx = w / 2, cy = h * 0.45;
      const P = (p: V3) => {
        const r = rot({ x: (p.x - lx) * zoom, y: p.y * zoom, z: (p.z - lz) * zoom }, YAW, PITCH);
        return r.z < -3 ? null : proj(r, cx, cy, base, 3.6);
      };

      // Núcleo y estrellas
      ctx.globalCompositeOperation = 'lighter';
      const core = P({ x: 0, y: 0, z: 0 });
      if (core) {
        const s = base * 0.85 * core.s * Math.min(zoom, 3);
        ctx.globalAlpha = 0.5;
        ctx.drawImage(sp, core.x - s, core.y - s, s * 2, s * 2);
      }
      for (const st of stars) {
        const q = P(st);
        if (!q || q.x < -10 || q.x > w + 10 || q.y < -10 || q.y > h + 10) continue;
        const tw = 0.65 + 0.35 * Math.sin(t * 0.0015 + st.ph);
        ctx.globalAlpha = Math.min(1, (0.22 + 0.7 * Math.max(0, 1 - st.c / 2.7)) * tw * Math.min(1.2, q.s));
        ctx.fillStyle = st.c < 0.35 ? '#fff1de' : st.c < 1.1 ? '#ffb27a' : '#ff7a2e';
        const s = st.s * Math.min(2.6, q.s * Math.sqrt(zoom));
        ctx.fillRect(q.x, q.y, s, s);
      }

      // Camino entre pasos
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 6]);
      ctx.strokeStyle = 'rgba(255,170,110,0.4)';
      ctx.beginPath();
      PATH.forEach((a, i) => {
        const q = P(pos.get(a.id)!);
        if (!q) return;
        i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
      });
      ctx.stroke();
      // Vueltas del Analista: a Creativos (iterar) y a Tienda (la página)
      ctx.strokeStyle = 'rgba(255,170,110,0.18)';
      for (const to of ['creativos', 'tienda'] as AgentId[]) {
        const a = P(pos.get('analista')!), b = P(pos.get(to)!);
        if (!a || !b) continue;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const dx = b.x - a.x, dy = b.y - a.y;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx - dy * 0.35, my + dx * 0.35, b.x, b.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Estrellas de los agentes
      const H: Hit[] = [];
      const fs = w < 520 ? 10 : 11;
      const showAll = zoom > 1.15 || w > 720;
      const draw = (id: AgentId, label: string, num: string | null) => {
        const q = P(pos.get(id)!);
        if (!q || q.x < -40 || q.x > w + 40 || q.y < -40 || q.y > h + 40) return;
        const st = statesRef.current[id]?.status ?? 'sin_empezar';
        const sel = selRef.current === id, hov = hoverRef.current === id;
        const core = id === 'genesis';
        const r = (core ? 15 : id === 'configuracion' ? 8 : 9) * clamp(q.s * Math.sqrt(zoom) * 0.8, 0.75, 1.9);
        const pulse = st === 'trabajando' ? 0.5 + 0.5 * Math.sin(t * 0.006) : 0;
        // Brillo
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = st === 'sin_empezar' && !sel ? 0.35 : 0.75 + pulse * 0.25;
        const g = r * (sel || hov ? 4.2 : 3.2);
        ctx.drawImage(sp, q.x - g, q.y - g, g * 2, g * 2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        // Cuerpo
        ctx.beginPath();
        ctx.arc(q.x, q.y, r, 0, TAU);
        ctx.fillStyle = st === 'listo' ? '#ffe2c4' : st === 'sin_empezar' ? 'rgba(30,20,14,0.85)' : '#ff6a1a';
        ctx.fill();
        ctx.lineWidth = sel ? 2.4 : 1.4;
        ctx.strokeStyle = st === 'esperando' ? '#ffd27a' : st === 'sin_empezar' ? 'rgba(255,170,110,0.55)' : '#ffb27a';
        ctx.stroke();
        if (st === 'esperando') {
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.arc(q.x, q.y, r + 5, t * 0.001, t * 0.001 + TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (sel) {
          ctx.strokeStyle = 'rgba(255,226,196,0.9)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(q.x, q.y, r + 9, 0, TAU);
          ctx.stroke();
        }
        // Número o marca
        if (num) {
          ctx.font = `600 ${Math.round(clamp(r * 0.95, 8, 13))}px Geist, "DM Sans", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = st === 'listo' ? '#3a1c08' : st === 'sin_empezar' ? '#ffb27a' : '#1a0d05';
          ctx.fillText(st === 'listo' ? '✓' : num, q.x, q.y + 0.5);
        }
        // Nombre
        if (showAll || sel || hov || core) {
          ctx.font = `500 ${fs}px Geist, "DM Sans", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = sel || hov ? '#fff1de' : st === 'sin_empezar' ? 'rgba(255,241,222,0.62)' : 'rgba(255,241,222,0.88)';
          ctx.shadowColor = 'rgba(0,0,0,0.8)';
          ctx.shadowBlur = 6;
          ctx.fillText(label, q.x, q.y + r + 7);
          ctx.shadowBlur = 0;
        }
        H.push({ id, x: q.x, y: q.y, r: Math.max(r + 8, 18) });
      };
      draw('genesis', 'Genesis AI', null);
      draw('configuracion', 'Configuración', '⚙');
      PATH.forEach((a, i) => draw(a.id, a.name, pad(i + 1)));
      hits.current = H;
    };
    paintRef.current = paint;
    return animate(cv, paint);
  }, [pos, stars]);

  // Cambió el estado de las estrellas o la selección: con movimiento reducido, se redibuja.
  useEffect(() => { kick(); }, [states, selected, hover]); // eslint-disable-line react-hooks/exhaustive-deps

  // Interacción: arrastrar, rueda, pellizco y toque
  useEffect(() => {
    const cv = ref.current!;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch0 = 0, zoom0 = 1;
    const pick = (x: number, y: number) => {
      let best: Hit | null = null, bd = Infinity;
      for (const hh of hits.current) {
        const d = Math.hypot(hh.x - x, hh.y - y);
        if (d < hh.r && d < bd) { best = hh; bd = d; }
      }
      return best;
    };
    const local = (e: PointerEvent | WheelEvent) => {
      const b = cv.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    const pan = (dx: number, dy: number) => {
      // Pantalla → plano de la galaxia: se deshace la inclinación y el giro de la cámara,
      // así lo que está bajo el dedo sigue al dedo.
      const S = scaleRef.current || 1;
      const xr = dx / S, z1 = -dy / (S * Math.sin(PITCH));
      const c = Math.cos(YAW), sn = Math.sin(YAW);
      const wx = xr * c - z1 * sn, wz = xr * sn + z1 * c;
      const to = cam.current.to;
      to.lx = clamp(to.lx - wx, -2.6, 2.6);
      to.lz = clamp(to.lz - wz, -2.6, 2.6);
      cam.current.cur.lx = to.lx;
      cam.current.cur.lz = to.lz;
    };
    const down = (e: PointerEvent) => {
      cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      moved = 0;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        zoom0 = cam.current.to.zoom;
      }
    };
    const move = (e: PointerEvent) => {
      const p = local(e);
      const prev = pts.get(e.pointerId);
      if (!prev) {
        const hh = pick(p.x, p.y);
        cv.style.cursor = hh ? 'pointer' : 'grab';
        if ((hh?.id ?? null) !== hoverRef.current) setHover(hh ? { id: hh.id, x: hh.x, y: hh.y } : null);
        return;
      }
      if (pts.size === 2) {
        pts.set(e.pointerId, p);
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0 > 0) cam.current.to.zoom = clamp(zoom0 * (d / pinch0), ZMIN, ZMAX);
        if (reducedMotion()) cam.current.cur = { ...cam.current.to };
        kick();
        moved += 10;
        return;
      }
      pan(p.x - prev.x, p.y - prev.y);
      kick();
      moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      pts.set(e.pointerId, p);
      cv.style.cursor = 'grabbing';
    };
    const up = (e: PointerEvent) => {
      const p = local(e);
      const was = pts.size;
      pts.delete(e.pointerId);
      if (was === 1 && moved < 6) {
        const hh = pick(p.x, p.y);
        if (hh) onSelectRef.current(hh.id);
      }
      cv.style.cursor = 'grab';
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = cam.current.to;
      c.zoom = clamp(c.zoom * Math.exp(-e.deltaY * 0.0015), ZMIN, ZMAX);
      if (reducedMotion()) cam.current.cur = { ...c };
      kick();
    };
    const leave = () => setHover(null);
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', leave);
    cv.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up);
      cv.removeEventListener('pointerleave', leave);
      cv.removeEventListener('wheel', wheel);
    };
  }, []);
  const zoomBy = (f: number) => {
    cam.current.to.zoom = clamp(cam.current.to.zoom * f, ZMIN, ZMAX);
    if (reducedMotion()) cam.current.cur = { ...cam.current.to };
    kick();
  };
  const recenter = () => {
    cam.current.to = home(pos);
    if (reducedMotion()) cam.current.cur = { ...cam.current.to };
    kick();
  };
  const hoverAgent = hover ? AGENT[hover.id] : null;
  const hoverState = hover ? states[hover.id] : undefined;

  return (
    <div className="tbg">
      <canvas ref={ref} className="tbg__canvas" role="img" aria-label="Galaxia de agentes del Test Builder. Elegí un agente en la lista de abajo o tocando su estrella." />
      {hover && hoverAgent && (
        <div className="tbg__tip" style={{ left: hover.x, top: hover.y }}>
          <strong>{hoverAgent.name}</strong>
          <span>{hoverState?.status === 'esperando' && hoverState.waiting ? `Te espera: ${hoverState.waiting}` : hoverAgent.tagline}</span>
        </div>
      )}
      <div className="tbg__controls">
        <button type="button" onClick={() => zoomBy(1.35)} aria-label="Acercar">+</button>
        <button type="button" onClick={() => zoomBy(1 / 1.35)} aria-label="Alejar">−</button>
        <button type="button" onClick={recenter} aria-label="Ver toda la galaxia" title="Ver toda la galaxia">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
        </button>
      </div>
      <p className="tbg__hint">Arrastrá para moverte · rueda o pellizco para el zoom · tocá una estrella</p>
    </div>
  );
}
