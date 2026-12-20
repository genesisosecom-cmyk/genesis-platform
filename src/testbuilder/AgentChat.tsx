import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AGENT, toAgent, type AgentId } from './agents';
import type { TbTest } from './api';
import ChatBox from './ChatBox';
import { useAdjuntos } from './capturas';
import { appLeeCapturas } from './desktop';
import Markdown from './Markdown';
import { useAgentChat } from './useAgentChat';
import type { RunStep } from './runs';

const DEMO_LINES = [
  { id: 'd1', role: 'assistant' as const, content: 'Miré el nicho: 14 marcas escalando este producto afuera, las 3 más grandes con el mismo creativo hace más de 60 días.' },
  { id: 'd2', role: 'assistant' as const, content: '**Checklist de validación**\n\n| Punto | Semáforo | Dato |\n|---|---|---|\n| Demanda probada | Verde | 120+ anuncios activos |\n| Margen sobre costo | Verde | 3,4x |\n| Ángulo sin saturar | Amarillo | revisar |' },
  { id: 'd3', role: 'user' as const, content: '¿Y si el ángulo está saturado qué hago?' },
  { id: 'd4', role: 'assistant' as const, content: 'Buscamos un mecanismo distinto, como enseña el método. Te paso al Investigador con lo que ya encontramos.' },
];

/** El texto aparece de a poco, a la velocidad que va llegando (nunca de golpe). */
function useReveal(text: string, on: boolean) {
  const [n, setN] = useState(on ? 0 : text.length);
  const target = useRef(text.length);
  target.current = text.length;
  useEffect(() => {
    if (!on) { setN(text.length); return; }
    let raf = 0;
    const tick = () => {
      setN((cur) => {
        const left = target.current - cur;
        if (left <= 0) return cur;
        // Más rápido cuanto más falta: nunca queda más de un segundo atrás.
        return cur + Math.max(2, Math.ceil(left / 45));
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return text;
  let t = text.slice(0, Math.min(n, text.length));
  // No mostrar un formato a medio abrir (por ejemplo "**4" antes de que llegue el cierre).
  if (t.length < text.length) {
    if ((t.match(/\*\*/g) ?? []).length % 2) t = t.slice(0, t.lastIndexOf('**'));
    if ((t.match(/`/g) ?? []).length % 2) t = t.slice(0, t.lastIndexOf('`'));
  }
  return t;
}

function Reveal({ text, animate }: { text: string; animate: boolean }) {
  const shown = useReveal(text, animate);
  return <Markdown text={shown} />;
}

function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}

/** Lo que va haciendo el agente: cada paso con su tilde, el actual con pulso y el tiempo. */
function WorkLog({ steps, activity, startedAt, writing }: { steps: RunStep[]; activity: string | null; startedAt: number; writing: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="tbc__work" aria-live="polite">
      <div className="tbc__work-head">
        <span className="tbc__orb" aria-hidden="true" />
        <span>{writing ? 'Escribiendo la respuesta' : activity ?? 'Pensando'}</span>
        <span className="tbc__time">{elapsed(now - startedAt)}</span>
      </div>
      {steps.length > 0 && (
        <ol className="tbc__steps">
          {steps.map((s, i) => (
            <li key={`${s.label}-${i}`} className={s.done || writing ? 'is-done' : 'is-on'}>
              <i aria-hidden="true">{s.done || writing ? '✓' : ''}</i>{s.label}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** El chat con un agente del Test Builder, dentro del panel de su estrella. */
export default function AgentChat({ agent, test, onStepSaved, active = true, footer, header, headerResumen, headerAbierto, pendientes }: {
  agent: AgentId; test: TbTest | null; onStepSaved?: () => void; active?: boolean; footer?: React.ReactNode; pendientes?: string[];
  /** Lo que hace el alumno en este paso: va arriba de la conversación, plegado cuando ya hay mensajes. */
  header?: React.ReactNode; headerResumen?: string; headerAbierto?: boolean;
}) {
  const { profile } = useAuth();
  const [chrome, setChrome] = useState(false);
  const chat = useAgentChat(agent, test, { onStepSaved, context: { nombre: profile?.full_name || undefined }, chrome, pendientes });
  const [q, setQ] = useState('');
  const adjuntos = useAdjuntos();
  const [arrastrando, setArrastrando] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const def = AGENT[agent];
  // Diseño de ejemplo (/demo/test-builder): una conversación de muestra, sin llamar a nadie.
  const demo = test?.id === 'demo';
  const lines = demo ? [...DEMO_LINES, ...chat.lines] : chat.lines;
  const loading = demo ? false : chat.loading;
  const live = chat.lines.find((l) => l.streaming);
  // La tarjeta de lo que hacés vos: abierta si frena el paso o si todavía no hay conversación; si no, plegada.
  const [tareaAbierta, setTareaAbierta] = useState<boolean | null>(null);
  const abierta = tareaAbierta ?? (Boolean(headerAbierto) || (!loading && lines.length === 0));

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.lines.length, live?.content, chat.activity, chat.steps.length, active]);

  const ask = (text: string) => {
    const t = text.trim();
    const imgs = adjuntos.items;
    if ((!t && !imgs.length) || chat.busy) return;
    setQ('');
    adjuntos.clear();
    void chat.send(t, imgs);
  };
  const sinCapturas = !chat.available ? 'Las capturas se mandan desde la app de escritorio' : !appLeeCapturas() ? 'Para adjuntar capturas, bajá la versión nueva de la app' : undefined;
  const suggestion = pendientes?.length ? 'Ayudame a conectar lo que falta para este paso.' : def.starter;

  return (
    <div
      className={`tbc${arrastrando ? ' is-drop' : ''}`}
      onDragOver={(e) => {
        if (sinCapturas || chat.busy || !Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        if (!arrastrando) setArrastrando(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false); }}
      onDrop={(e) => {
        setArrastrando(false);
        if (sinCapturas || chat.busy || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void adjuntos.add(e.dataTransfer.files);
      }}
    >
      {arrastrando && <div className="tbc__drop" aria-hidden="true">Soltá la captura para adjuntarla</div>}
      <div className="tbc__log" ref={list}>
        <div className="tbc__col">
        {header && (
          <div className={`tbc__tarea${abierta ? ' is-open' : ''}`}>
            <button type="button" className="tbc__tarea-head" onClick={() => setTareaAbierta(!abierta)} aria-expanded={abierta}>
              <span className="tbc__tarea-dot" aria-hidden="true" />
              <span className="tbc__tarea-txt">{headerResumen ?? 'Lo que hacés vos en este paso'}</span>
              <svg className="tbc__tarea-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {abierta && <div className="tbc__tarea-body">{header}</div>}
          </div>
        )}
        {loading ? (
          <p className="muted tbc__empty">Cargando la conversación…</p>
        ) : lines.length === 0 ? (
          <div className="tbc__empty">
            <p className="muted">Hablale {toAgent(agent)}. Lee lo que hicieron los pasos anteriores y trabaja con el método de Genesis.</p>
          </div>
        ) : (
          lines.map((l) => {
            const streaming = 'streaming' in l && Boolean(l.streaming);
            const fresh = 'fresh' in l && Boolean(l.fresh);
            return (
              <div key={l.id} className={`ia__msg ia__msg--${l.role}${fresh || streaming ? ' is-in' : ''}`}>
                {l.role === 'user' ? (
                  <>
                    {'images' in l && l.images?.length ? (
                      <div className="ia__msg-imgs">{l.images.map((u, j) => <a key={j} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Captura ${j + 1}`} /></a>)}</div>
                    ) : 'capturas' in l && l.capturas ? <p className="ia__msg-cap">Adjuntaste {l.capturas === 1 ? 'una captura' : `${l.capturas} capturas`}</p> : null}
                    <p>{l.content}</p>
                  </>
                ) : streaming ? (
                  <>
                    <WorkLog steps={chat.steps} activity={chat.activity} startedAt={chat.startedAt} writing={Boolean(l.content) && !chat.activity} />
                    {l.content ? <Reveal text={l.content} animate /> : null}
                  </>
                ) : <Reveal text={l.content} animate={fresh} />}
              </div>
            );
          })
        )}
        </div>
      </div>
      {!demo && chat.error && <p className="ia__notice" role="status">{chat.error}</p>}
      {!demo && !chat.available && !chat.error && (
        <p className="ia__notice">Los agentes trabajan con tu Claude desde la app de escritorio de Genesis. Abrí el campus desde la app para hablarles.</p>
      )}
      {!loading && lines.length === 0 && (
        <div className="tbc__suggest">
          <span className="tbc__suggest-label">Para arrancar, tocá:</span>
          <button type="button" className="ia__bubble" onClick={() => ask(suggestion)} disabled={chat.busy || !chat.available}>{suggestion}</button>
        </div>
      )}
      {!chat.busy && footer}
      {adjuntos.aviso && <p className="ia__notice" role="status">{adjuntos.aviso}</p>}
      <ChatBox value={q} onChange={setQ} onSend={() => ask(q)} busy={chat.busy} onStop={chat.cancel} adjuntos={adjuntos} sinCapturas={sinCapturas}
        herramientas={!demo && def.chrome && chat.available ? (
          <button type="button" className={`ia__tool${chrome ? ' is-on' : ''}`} aria-pressed={chrome} onClick={() => setChrome(!chrome)} disabled={chat.busy}
            title={`Que ${def.name} use Claude in Chrome en tu Chrome. Cada sitio lo aprobás vos; contraseñas, códigos y pagos los hacés vos.`}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></svg>
            Chrome
          </button>
        ) : undefined}
        placeholder={chat.busy ? `${def.name} está trabajando…` : `Escribile ${toAgent(agent)}`} ariaLabel={`Mensaje para ${def.name}`} />
    </div>
  );
}
