import { useLayoutEffect, useRef } from 'react';
import { MAX_ADJUNTOS, type useAdjuntos } from './capturas';

/**
 * La caja de texto de los chats con agentes: crece con lo que escribís (hasta un máximo y después
 * scroll), Enter manda y Shift+Enter baja de línea. Mientras el agente trabaja, el botón es Detener.
 * Con `adjuntos`, se pueden sumar capturas con el clip, pegándolas (Ctrl+V) o arrastrándolas.
 */
export default function ChatBox({
  value, onChange, onSend, busy, onStop, placeholder, ariaLabel, maxLength = 8000, sendLabel = 'Mandar', adjuntos, sinCapturas, herramientas,
}: {
  /** Botones chicos al lado del clip (por ejemplo, usar Claude in Chrome). */
  herramientas?: React.ReactNode;
  adjuntos?: ReturnType<typeof useAdjuntos>;
  /** Por qué no se puede adjuntar (por ejemplo, una app vieja). */
  sinCapturas?: string;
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
  const fileRef = useRef<HTMLInputElement>(null);
  const items = adjuntos?.items ?? [];
  const puede = Boolean(adjuntos) && !sinCapturas;
  const listo = Boolean(value.trim()) || items.length > 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    el.style.overflowY = el.scrollHeight > 200 ? 'auto' : 'hidden';
  }, [value]);

  return (
    <form
      className="ia__input ia__input--area"
      onSubmit={(e) => { e.preventDefault(); if (!busy && listo) onSend(); }}
    >
      {items.length > 0 && (
        <div className="ia__thumbs">
          {items.map((a) => (
            <span key={a.id} className="ia__thumb">
              <img src={a.url} alt={a.name} />
              <button type="button" onClick={() => adjuntos!.remove(a.id)} aria-label="Sacar la captura" disabled={busy}>×</button>
            </span>
          ))}
        </div>
      )}
      {adjuntos && (
        <>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { if (e.target.files) void adjuntos.add(e.target.files); e.target.value = ''; }} />
          <button type="button" className="ia__clip" onClick={() => fileRef.current?.click()} disabled={busy || !puede || items.length >= MAX_ADJUNTOS}
            title={sinCapturas ?? (items.length >= MAX_ADJUNTOS ? `Hasta ${MAX_ADJUNTOS} capturas por mensaje` : 'Adjuntar captura (también podés pegarla o arrastrarla)')} aria-label="Adjuntar captura">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
          </button>
        </>
      )}
      {herramientas}
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!busy && listo) onSend();
          }
        }}
        onPaste={(e) => {
          // Una captura pegada llega como archivo; algunos programas la dejan solo en items.
          const files = [
            ...Array.from(e.clipboardData.files),
            ...(e.clipboardData.files.length ? [] : Array.from(e.clipboardData.items).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter((f): f is File => Boolean(f))),
          ].filter((f) => f.type.startsWith('image/'));
          if (!files.length || !adjuntos) return;
          e.preventDefault();
          if (puede) void adjuntos.add(files);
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
        <button type="submit" className="ia__send" aria-label={sendLabel} disabled={!listo}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      )}
    </form>
  );
}
