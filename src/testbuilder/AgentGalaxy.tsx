import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, fitCanvas, reducedMotion, seeded, type V3 } from '../brand/canvas';
import { AGENT, PATH, type AgentId } from './agents';
import type { StepStatus } from './api';

const TAU = Math.PI * 2;
const ARMS = 3;
const pad = (n: number) => String(n).padStart(2, '0');
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ZMIN = 0.75, ZMAX = 5;
const YAW = 0.3, PITCH = 0.62;

type Cam = { lx: number; lz: number; zoom: number };
type Hit = { id: AgentId; x: number; y: number; r: number };
export type StarState = { status: StepStatus; waiting?: string };
export type ConfigItem = { label: string; done: boolean };

/** Nombre corto de cada estrella en la galaxia. */
const SHORT: Partial<Record<AgentId, string>> = { buscador: 'Buscador', cotizacion: 'Cotización', creativos: 'Creativos · Fábrica' };

// Colores del brillo: hecho (verde), en curso (naranja) y por hacer (tenue).
const OR = ['rgba(255,226,190,1)', 'rgba(255,150,70,.9)', 'rgba(240,100,31,.25)'];
const GR = ['rgba(225,255,235,1)', 'rgba(127,220,170,.85)', 'rgba(127,220,170,.2)'];
const DIM = ['rgba(255,240,225,.9)', 'rgba(255,190,140,.5)', 'rgba(240,120,50,.12)'];

/** Dónde vive cada agente: el camino da una vuelta alrededor del núcleo (Genesis AI). */
function layout() {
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

const home = (): Cam => ({ lx: 0, lz: 0, zoom: 1 });

/**
 * Los agentes del Test Builder como una galaxia: Genesis AI en el núcleo y los 13 pasos en una
 * vuelta de la espiral, cada uno con su nombre. Configuración queda arriba a la izquierda, con sus
 * tutoriales. Se mueve arrastrando, con la rueda o pellizcando, y con los botones de zoom.
 */
export default function AgentGalaxy({
  states,
  selected,
  onSelect,
  config,
  inset = 0,
  top = 0,
}: {
  states: Partial<Record<AgentId, StarState>>;
  selected: AgentId | null;
  onSelect: (id: AgentId) => void;
  config: ConfigItem[];
  /** Píxeles de la derecha que tapa el chat flotante: la galaxia se acomoda de a poco en lo que queda. */
  inset?: number;
  /** Píxeles de arriba que ocupa el encabezado de la página: la galaxia se centra un poco más abajo. */
  top?: number;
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
  if (!cam.current) cam.current = { cur: home(), to: home() };
  const scaleRef = useRef(1);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const topRef = useRef(top);
  topRef.current = top;
  const insCur = useRef(inset);
  // Con movimiento reducido el lienzo no se anima: se vuelve a dibujar a mano después de cada cambio.
  const paintRef = useRef<((t: number) => void) | null>(null);
  const kick = () => { if (reducedMotion() && paintRef.current) requestAnimationFrame((t) => paintRef.current?.(t)); };
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const stars = useMemo(() => {
    const rnd = seeded('genesis-test-builder');
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const out: (V3 & { c: number; s: number; ph: number })[] = [];
    for (let i = 0; i < 3400; i++) {
      const arm = i % ARMS, r = 0.12 + Math.pow(rnd(), 0.75) * 1.25;
      const a = (arm / ARMS) * TAU + r * 2.6 + gauss() * (0.4 / (r + 0.4));
      out.push({ x: Math.sin(a) * r, y: gauss() * 0.04, z: -Math.cos(a) * r, c: r, s: 0.6 + rnd() * 1.3, ph: rnd() * TAU });
    }
    return out;
  }, []);

  // Dibujo
  useEffect(() => {
    const cv = ref.current!;
    const paint = (t: number) => {
      const c = cam.current;
      const k = reducedMotion() ? 1 : 0.12;
      c.cur = { lx: c.cur.lx + (c.to.lx - c.cur.lx) * k, lz: c.cur.lz + (c.to.lz - c.cur.lz) * k, zoom: c.cur.zoom * Math.pow(c.to.zoom / c.cur.zoom, k) };
      const { lx, lz, zoom } = c.cur;
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      insCur.current += (insetRef.current - insCur.current) * k;
      if (Math.abs(insetRef.current - insCur.current) < 0.5) insCur.current = insetRef.current;
      const free = Math.max(w * 0.4, w - insCur.current);
      // El encabezado tapa la parte de arriba: la galaxia usa la mitad de ese alto, el resto lo comparte.
      const topOff = Math.min(topRef.current * 0.55, h * 0.4);
      const avail = h - topOff;
      const base = Math.min(w * 0.42, avail * 0.66, free * 0.42);
      scaleRef.current = base * zoom;
      const cx = free / 2, cy = topOff + avail / 2;
      // Vista inclinada (sin perspectiva), como en el diseño.
      const cyw = Math.cos(YAW), syw = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
      const P = (p: V3) => {
        const x = (p.x - lx) * zoom, y = p.y * zoom, z = (p.z - lz) * zoom;
        const x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw;
        const y2 = y * cp - z1 * sp;
        return { x: cx + x1 * base, y: cy - y2 * base * 1.05, s: 1 };
      };
      const glow = (x: number, y: number, R: number, a: number, col: string[]) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, col[0]); g.addColorStop(0.22, col[1]); g.addColorStop(0.55, col[2]); g.addColorStop(1, 'rgba(240,100,31,0)');
        ctx.globalAlpha = a;
        ctx.fillStyle = g;
        ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
      };

      // Núcleo y brazos
      ctx.globalCompositeOperation = 'lighter';
      const core = P({ x: 0, y: 0, z: 0 });
      if (core) glow(core.x, core.y, base * 0.9 * zoom, 0.45, OR);
      for (const st of stars) {
        const q = P(st);
        if (!q || q.x < -10 || q.x > w + 10 || q.y < -10 || q.y > h + 10) continue;
        const tw = 0.7 + 0.3 * Math.sin(t * 0.0015 + st.ph);
        ctx.globalAlpha = (0.2 + 0.7 * Math.max(0, 1 - st.c / 1.4)) * tw;
        ctx.fillStyle = st.c < 0.3 ? '#fff1de' : st.c < 0.8 ? '#ffb27a' : '#ff7a2e';
        const s = st.s * Math.min(2.2, Math.sqrt(zoom));
        ctx.fillRect(q.x, q.y, s, s);
      }

      // El camino entre los pasos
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
      ctx.setLineDash([]);

      // Las estrellas de los agentes, con su nombre arriba
      const H: Hit[] = [];
      const fs = w < 520 ? 11 : 12;
      PATH.forEach((a, i) => {
        const q = P(pos.get(a.id)!);
        if (!q || q.x < -60 || q.x > w + 60 || q.y < -60 || q.y > h + 60) return;
        const st = statesRef.current[a.id]?.status ?? 'sin_empezar';
        const sel = selRef.current === a.id, hov = hoverRef.current === a.id;
        const done = st === 'listo', busy = st === 'trabajando' || st === 'esperando';
        const pulse = st === 'trabajando' ? 0.5 + 0.5 * Math.sin(t * 0.006) : 0;
        const z = clamp(Math.sqrt(zoom), 1, 1.6);
        ctx.globalCompositeOperation = 'lighter';
        glow(q.x, q.y, (sel ? 38 : done ? 18 : busy ? 22 : hov ? 19 : 15) * z, busy ? 0.8 + pulse * 0.2 : 1, done ? GR : sel || busy ? OR : DIM);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        if (sel) {
          ctx.strokeStyle = 'rgba(255,106,26,.9)';
          ctx.lineWidth = 2;
          ctx.shadowColor = 'rgba(255,106,26,.9)';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 20 * z, 0, TAU);
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
        if (done) {
          ctx.strokeStyle = 'rgba(127,220,170,.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 11 * z, 0, TAU);
          ctx.stroke();
        }
        if (st === 'esperando') {
          ctx.strokeStyle = 'rgba(255,210,122,.8)';
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.arc(q.x, q.y, 14 * z, t * 0.001, t * 0.001 + TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // Nombre en una pastilla
        const label = `${pad(i + 1)}  ${SHORT[a.id] ?? a.name}`;
        ctx.font = `500 ${fs}px Geist, "DM Sans", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        const ty = q.y - (sel ? 30 : 20) * z;
        const tw = ctx.measureText(label).width + 18;
        ctx.fillStyle = 'rgba(14,10,8,.72)';
        ctx.strokeStyle = sel ? 'rgba(255,106,26,.8)' : hov ? 'rgba(255,170,110,.45)' : 'rgba(255,255,255,.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(q.x - tw / 2, ty - 15, tw, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = sel ? '#ff8a45' : done ? '#7fdcaa' : '#f3ece6';
        ctx.fillText(label, q.x, ty);
        H.push({ id: a.id, x: q.x, y: q.y, r: 22 * z });
        H.push({ id: a.id, x: q.x, y: ty - 4, r: Math.max(14, tw / 2) });
      });
      // Genesis AI en el núcleo
      if (core) {
        ctx.font = `500 11px Geist, "DM Sans", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = selRef.current === 'genesis' || hoverRef.current === 'genesis' ? '#fff1de' : 'rgba(255,226,190,.85)';
        ctx.fillText('Genesis AI', core.x, core.y + 4);
        H.push({ id: 'genesis', x: core.x, y: core.y, r: 34 });
      }
      hits.current = H;
    };
    paintRef.current = paint;
    return animate(cv, paint);
  }, [pos, stars]);

  // Cambió el estado de las estrellas o la selección: con movimiento reducido, se redibuja.
  useEffect(() => { kick(); }, [states, selected, hover, inset, top]); // eslint-disable-line react-hooks/exhaustive-deps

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
      // Pantalla → plano de la galaxia: se deshace la inclinación y el giro, así lo que está bajo el
      // dedo sigue al dedo.
      const S = scaleRef.current || 1;
      const x1 = dx / S, z1 = dy / (S * 1.05 * Math.sin(PITCH));
      const c = Math.cos(YAW), sn = Math.sin(YAW);
      const wx = x1 * c - z1 * sn, wz = x1 * sn + z1 * c;
      const to = cam.current.to;
      to.lx = clamp(to.lx - wx, -1.6, 1.6);
      to.lz = clamp(to.lz - wz, -1.6, 1.6);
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
    cam.current.to = home();
    if (reducedMotion()) cam.current.cur = { ...cam.current.to };
    kick();
  };
  const hoverAgent = hover ? AGENT[hover.id] : null;
  const hoverState = hover ? states[hover.id] : undefined;
  const cfgSel = selected === 'configuracion';

  return (
    <div className="tbg">
      <canvas ref={ref} className="tbg__canvas" role="img" aria-label="Galaxia de agentes del Test Builder. Elegí un agente tocando su estrella o en la lista de abajo." />
      <button type="button" className={`tbg__cfg${cfgSel ? ' is-sel' : ''}`} onClick={() => onSelect('configuracion')} aria-label="Configuración: lo conectado">
        <span className="tbg__cfgstar" aria-hidden="true" />
        <span className="tbg__cfgcard">
          <span className="tbg__cfgtitle">⚙ Configuración · lo conectado</span>
          {[...config.filter((c) => !c.done), ...config.filter((c) => c.done)].slice(0, 4).map((c) => (
            <span key={c.label} className={`tbg__cfgrow${c.done ? ' is-ok' : ''}`}><i>{c.done ? '✓' : '○'}</i>{c.label}</span>
          ))}
          {config.length > 4 && <span className="tbg__cfgmore">{config.filter((c) => c.done).length} de {config.length} listos · ver todo</span>}
        </span>
      </button>
      {hover && hoverAgent && hover.id !== 'genesis' && (
        <div className="tbg__tip" style={{ left: hover.x, top: hover.y }}>
          <strong>{hoverAgent.name}</strong>
          <span>{hoverState?.status === 'esperando' && hoverState.waiting ? `Te espera: ${hoverState.waiting}` : hoverAgent.tagline}</span>
        </div>
      )}
      <div className="tbg__controls">
        <button type="button" onClick={() => zoomBy(1.3)} aria-label="Acercar">+</button>
        <button type="button" onClick={() => zoomBy(1 / 1.3)} aria-label="Alejar">−</button>
        <button type="button" onClick={recenter} aria-label="Ver toda la galaxia" title="Ver toda la galaxia" className="tbg__fit">⤢</button>
      </div>
      <p className="tbg__hint">Arrastrá para moverte · rueda para hacer zoom</p>
      <p className="tbg__legend" aria-hidden="true">
        <span><i className="is-ok" />Hecho</span>
        <span><i className="is-on" />En curso</span>
        <span><i />Por hacer</span>
      </p>
    </div>
  );
}
