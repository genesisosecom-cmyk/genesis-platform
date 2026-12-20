import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { MAX_ADJUNTOS, type useAdjuntos } from '../testbuilder/capturas';

export type ComposerHandle = { focus: () => void };

/**
 * La caja para preguntarle a Genesis AI: crece con lo que escribís, Enter manda, Shift+Enter baja de línea,
 * Esc detiene mientras trabaja. Adjuntar capturas con el +, pegándolas o arrastrándolas.
 */
const Composer = forwardRef<ComposerHandle, {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  /** Sin Claude o fuera de la app: se puede escribir pero no mandar. */
  bloqueado?: string;
  adjuntos: ReturnType<typeof useAdjuntos>;
  sinCapturas?: string;
  placeholder: string;
}>(function Composer({ value, onChange, onSend, onStop, busy, bloqueado, adjuntos, sinCapturas, placeholder }, ref) {
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }), []);
  const items = adjuntos.items;
  const listo = (Boolean(value.trim()) || items.length > 0) && !bloqueado;
  const puede = !sinCapturas;

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = 220;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [value]);

  const mandar = () => { if (!busy && listo) onSend(); };

  return (
    <form className={`gai-comp${busy ? ' is-busy' : ''}${listo ? ' is-ready' : ''}`} onSubmit={(e) => { e.preventDefault(); mandar(); }}>
      {items.length > 0 && (
        <div className="gai-comp__thumbs">
          {items.map((a) => (
            <span key={a.id} className="gai-comp__thumb">
              <img src={a.url} alt={a.name} />
              <button type="button" onClick={() => adjuntos.remove(a.id)} aria-label="Sacar la captura" title="Sacar la captura" disabled={busy}>×</button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={area}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); mandar(); }
          else if (e.key === 'Escape' && busy) { e.preventDefault(); onStop(); }
        }}
        onPaste={(e) => {
          // Una captura pegada llega como archivo; algunos programas la dejan solo en items.
          const files = [
            ...Array.from(e.clipboardData.files),
            ...(e.clipboardData.files.length ? [] : Array.from(e.clipboardData.items).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter((f): f is File => Boolean(f))),
          ].filter((f) => f.type.startsWith('image/'));
          if (!files.length) return;
          e.preventDefault();
          if (puede) void adjuntos.add(files);
        }}
        placeholder={placeholder}
        aria-label="Tu pregunta para Genesis AI"
        maxLength={4000}
      />
      <div className="gai-comp__bar">
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(e) => { if (e.target.files) void adjuntos.add(e.target.files); e.target.value = ''; }} />
        <button type="button" className="gai-icon" onClick={() => file.current?.click()} disabled={busy || !puede || items.length >= MAX_ADJUNTOS}
          aria-label="Adjuntar captura" title={sinCapturas ?? (items.length >= MAX_ADJUNTOS ? `Hasta ${MAX_ADJUNTOS} capturas por mensaje` : 'Adjuntar captura (también podés pegarla o arrastrarla)')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <span className="gai-comp__hint" aria-hidden="true">{busy ? 'Esc para detener' : bloqueado ?? 'Enter para mandar · Shift + Enter, nueva línea'}</span>
        {busy ? (
          <button type="button" className="gai-comp__stop" onClick={onStop} aria-label="Detener la respuesta" title="Detener (Esc)">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" /></svg>
          </button>
        ) : (
          <button type="submit" className="gai-comp__send" disabled={!listo} aria-label="Mandar la pregunta" title="Mandar (Enter)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
          </button>
        )}
      </div>
    </form>
  );
});

export default Composer;
