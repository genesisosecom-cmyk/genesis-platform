import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMinutes, moduleDuration, type Module } from '../data/content';
import { animate, fitCanvas, glowSprite, proj, reducedMotion, rot, seeded, type V3 } from './canvas';

const TAU = Math.PI * 2;
const pad = (n: number) => String(n).padStart(2, '0');
const ARMS = 3;
const armAngle = (arm: number, r: number) => (arm / ARMS) * TAU + r * 2.4;
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

type Cam = { lx: number; ly: number; lz: number; yaw: number; pitch: number; zoom: number };
type Hit = { kind: 'module' | 'lesson'; mod: number; les?: number; x: number; y: number; r: number };

/**
 * El programa como una galaxia: el orbe de Genesis en el centro y los módulos sobre un brazo
 * de la espiral, del centro hacia afuera. Se recorre solo con las flechas: la cámara viaja
 * de un módulo al siguiente y muestra sus clases orbitando.
 */
export default function ProgramMap({
  modules,
  isCompleted,
  current,
  focus,
  onFocus,
  bleedFrom,
}: {
  modules: Module[];
  isCompleted: (m: string, l: string) => boolean;
  current?: { moduleId: string; lessonId: string };
  focus?: string | null;
  onFocus?: (moduleId: string | null) => void;
  /** Elemento de arriba (encabezado y pills) detrás del cual la galaxia sigue viéndose. */
  bleedFrom?: React.RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Cuánto sube el lienzo por encima de la caja de la galaxia, para no cortarse debajo de las pills.
  const [bleed, setBleed] = useState(0);
  const [boxH, setBoxH] = useState(0);
  const bleedRef = useRef(0);
  bleedRef.current = bleed;
  const navigate = useNavigate();
  const index = modules.findIndex((m) => m.id === focus); // -1: la galaxia entera
  const [hover, setHover] = useState<{ label: string; sub: string; x: number; y: number; to: string } | null>(null);
  const hits = useRef<Hit[]>([]);
  const cam = useRef<{ cur: Cam; from: Cam; to: Cam; start: number }>(null as never);

  // Estrellas y posición de cada módulo (fijas).
  const galaxy = useMemo(() => {
    const rnd = seeded('genesis-galaxy');
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const stars: (V3 & { c: number; s: number; ph: number })[] = [];
    for (let i = 0; i < 2600; i++) {
      const arm = i % ARMS, r = 0.12 + Math.pow(rnd(), 0.75) * 2.3;
      const a = armAngle(arm, r) + gauss() * (0.42 / (r + 0.4));
      const rr = r + gauss() * 0.08;
      stars.push({ x: Math.sin(a) * rr, y: gauss() * 0.07 * (1.4 - r / 2.5), z: -Math.cos(a) * rr, c: r, s: 0.5 + rnd() * 1.3, ph: rnd() * TAU });
    }
    for (let i = 0; i < 600; i++) {
      const a = rnd() * TAU, r = Math.abs(gauss()) * 0.32;
      stars.push({ x: Math.sin(a) * r, y: gauss() * 0.08, z: -Math.cos(a) * r, c: r * 0.5, s: 0.5 + rnd() * 1.2, ph: rnd() * TAU });
    }
    const M = Math.max(1, modules.length);
    const mods = modules.map((_, i) => {
      const r = 0.5 + (M > 1 ? (i / (M - 1)) * 1.55 : 0.6);
      const a = armAngle(0, r);
      return { x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r, a };
    });
    return { stars, mods };
  }, [modules]);

  const target = (i: number): Cam => {
    if (i < 0 || !galaxy.mods[i]) return { lx: 0, ly: 0, lz: 0, yaw: 0.35, pitch: 0.95, zoom: 1 };
    const m = galaxy.mods[i];
    return { lx: m.x, ly: m.y, lz: m.z, yaw: m.a + 0.35, pitch: 0.42, zoom: typeof window !== 'undefined' && window.innerWidth < 600 ? 6.4 : 4.2 };
  };

  if (!cam.current) {
    const c = target(-1);
    cam.current = { cur: c, from: c, to: c, start: 0 };
  }

  // Cada vez que cambia el módulo elegido, la cámara viaja hasta él.
  useEffect(() => {
    const c = cam.current;
    c.from = { ...c.cur };
    c.to = target(index);
    // Camino más corto en el giro
    let d = ((c.to.yaw - c.from.yaw) % TAU + TAU * 1.5) % TAU - Math.PI;
    c.to.yaw = c.from.yaw + d;
    c.start = reducedMotion() ? -1e9 : performance.now();
  }, [index, galaxy]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const top = bleedFrom?.current, el = box.current;
    if (!top || !el) return;
    const measure = () => {
      setBleed(Math.max(0, Math.min(460, Math.round(el.getBoundingClientRect().top - top.getBoundingClientRect().top))));
      setBoxH(el.clientHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(top);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bleedFrom]);

  useEffect(() => {
    const cv = ref.current!;
    const sp = glowSprite();
    const DUR = 2200;
    return animate(cv, (t) => {
      const c = cam.current;
      const k = Math.min(1, Math.max(0, (t - c.start) / DUR));
      const e = ease(k);
      const L = (a: number, b: number) => a + (b - a) * e;
      // Vuelo: se aleja a mitad de camino y vuelve a acercarse, como un viaje por el mapa.
      const zoom = Math.exp(L(Math.log(c.from.zoom), Math.log(c.to.zoom))) * (1 - 0.5 * Math.sin(Math.PI * e) * (c.from.zoom > 2 && c.to.zoom > 2 ? 1 : 0.3));
      c.cur = { lx: L(c.from.lx, c.to.lx), ly: L(c.from.ly, c.to.ly), lz: L(c.from.lz, c.to.lz), yaw: L(c.from.yaw, c.to.yaw), pitch: L(c.from.pitch, c.to.pitch) + 0.25 * Math.sin(Math.PI * e), zoom };
      const idle = k >= 1 ? (index < 0 ? t * 0.00002 : Math.sin(t * 0.00025) * 0.12) : 0;
      const yaw = c.cur.yaw + idle, pitch = c.cur.pitch;

      const { ctx, w, h: full } = fitCanvas(cv);
      if (!w || !full) return;
      ctx.clearRect(0, 0, w, full);
      // El dibujo se centra en la caja de la galaxia; lo que sube por detrás de las pills es extra.
      const ext = Math.min(bleedRef.current, full);
      const h = full - ext;
      const base = Math.min(w, h * 1.7) * 0.2;
      const cx = w / 2, cy = ext + h * 0.46;
      const P = (p: V3) => {
        const r = rot({ x: (p.x - c.cur.lx) * zoom, y: (p.y - c.cur.ly) * zoom, z: (p.z - c.cur.lz) * zoom }, yaw, pitch);
        return r.z < -3 ? null : proj(r, cx, cy, base, 3.4);
      };
      // Núcleo
      const core = P({ x: 0, y: 0, z: 0 });
      ctx.globalCompositeOperation = 'lighter';
      if (core) {
        const s = base * 0.9 * core.s * Math.min(zoom, 3);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(sp, core.x - s, core.y - s, s * 2, s * 2);
      }
      // Estrellas
      for (const st of galaxy.stars) {
        const q = P(st);
        if (!q || q.x < -20 || q.x > w + 20 || q.y < -20 || q.y > full + 20) continue;
        const tw = 0.65 + 0.35 * Math.sin(t * 0.0015 + st.ph);
        ctx.globalAlpha = Math.min(1, (0.25 + 0.75 * Math.max(0, 1 - st.c / 2.6)) * tw * Math.min(1.2, q.s));
        ctx.fillStyle = st.c < 0.35 ? '#fff1de' : st.c < 1.1 ? '#ffb27a' : '#ff7a2e';
        const s = st.s * Math.min(3, q.s);
        ctx.fillRect(q.x, q.y, s, s);
      }
      // El orbe de Genesis en el centro
      if (core) {
        const r = Math.max(6, Math.min(base * 0.06 * core.s * Math.min(zoom, 2), 46));
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ff6a1a';
        ctx.lineWidth = Math.max(1.5, r * 0.26);
        ctx.shadowColor = 'rgba(255,106,26,0.9)';
        ctx.shadowBlur = 16;
        ctx.beginPath(); ctx.arc(core.x, core.y, r, 0, TAU); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalCompositeOperation = 'lighter';
        const a = t * 0.0012;
        ctx.drawImage(sp, core.x + Math.cos(a) * r - 7, core.y + Math.sin(a) * r - 7, 14, 14);
      }
      // Ruta del recorrido entre módulos
      ctx.globalCompositeOperation = 'source-over';
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,170,110,0.35)';
      ctx.beginPath();
      galaxy.mods.forEach((m, i) => {
        const q = P(m);
        if (!q) return;
        i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      // Módulos y sus clases
      const H: Hit[] = [];
      const near = Math.min(1, Math.max(0, (zoom - 2.2) / 1.6));
      ctx.font = `500 ${w < 500 ? 10 : 11}px Geist, "DM Sans", system-ui, sans-serif`;
      const taken: { x: number; y: number; w: number; h: number }[] = [];
      modules.forEach((m, i) => {
        const mp = galaxy.mods[i];
        const q = P(mp);
        if (!q) return;
        const sel = i === index;
        const done = m.lessons.length > 0 && m.lessons.every((l) => isCompleted(m.id, l.id));
        const isNow = current?.moduleId === m.id;
        // Clases orbitando
        const Lc = m.lessons.length;
        // Disco tipo girasol en el plano de la galaxia: los puntos quedan parejos con 5 o con 30 clases.
        const discR = 0.05 + Math.min(0.17, Math.sqrt(Lc) * 0.032);
        const spin = t * 0.00005;
        m.lessons.forEach((l, li) => {
          const ring = discR * (0.28 + 0.72 * Math.sqrt((li + 0.5) / Math.max(1, Lc)));
          const a = li * 2.39996 + spin;
          const lp = { x: mp.x + Math.cos(a) * ring, y: mp.y, z: mp.z + Math.sin(a) * ring };
          const lq = P(lp);
          if (!lq) return;
          const ld = isCompleted(m.id, l.id), ln = current?.moduleId === m.id && current.lessonId === l.id;
          const s = (sel ? 7 : 4) * Math.min(2.4, lq.s);
          ctx.globalCompositeOperation = ld ? 'source-over' : 'lighter';
          if (ld) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#7fdcaa';
            ctx.shadowColor = 'rgba(127,220,170,0.8)';
            ctx.shadowBlur = 8;
            ctx.beginPath(); ctx.arc(lq.x, lq.y, Math.max(1.6, s * 0.38), 0, TAU); ctx.fill();
            ctx.shadowBlur = 0;
          } else {
            ctx.globalAlpha = ln ? 1 : 0.7;
            ctx.drawImage(sp, lq.x - s, lq.y - s, s * 2, s * 2);
          }
          if (ln) {
            const kk = (t * 0.0006) % 1;
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1 - kk;
            ctx.strokeStyle = 'rgba(255,106,26,0.9)';
            ctx.beginPath(); ctx.arc(lq.x, lq.y, 5 + kk * 18, 0, TAU); ctx.stroke();
          }
          if (sel && near > 0) {
            // Solo el número, y solo si no pisa a otro. El nombre sale al pasar el mouse y en la lista de abajo.
            const tx = lq.x, ty = lq.y - Math.max(9, s * 0.6) - 3;
            const box = { x: tx - 11, y: ty - 10, w: 22, h: 13 };
            if (!taken.some((r) => box.x < r.x + r.w && r.x < box.x + box.w && box.y < r.y + r.h && r.y < box.y + box.h)) {
              taken.push(box);
              ctx.globalCompositeOperation = 'source-over';
              ctx.globalAlpha = near * 0.9;
              ctx.textAlign = 'center';
              ctx.fillStyle = ld ? '#7fdcaa' : ln ? '#ff8a45' : 'rgba(243,236,230,0.75)';
              ctx.fillText(pad(li + 1), tx, ty);
            }
          }
          H.push({ kind: 'lesson', mod: i, les: li, x: lq.x, y: lq.y, r: Math.max(9, s) });
        });
        // La estrella del módulo
        ctx.globalCompositeOperation = 'lighter';
        const s = (sel ? 34 : 13) * Math.min(2.2, q.s) * (isNow && !sel ? 1 + 0.2 * Math.sin(t * 0.004) : 1);
        ctx.globalAlpha = 1;
        ctx.drawImage(sp, q.x - s, q.y - s, s * 2, s * 2);
        if (done) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = 'rgba(127,220,170,0.8)';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(q.x, q.y, s * 0.55, 0, TAU); ctx.stroke();
        }
        if (!sel) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 0.9;
          ctx.textAlign = 'center';
          ctx.fillStyle = isNow ? '#ff8a45' : done ? '#7fdcaa' : '#f3ece6';
          ctx.fillText(pad(m.number), q.x, q.y - s * 0.7 - 6);
        }
        H.push({ kind: 'module', mod: i, x: q.x, y: q.y, r: Math.max(12, s * 0.6) });
      });
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      hits.current = H.reverse();
    });
  }, [galaxy, modules, isCompleted, current?.moduleId, current?.lessonId, index]);

  const go = (d: number) => {
    const n = modules.length;
    if (!n) return;
    // Recorre: galaxia → módulo 1 → … → último → galaxia
    const next = index + d < -1 ? n - 1 : index + d >= n ? -1 : index + d;
    onFocus?.(next < 0 ? null : modules[next].id);
  };

  const pick = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    return hits.current.find((h) => Math.hypot(h.x - x, h.y - y) < h.r);
  };
  const hitInfo = (hh: Hit) => {
    const m = modules[hh.mod];
    if (hh.kind === 'module') return { label: m.title, sub: `Módulo ${pad(m.number)}`, to: `/modulos/${m.id}` };
    const l = m.lessons[hh.les!];
    return { label: l.title, sub: `Clase ${hh.les! + 1} · Módulo ${pad(m.number)}`, to: `/modulos/${m.id}/${l.id}` };
  };

  const sel = index >= 0 ? modules[index] : null;
  const total = modules.reduce((a, m) => a + m.lessons.length, 0);

  return (
    <div
      ref={box}
      className="galaxy"
      style={bleed ? ({ '--bleed': `${bleed}px`, '--gx-box': `${boxH}px` } as React.CSSProperties) : undefined}
      tabIndex={0}
      aria-label="Galaxia del programa. Usá las flechas para recorrer los módulos."
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      }}
    >
      <canvas
        ref={ref}
        className={`galaxy__canvas${hover ? ' is-link' : ''}`}
        aria-hidden="true"
        onPointerMove={(e) => {
          const hh = pick(e);
          setHover(hh ? { ...hitInfo(hh), x: hh.x, y: hh.y - bleed } : null);
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const hh = pick(e);
          if (hh?.kind === 'lesson') navigate(hitInfo(hh).to);
        }}
      />
      {hover && (
        <div className="pmap__tip" style={{ left: hover.x, top: hover.y }}>
          <span className="pmap__tip-sub">{hover.sub}</span>
          <span className="pmap__tip-title">{hover.label}</span>
        </div>
      )}

      <div className="galaxy__hud">
        <button type="button" className="galaxy__arrow" onClick={() => go(-1)} aria-label="Anterior">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <div className="galaxy__card" aria-live="polite">
          {sel ? (
            <>
              <span className="galaxy__kicker">Módulo {pad(sel.number)} · {sel.lessons.length} clases · {formatMinutes(moduleDuration(sel))}</span>
              <span className="galaxy__title">{sel.title}</span>
              <Link to={`/modulos/${sel.id}`} className="galaxy__enter">Entrar al módulo</Link>
            </>
          ) : (
            <>
              <span className="galaxy__kicker">{modules.length} módulos · {total} clases</span>
              <span className="galaxy__title">La galaxia del programa</span>
              <button type="button" className="galaxy__enter" onClick={() => go(1)}>Empezar el recorrido</button>
            </>
          )}
        </div>
        <button type="button" className="galaxy__arrow" onClick={() => go(1)} aria-label="Siguiente">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </button>
      </div>
      <div className="galaxy__dots" aria-hidden="true">
        <i className={index < 0 ? 'is-on' : ''} />
        {modules.map((m, i) => <i key={m.id} className={i === index ? 'is-on' : ''} />)}
      </div>
    </div>
  );
}
