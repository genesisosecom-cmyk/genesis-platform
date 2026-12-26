import { useEffect, useId, useRef, useState } from 'react';
import { elapsed } from '../testbuilder/AgentActivity';
import { Reveal } from '../testbuilder/AgentChat';
import type { Actividad, Fuente, RunStep, StepKind } from '../testbuilder/runs';
import type { ChatLine } from '../testbuilder/useAgentChat';

// ---------- Fuentes: genéricas, sin nombres de documentos, llamadas, alumnos ni marcas ----------

const METODO: Record<string, string> = {
  clase: 'Clases del programa',
  conocimiento: 'Fichas del método',
  skill: 'Guías de trabajo del método',
  criterio: 'Criterios actualizados del equipo',
  aprendizaje: 'Criterios actualizados del equipo',
  fabrica: 'Fábrica de creativos',
  recurso: 'Recursos del programa',
  regla: 'Reglas del método',
};

function fuenteTexto(f: Fuente): { titulo: string; sub: string } {
  if (f.tipo.startsWith('metodo:')) return { titulo: METODO[f.tipo.slice(7)] ?? 'Método Genesis', sub: 'Método Genesis' };
  if (f.tipo === 'web') return { titulo: f.detalle ?? 'Una página web', sub: 'Página web' };
  if (f.tipo === 'biblioteca-meta') return { titulo: 'Biblioteca de anuncios de Meta', sub: 'Anuncios activos' };
  if (f.tipo === 'gethookd') return { titulo: 'Anuncios que ya escalan', sub: 'GetHookd' };
  return { titulo: 'Otra fuente', sub: '' };
}

const totalFuentes = (fs?: Fuente[]) => (fs ?? []).reduce((n, f) => n + (f.n ?? 1), 0);

function Fuentes({ fuentes, id }: { fuentes: Fuente[]; id?: string }) {
  return (
    <div className="gai-src" id={id}>
      <p className="gai-src__head">Fuentes consultadas</p>
      <ul>
        {fuentes.map((f, i) => {
          const t = fuenteTexto(f);
          return (
            <li key={`${f.tipo}-${f.detalle ?? ''}-${i}`}>
              <span className="gai-src__ico" aria-hidden="true">{f.tipo === 'web' ? '↗' : f.tipo.startsWith('metodo:') ? '◆' : '◇'}</span>
              <span className="gai-src__txt"><strong>{t.titulo}</strong><small>{t.sub}</small></span>
              {(f.n ?? 1) > 1 && <span className="gai-src__n">{f.n}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Lo que está haciendo / lo que hizo (solo eventos reales de la app) ----------

function StepIcon({ kind, on }: { kind?: StepKind; on?: boolean }) {
  if (on) return <span className="gai-proc__spin" aria-hidden="true" />;
  const p = { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (kind === 'search') return <svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
  if (kind === 'read') return <svg {...p}><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z" /></svg>;
  return <svg {...p}><path d="M20 6 9 17l-5-5" /></svg>;
}

function Pasos({ steps, live, id }: { steps: { label: string; kind?: StepKind; meta?: string; on?: boolean }[]; live?: boolean; id?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => { if (live && ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [live, steps.length]);
  return (
    <ol className={`gai-proc__list${live ? ' is-live' : ''}`} ref={ref} id={id}>
      {steps.map((s, i) => (
        <li key={`${i}-${s.label}`} className={s.on ? 'is-on' : ''}>
          <span className="gai-proc__ico"><StepIcon kind={s.kind} on={s.on} /></span>
          <span className="gai-proc__label">{s.label}</span>
          {s.meta && <span className="gai-proc__meta">{s.meta}</span>}
        </li>
      ))}
    </ol>
  );
}

export function ProcesoEnVivo({ steps, activity, startedAt, writing }: { steps: RunStep[]; activity: string | null; startedAt: number; writing: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const items = steps.map((s) => ({ label: s.label, kind: s.kind, meta: s.meta, on: !s.done && !writing }));
  return (
    <div className="gai-proc is-live" role="status" aria-live="polite" aria-busy="true">
      <div className="gai-proc__head">
        <span className="gai-proc__pulse" aria-hidden="true" />
        <span className="gai-proc__shine">{writing ? 'Escribiendo la respuesta' : activity ?? 'Pensando'}</span>
        <span className="gai-proc__time">{elapsed(now - startedAt)}</span>
      </div>
      {items.length > 1 && <Pasos steps={items} live />}
    </div>
  );
}

export function ProcesoHecho({ actividad }: { actividad: Actividad }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const n = totalFuentes(actividad.fuentes);
  return (
    <div className={`gai-proc is-done${open ? ' is-open' : ''}`}>
      <button type="button" className="gai-proc__sum" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
        <span>Análisis completado · {elapsed(actividad.ms)}</span>
        {n > 0 && <span className="gai-proc__dim">· {n} {n === 1 ? 'fuente consultada' : 'fuentes consultadas'}</span>}
        <svg className="gai-proc__chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="gai-proc__body" id={id}>
          <Pasos steps={actividad.steps} />
          {actividad.fuentes?.length ? <Fuentes fuentes={actividad.fuentes} /> : null}
        </div>
      )}
    </div>
  );
}

// ---------- Acciones debajo de la respuesta ----------

function Acciones({ texto, fuentes }: { texto: string; fuentes?: Fuente[] }) {
  const [copiado, setCopiado] = useState(false);
  const [verFuentes, setVerFuentes] = useState(false);
  const id = useId();
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); window.setTimeout(() => setCopiado(false), 1600); } catch { /* sin portapapeles */ }
  };
  return (
    <>
      <div className="gai-acts">
        <button type="button" className="gai-act" onClick={() => void copiar()} title="Copiar la respuesta" aria-label="Copiar la respuesta">
          {copiado
            ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
            : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>}
          <span>{copiado ? 'Copiado' : 'Copiar'}</span>
        </button>
        {fuentes?.length ? (
          <button type="button" className={`gai-act${verFuentes ? ' is-on' : ''}`} onClick={() => setVerFuentes(!verFuentes)} aria-expanded={verFuentes} aria-controls={id} title="Ver qué consultó para responder">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z" /><path d="M8 7h6M8 11h6" /></svg>
            <span>Fuentes · {totalFuentes(fuentes)}</span>
          </button>
        ) : null}
      </div>
      {verFuentes && fuentes?.length ? <Fuentes fuentes={fuentes} id={id} /> : null}
    </>
  );
}

// ---------- Un mensaje ----------

export function Mensaje({ l, primeraDelTurno, steps, activity, startedAt, fuentesVivo }: {
  l: ChatLine; primeraDelTurno: boolean; steps: RunStep[]; activity: string | null; startedAt: number; fuentesVivo: Fuente[];
}) {
  if (l.role === 'user') {
    return (
      <div className={`gai-msg gai-msg--user${l.fresh || l.id === 'live' ? ' is-in' : ''}`}>
        {l.images?.length ? (
          <div className="gai-msg__imgs">{l.images.map((u, j) => <a key={j} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Captura ${j + 1}`} /></a>)}</div>
        ) : l.capturas ? <p className="gai-msg__cap">Adjuntaste {l.capturas === 1 ? 'una captura' : `${l.capturas} capturas`}</p> : null}
        {l.content && <p className="gai-msg__txt">{l.content}</p>}
      </div>
    );
  }
  const fuentes = l.streaming ? fuentesVivo : l.actividad?.fuentes;
  return (
    <div className={`gai-msg gai-msg--ai${l.streaming || l.fresh ? ' is-in' : ''}`}>
      {primeraDelTurno && (
        <div className="gai-msg__who"><span className="gai-mark" aria-hidden="true" /><span>Genesis AI</span></div>
      )}
      {l.streaming
        ? <ProcesoEnVivo steps={steps} activity={activity} startedAt={startedAt} writing={Boolean(l.content) && !activity} />
        : l.actividad ? <ProcesoHecho actividad={l.actividad} /> : null}
      {l.content ? <div className="gai-md"><Reveal text={l.content} animate={Boolean(l.streaming || l.fresh)} /></div> : null}
      {!l.streaming && l.content && <Acciones texto={l.content} fuentes={fuentes} />}
    </div>
  );
}
