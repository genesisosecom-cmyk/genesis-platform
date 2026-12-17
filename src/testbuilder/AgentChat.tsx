import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AGENT, type AgentId } from './agents';
import type { TbTest } from './api';
import Markdown from './Markdown';
import { useAgentChat } from './useAgentChat';

/** El chat con un agente del Test Builder, dentro del panel de su estrella. */
export default function AgentChat({ agent, test, onStepSaved, active = true }: { agent: AgentId; test: TbTest | null; onStepSaved?: () => void; active?: boolean }) {
  const { profile } = useAuth();
  const chat = useAgentChat(agent, test, { onStepSaved, context: { nombre: profile?.full_name || undefined } });
  const [q, setQ] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const def = AGENT[agent];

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
      <div className="tbc__log" ref={list} aria-live="polite">
        {chat.loading ? (
          <p className="muted tbc__empty">Cargando la conversación…</p>
        ) : chat.lines.length === 0 ? (
          <div className="tbc__empty">
            <p className="muted">Hablale a {def.name}. Lee lo que hicieron los pasos anteriores y trabaja con el método de Genesis.</p>
            <button type="button" className="ia__bubble" onClick={() => ask(def.starter)} disabled={chat.busy || !chat.available}>{def.starter}</button>
          </div>
        ) : (
          chat.lines.map((l) => (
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
      {chat.error && <p className="ia__notice" role="status">{chat.error}</p>}
      {!chat.available && !chat.error && (
        <p className="ia__notice">Los agentes trabajan con tu Claude desde la app de escritorio de Genesis. Abrí el campus desde la app para hablarles.</p>
      )}
      <form className="ia__input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Escribile a ${def.name}`} aria-label={`Mensaje para ${def.name}`} maxLength={8000} disabled={chat.busy} />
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
