import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, fitCanvas, reducedMotion } from '../brand/canvas';
import { AGENT, PATH, type AgentId } from './agents';
import { PITCH, YAW, ZMAX, ZMIN, clamp, createGalaxyScene, faseDe, homeCam, type CamState, type Fase, type Hit, type StarState } from './galaxyScene';

export type { StarState };
const FASE: Record<Fase, string> = { hecho: 'Hecho', curso: 'En curso', frenado: 'Frenado', pendiente: 'Por hacer' };
export type ConfigItem = { label: string; done: boolean };

/**
 * Los agentes del Test Builder como una galaxia: Genesis AI en el núcleo y los 13 pasos en una
 * vuelta de la espiral, cada uno con su nombre. Configuración queda arriba a la izquierda, con sus
 * tutoriales. Se mueve arrastrando, con la rueda o pellizcando, y con los botones de zoom.
 * El dibujo y sus animaciones están en galaxyScene.ts.
 */
export default function AgentGalaxy({
  states,
  selected,
  onSelect,
  config,
  inset = 0,
  head = { top: 0, bottom: 0, right: 0 },
  working = {},
}: {
  /** Los agentes que están trabajando ahora (aunque su chat no esté abierto). */
  working?: Partial<Record<AgentId, string>>;
  states: Partial<Record<AgentId, StarState>>;
  selected: AgentId | null;
  onSelect: (id: AgentId) => void;
  config: ConfigItem[];
  /** Píxeles de la derecha que tapa el chat flotante: la galaxia se acomoda de a poco en lo que queda. */
  inset?: number;
  /** Caja del encabezado de la página (título, avance y selector), en píxeles de la ventana: la galaxia no la pisa. */
  head?: { top: number; bottom: number; right: number };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = useMemo(createGalaxyScene, []);
  const hits = useRef<Hit[]>([]);
  const statesRef = useRef(states);
  statesRef.current = states;
  const selRef = useRef(selected);
  selRef.current = selected;
  const workRef = useRef(working);
  workRef.current = working;
  const [hover, setHover] = useState<{ id: AgentId; x: number; y: number } | null>(null);
  const hoverRef = useRef<AgentId | null>(null);
  hoverRef.current = hover?.id ?? null;
  const cam = useRef<CamState>(null as never);
  if (!cam.current) cam.current = { cur: homeCam(), to: homeCam(), vel: { x: 0, z: 0 } };
  const scaleRef = useRef(1);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  // La caja del encabezado, pasada a píxeles del lienzo. Se mide en el mismo momento que el
  // encabezado (en pantalla angosta la galaxia va debajo y no hay nada que esquivar).
  const headRef = useRef({ top: 0, bottom: 0, right: 0, railRight: 0, railBottom: 0 });
  const cfgRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const on = () => {
      const b = cv.getBoundingClientRect();
      // La tarjeta de Configuración y los controles quedan a la izquierda: también se esquivan.
      const c = cfgRef.current?.getBoundingClientRect();
      const rail = c && c.width > 0 ? { railRight: Math.max(0, c.right - b.left), railBottom: Math.max(0, c.bottom - b.top) } : { railRight: 0, railBottom: 0 };
      headRef.current = { top: Math.max(0, head.top - b.top), bottom: Math.max(0, head.bottom - b.top), right: Math.max(0, head.right - b.left), ...rail };
      kick();
    };
    on();
    // La tarjeta entra animada: se vuelve a medir cuando terminó.
    const later = setTimeout(on, 1800);
    window.addEventListener('resize', on);
    return () => { clearTimeout(later); window.removeEventListener('resize', on); };
  }, [head.top, head.bottom, head.right, config.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Con movimiento reducido el lienzo no se anima: se vuelve a dibujar a mano después de cada cambio.
  const paintRef = useRef<((t: number) => void) | null>(null);
  const kick = () => { if (reducedMotion() && paintRef.current) requestAnimationFrame((t) => paintRef.current?.(t)); };
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Dibujo
  useEffect(() => {
    const cv = ref.current!;
    const paint = (t: number) => {
      const { ctx, w, h } = fitCanvas(cv);
      if (!w || !h) return;
      const r = scene.paint(ctx, w, h, t, cam.current, {
        states: statesRef.current,
        selected: selRef.current,
        hover: hoverRef.current,
        inset: insetRef.current,
        head: headRef.current,
        working: workRef.current,
        still: reducedMotion(),
      });
      hits.current = r.hits;
      scaleRef.current = r.scale;
    };
    paintRef.current = paint;
    return animate(cv, paint);
  }, [scene]);

  // Cambió el estado de las estrellas o la selección: con movimiento reducido, se redibuja.
  useEffect(() => { kick(); }, [states, selected, hover, inset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Interacción: arrastrar, rueda, pellizco y toque
  useEffect(() => {
    const cv = ref.current!;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch0 = 0, zoom0 = 1;
    // Velocidad del arrastre (unidades de la galaxia por ms), para que siga un poco al soltar.
    let fling = { x: 0, z: 0, t: 0 };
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
      return { wx, wz };
    };
    const down = (e: PointerEvent) => {
      cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, local(e));
      moved = 0;
      cam.current.vel = { x: 0, z: 0 };
      fling = { x: 0, z: 0, t: performance.now() };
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
      const d = pan(p.x - prev.x, p.y - prev.y);
      const now = performance.now(), dtm = Math.max(8, now - fling.t);
      fling = { x: fling.x * 0.4 + (-d.wx / dtm) * 0.6, z: fling.z * 0.4 + (-d.wz / dtm) * 0.6, t: now };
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
        if (hh) {
          // Tocar una estrella: la cámara viaja suave hacia ella, sin perder de vista el resto.
          const sp = scene.pos.get(hh.id);
          if (sp) {
            const to = cam.current.to;
            to.lx = sp.x * 0.3;
            to.lz = sp.z * 0.3;
            to.zoom = clamp(Math.max(to.zoom, 1.08), ZMIN, ZMAX);
            if (reducedMotion()) cam.current.cur = { ...to };
            kick();
          }
          onSelectRef.current(hh.id);
        }
      } else if (was === 1 && performance.now() - fling.t < 60 && !reducedMotion()) {
        const lim = 0.004;
        cam.current.vel = { x: clamp(fling.x, -lim, lim), z: clamp(fling.z, -lim, lim) };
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
  }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoomBy = (f: number) => {
    cam.current.to.zoom = clamp(cam.current.to.zoom * f, ZMIN, ZMAX);
    if (reducedMotion()) cam.current.cur = { ...cam.current.to };
    kick();
  };
  const recenter = () => {
    cam.current.to = homeCam();
    cam.current.vel = { x: 0, z: 0 };
    if (reducedMotion()) cam.current.cur = { ...cam.current.to };
    kick();
  };
  const hoverAgent = hover ? AGENT[hover.id] : null;
  const hoverState = hover ? states[hover.id] : undefined;
  const actual = PATH.find((a) => states[a.id]?.status !== 'listo')?.id;
  const hoverFase: Fase | null = hover ? faseDe(hoverState?.status, hover.id === actual, Boolean(working[hover.id])) : null;
  const cfgSel = selected === 'configuracion';

  return (
    <div className="tbg">
      <canvas ref={ref} className="tbg__canvas" role="img" aria-label="Galaxia de agentes del Test Builder. Elegí un agente tocando su estrella o en la lista de abajo." />
      <button ref={cfgRef} type="button" className={`tbg__cfg${cfgSel ? ' is-sel' : ''}`} onClick={() => onSelect('configuracion')} aria-label="Configuración: lo conectado">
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
          <span className="tbg__tip-top">
            <strong>{hoverAgent.name}</strong>
            {hoverFase && <em className={`tbg__fase is-${hoverFase}`}>{working[hover.id] ? 'Trabajando ahora' : FASE[hoverFase]}</em>}
          </span>
          {hoverFase === 'frenado' && hoverState?.waiting ? (
            <span className="tbg__motivo">Te espera: {hoverState.waiting}</span>
          ) : working[hover.id] ? (
            <span>{working[hover.id]}</span>
          ) : (
            <span>{hoverAgent.tagline}</span>
          )}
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
        <span><i className="is-stop" />Frenado</span>
        <span><i />Por hacer</span>
      </p>
    </div>
  );
}
