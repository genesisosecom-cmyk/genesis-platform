import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AGENT, toAgent, type AgentId } from './agents';
import type { TbTest } from './api';
import Markdown from './Markdown';
import { useAgentChat } from './useAgentChat';

const DEMO_LINES = [
  { id: 'd1', role: 'assistant' as const, content: 'Miré el nicho en GetHookd: 14 marcas escalando este producto en Argentina, las 3 más grandes con el mismo creativo hace más de 60 días.' },
  { id: 'd2', role: 'assistant' as const, content: '**Checklist de validación**\n\n- Demanda probada: sí\n- Margen sobre costo: 3,4x\n- Ángulo sin saturar: revisar' },
  { id: 'd3', role: 'user' as const, content: '¿Y si el ángulo está saturado qué hago?' },
  { id: 'd4', role: 'assistant' as const, content: 'Buscamos un mecanismo distinto, como enseña el método. Te paso al Investigador con lo que ya encontramos.' },
];

/** El chat con un agente del Test Builder, dentro del panel de su estrella. */
export default function AgentChat({ agent, test, onStepSaved, active = true, footer, header, pendientes }: { agent: AgentId; test: TbTest | null; onStepSaved?: () => void; active?: boolean; footer?: React.ReactNode; header?: React.ReactNode; pendientes?: string[] }) {
  const { profile } = useAuth();
  const [chrome, setChrome] = useState(false);
  const chat = useAgentChat(agent, test, { onStepSaved, context: { nombre: profile?.full_name || undefined }, chrome, pendientes });
  const [q, setQ] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const def = AGENT[agent];
  // Diseño de ejemplo (/demo/test-builder): una conversación de muestra, sin llamar a nadie.
  const demo = test?.id === 'demo';
  const lines = demo ? DEMO_LINES : chat.lines;
  const loading = demo ? false : chat.loading;

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.lines, chat.activity, active]);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t || chat.busy) return;
    setQ('');
    void chat.send(t);
  };

  return (
    <div className="tbc">
      {header}
      <div className="tbc__log" ref={list} aria-live="polite">
        {loading ? (
          <p className="muted tbc__empty">Cargando la conversación…</p>
        ) : lines.length === 0 ? (
          <div className="tbc__empty">
            <p className="muted">Hablale a {def.name}. Lee lo que hicieron los pasos anteriores y trabaja con el método de Genesis.</p>
            <button type="button" className="ia__bubble" onClick={() => ask(pendientes?.length ? 'Ayudame a conectar lo que falta para este paso.' : def.starter)} disabled={chat.busy || !chat.available}>{pendientes?.length ? 'Ayudame a conectar lo que falta para este paso.' : def.starter}</button>
          </div>
        ) : (
          lines.map((l) => (
            <div key={l.id} className={`ia__msg ia__msg--${l.role}`}>
              {l.role === 'user' ? <p>{l.content}</p> : l.content ? <Markdown text={l.content} /> : (
                <p className="ia__msg-wait">{chat.activity ?? 'Pensando'}<span className="ia__dots" aria-hidden="true"><i /><i /><i /></span></p>
              )}
            </div>
          ))
        )}
        {chat.busy && chat.activity && chat.lines.at(-1)?.content ? (
          <p className="ia__msg-wait tbc__activity">{chat.activity}<span className="ia__dots" aria-hidden="true"><i /><i /><i /></span></p>
        ) : null}
      </div>
      {!demo && chat.error && <p className="ia__notice" role="status">{chat.error}</p>}
      {!demo && !chat.available && !chat.error && (
        <p className="ia__notice">Los agentes trabajan con tu Claude desde la app de escritorio de Genesis. Abrí el campus desde la app para hablarles.</p>
      )}
      {footer}
      {!demo && def.chrome && chat.available && (
        <label className="tbc__chrome">
          <input type="checkbox" checked={chrome} onChange={(e) => setChrome(e.target.checked)} disabled={chat.busy} />
          <span>Que {def.name} use Claude in Chrome en tu Chrome (cada sitio lo aprobás vos; contraseñas, códigos y pagos los hacés vos)</span>
        </label>
      )}
      <form className="ia__input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Escribile ${toAgent(agent)}`} aria-label={`Mensaje para ${def.name}`} maxLength={8000} disabled={chat.busy} />
        {chat.busy ? (
          <button type="button" className="ia__send" aria-label="Frenar" onClick={chat.cancel}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
          </button>
        ) : (
          <button type="submit" className="ia__send" aria-label="Mandar" disabled={!q.trim()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        )}
      </form>
    </div>
  );
}
