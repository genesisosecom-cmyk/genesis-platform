import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import NumberFlow from '@number-flow/react';
import { Orbit } from '../components/Icons';

/** Lo que dura la salida del modal (coincide con .modal--out en admin-ui.css). */
const MODAL_OUT_MS = 160;
/** Los modales abiertos, en orden: Escape cierra solo el de arriba y la página vuelve a moverse al cerrar el último. */
const abiertos: object[] = [];

export function Modal({ title, onClose: close, children, wide, locked = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; /** Mientras guarda o borra, no se cierra. */ locked?: boolean }) {
  // Al cerrar desde el modal (✕, Escape, clic afuera) primero se anima la salida.
  const [closing, setClosing] = useState(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  const closingRef = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const onClose = useCallback(() => {
    if (closingRef.current || lockedRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => closeRef.current(), MODAL_OUT_MS);
  }, []);

  useEffect(() => {
    const yo = {};
    abiertos.push(yo);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && abiertos.at(-1) === yo && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      abiertos.splice(abiertos.indexOf(yo), 1);
      if (!abiertos.length) document.body.style.overflow = '';
    };
  }, [onClose]);

  // Portal a <body>: si el modal queda dentro de un contenedor animado/con blur,
  // `position: fixed` se recorta a ese contenedor en vez de cubrir la pantalla.
  return createPortal(
    <div className={`modal${closing ? ' modal--out' : ''}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal__panel glass${wide ? ' modal__panel--wide' : ''}`}>
        <header className="modal__head">
          <h2 className="modal__title">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, full }: { label: ReactNode; children: ReactNode; full?: boolean }) {
  return (
    <label className={`afield${full ? ' afield--full' : ''}`}>
      <span className="afield__label">{label}</span>
      {children}
    </label>
  );
}

/**
 * Separa un valor ya formateado en es-AR ("US$ 7.400", "12,5%", "38") en prefijo,
 * número, decimales y sufijo, para poder animarlo. Si no se puede, devuelve null.
 */
function parseFormatted(v: ReactNode) {
  if (typeof v === 'number') return Number.isFinite(v) ? { prefix: '', n: v, decimals: Number.isInteger(v) ? 0 : 1, suffix: '' } : null;
  if (typeof v !== 'string') return null;
  const m = v.match(/^([^\d-]*?)(-?\d{1,3}(?:\.\d{3})*|-?\d+)(?:,(\d+))?([^\d]*)$/);
  if (!m) return null;
  const n = Number(`${m[2].replace(/\./g, '')}.${m[3] ?? '0'}`);
  return Number.isFinite(n) ? { prefix: m[1], n, decimals: m[3]?.length ?? 0, suffix: m[4] } : null;
}

/** Número que cuenta desde 0 al aparecer y se anima cuando cambia. */
export function AnimatedValue({ value }: { value: ReactNode }) {
  const parsed = parseFormatted(value);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!parsed) return;
    const id = requestAnimationFrame(() => setShown(parsed.n));
    return () => cancelAnimationFrame(id);
  }, [parsed?.n]);
  // Fuera del panel (la tienda del campus usa estas tarjetas) el número va quieto.
  if (!parsed || !document.body.classList.contains('admin-ui')) return <>{value}</>;
  return (
    <NumberFlow
      value={shown}
      locales="es-AR"
      format={{ minimumFractionDigits: parsed.decimals, maximumFractionDigits: parsed.decimals }}
      prefix={parsed.prefix}
      suffix={parsed.suffix}
      aria-label={String(value)}
      willChange
    />
  );
}

export function Kpi({ label, value, hint, tone, spark }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'warn' | 'ok' | 'bad'; spark?: ReactNode }) {
  return (
    <div className={`glass kpi${tone ? ` kpi--${tone}` : ''}`}>
      <span className="eyebrow">{label}</span>
      <span className="kpi__value"><AnimatedValue value={value} /></span>
      {hint && <span className="muted kpi__hint">{hint}</span>}
      {/* Tendencia (por ejemplo <Spark />), al pie de la tarjeta. */}
      {spark && <div className="kpi__spark">{spark}</div>}
    </div>
  );
}

export function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'muted' | 'accent'; children: ReactNode }) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}

/** Estado vacío: ícono con brillo, título, acción opcional y texto de ayuda. */
export function EmptyState({ title = 'Todavía no hay datos', text, action }: { title?: string; text?: ReactNode; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="empty">
      <div className="empty__tile" aria-hidden="true"><Orbit /></div>
      <h2 className="empty__title">{title}</h2>
      {text && <p className="empty__text">{text}</p>}
      {action && (
        <button type="button" className="btn btn--pill" onClick={action.onClick}>
          <span aria-hidden="true">+</span> {action.label}
        </button>
      )}
    </div>
  );
}

export function State({ loading, error, empty, emptyState, children }: {
  loading: boolean;
  error: string | null;
  empty?: boolean;
  /** Título, texto y acción del estado vacío. */
  emptyState?: Parameters<typeof EmptyState>[0];
  children: ReactNode;
}) {
  if (loading) return <Skeleton />;
  if (error) return <div className="state state--error">Error: {error}</div>;
  if (empty) return <EmptyState {...emptyState} />;
  return <>{children}</>;
}

/** Esqueleto de carga: bloques con brillo que imitan tarjetas y una tabla. */
export function Skeleton() {
  return (
    <div className="skel" role="status" aria-label="Cargando">
      <div className="skel__row" style={{ ['--cols' as string]: 4 }}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="skel__block" style={{ ['--h' as string]: '88px', animationDelay: `${i * 80}ms` }} />)}
      </div>
      <div className="skel__block" style={{ ['--h' as string]: '220px', animationDelay: '120ms' }} />
      {[0, 1, 2].map((i) => <div key={i} className="skel__block skel__block--line" style={{ width: `${90 - i * 15}%`, animationDelay: `${200 + i * 60}ms` }} />)}
    </div>
  );
}
