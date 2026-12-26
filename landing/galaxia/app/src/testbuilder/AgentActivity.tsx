import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Actividad, RunStep, StepKind } from './runs';

/**
 * Lo que va haciendo el agente, paso a paso (estructura tomada de Agent Activity de 21st.dev).
 * En vivo: una etiqueta con brillo y la lista que crece, con alto máximo y que baja sola.
 * Al terminar: una línea plegada ("Trabajó 42 s · 6 pasos") que se abre para ver la lista.
 */
export function elapsed(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}

function Icon({ kind, state }: { kind?: StepKind; state: 'done' | 'on' }) {
  if (state === 'on') return <span className="tba__spin" aria-hidden="true" />;
  const p = { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (kind) {
    case 'search':
      return <svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
    case 'read':
      return <svg {...p}><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z" /><path d="M8 7h6" /></svg>;
    case 'save':
      return <svg {...p}><path d="M5 3h11l3 3v15H5z" /><path d="M8 3v5h7M8 21v-7h8v7" /></svg>;
    case 'calc':
      return <svg {...p}><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 7h6M9 12h1M14 12h1M9 16h1M14 16h1" /></svg>;
    case 'think':
      return <svg {...p}><path d="M12 3a6 6 0 0 0-4 10.5V17h8v-3.5A6 6 0 0 0 12 3zM10 21h4" /></svg>;
    default:
      return <svg {...p}><path d="M20 6 9 17l-5-5" /></svg>;
  }
}

function resumen(ms: number, n: number) {
  return `Trabajó ${elapsed(ms)} · ${n} ${n === 1 ? 'paso' : 'pasos'}`;
}

type Item = { label: string; kind?: StepKind; meta?: string; on?: boolean };

function Lista({ items, id, live }: { items: Item[]; id?: string; live?: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (live && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [live, items.length]);
  return (
    <ol className={`tba__list${live ? ' is-live' : ''}`} id={id} ref={ref}>
      {items.map((s, i) => (
        <li key={`${i}-${s.label}`} className={s.on ? 'is-on' : 'is-done'}>
          <span className="tba__ico"><Icon kind={s.kind} state={s.on ? 'on' : 'done'} /></span>
          <span className="tba__label">{s.label}</span>
          {s.meta && <span className="tba__meta">{s.meta}</span>}
        </li>
      ))}
    </ol>
  );
}

/** Mientras el agente trabaja. */
export function AgentActivityLive({ steps, activity, startedAt, writing }: { steps: RunStep[]; activity: string | null; startedAt: number; writing: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const items: Item[] = steps.map((s) => ({ label: s.label, kind: s.kind, meta: s.meta, on: !s.done && !writing }));
  return (
    <div className="tba is-live" role="status" aria-busy="true" aria-live="polite">
      <div className="tba__head">
        <span className="tba__orb" aria-hidden="true" />
        <span className="tba__shine">{writing ? 'Escribiendo la respuesta' : activity ?? 'Pensando'}</span>
        <span className="tba__time">{elapsed(now - startedAt)}</span>
      </div>
      {items.length > 0 && <Lista items={items} live />}
    </div>
  );
}

/** Lo que hizo, plegado arriba de la respuesta. */
export function AgentActivityDone({ actividad }: { actividad: Actividad }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`tba is-done${open ? ' is-open' : ''}`}>
      <button type="button" className="tba__sum" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
        <span>{resumen(actividad.ms, actividad.steps.length)}</span>
        <svg className="tba__chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && <Lista items={actividad.steps} id={id} />}
    </div>
  );
}
