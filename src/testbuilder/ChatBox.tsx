import { useLayoutEffect, useRef } from 'react';

/**
 * La caja de texto de los chats con agentes: crece con lo que escribís (hasta un máximo y después
 * scroll), Enter manda y Shift+Enter baja de línea. Mientras el agente trabaja, el botón es Detener.
 */
export default function ChatBox({
  value, onChange, onSend, busy, onStop, placeholder, ariaLabel, maxLength = 8000, sendLabel = 'Mandar',
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  onStop: () => void;
  placeholder: string;
  ariaLabel: string;
  maxLength?: number;
  sendLabel?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [value]);

  return (
    <form className="ia__input ia__input--area" onSubmit={(e) => { e.preventDefault(); if (!busy) onSend(); }}>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!busy && value.trim()) onSend();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        maxLength={maxLength}
        disabled={busy}
      />
      {busy ? (
        <button type="button" className="ia__stop" onClick={onStop} title="Detener al agente">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
          Detener
        </button>
      ) : (
        <button type="submit" className="ia__send" aria-label={sendLabel} disabled={!value.trim()}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      )}
    </form>
  );
}
