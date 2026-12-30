import { useCallback, useEffect, useRef, useState } from 'react';
import type { SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { useVidrio } from '../vidrio';
import { nombreDe, type Chat } from './api';

const TONOS = ['var(--chart-1)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
/** La foto de Instagram vence cada tanto: si no carga, quedan las iniciales. */
export function Avatar({ chat, size = 44 }: { chat: Pick<Chat, 'nombre' | 'usuario' | 'foto'>; size?: number }) {
  const [falla, setFalla] = useState<string | null>(null);
  const n = nombreDe(chat).replace(/^@/, '');
  const tono = TONOS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % TONOS.length];
  return (
    <span className="dm-av" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), ['--c' as string]: tono }} aria-hidden="true">
      {chat.foto && falla !== chat.foto ? <img src={chat.foto} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFalla(chat.foto)} /> : n.charAt(0).toUpperCase()}
    </span>
  );
}

const S = (d: string) => (p: SVGProps<SVGSVGElement>) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}><path d={d} /></svg>;
export const Foto = S('M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01');
export const Corazon = S('M12 20s-7.5-4.6-9-9.2C1.9 7.4 4.1 5 6.8 5c2.1 0 3.9 1.3 5.2 3.3C13.3 6.3 15.1 5 17.2 5c2.7 0 4.9 2.4 3.8 5.8C19.5 15.4 12 20 12 20z');
export const Guion = S('M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v5h5M9 13h6M9 17h4');
export const Info = S('M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01');
export const Buscar = S('M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4');
export const Puntos = S('M6 12h.01M12 12h.01M18 12h.01');
export const Responder = S('M9 7L4 12l5 5M4 12h10a6 6 0 016 6');
export const Agrandar = S('M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7');
export const Achicar = S('M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6');

const PASO = 24;
/** La línea entre dos columnas: se arrastra, se mueve con las flechas y con doble clic vuelve a su medida. `lado`: de qué lado está la columna que cambia. */
export function Divisor({ rotulo, lado, ancho, min, max, base, onAncho, onListo }: { rotulo: string; lado: 'izq' | 'der'; ancho: number; min: number; max: number; base: number; onAncho: (n: number) => void; onListo: (n: number) => void }) {
  const desde = useRef<{ x: number; medida: number } | null>(null);
  const ultimo = useRef(ancho);
  const signo = lado === 'izq' ? 1 : -1;
  const poner = (n: number) => { ultimo.current = Math.round(Math.min(max, Math.max(min, n))); onAncho(ultimo.current); };
  const soltar = () => { if (desde.current) { desde.current = null; document.body.classList.remove('dm-moviendo'); onListo(ultimo.current); } };
  useEffect(() => () => document.body.classList.remove('dm-moviendo'), []);
  return (
    <div className="dm-divisor" role="separator" aria-orientation="vertical" aria-label={rotulo} aria-valuenow={ancho} aria-valuemin={min} aria-valuemax={max} tabIndex={0} title="Arrastrá para cambiar el ancho. Doble clic: como estaba"
      onPointerDown={(e) => {
        if (e.button) return;
        // Se parte de lo que mide de verdad: en una ventana angosta la columna puede estar más chica que lo guardado.
        const col = lado === 'izq' ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
        desde.current = { x: e.clientX, medida: col?.getBoundingClientRect().width ?? ancho };
        ultimo.current = ancho;
        e.currentTarget.setPointerCapture(e.pointerId);
        document.body.classList.add('dm-moviendo');
      }}
      onPointerMove={(e) => { if (desde.current) poner(desde.current.medida + (e.clientX - desde.current.x) * signo); }}
      onPointerUp={soltar} onLostPointerCapture={soltar}
      onDoubleClick={() => { poner(base); onListo(base); }}
      onKeyDown={(e) => {
        const n = { ArrowLeft: ancho - PASO * signo, ArrowRight: ancho + PASO * signo, Home: min, End: max }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        poner(n);
        onListo(ultimo.current);
      }} />
  );
}

/** Menú que se abre pegado al botón que lo llamó, y se corre para no salirse de la pantalla. */
export function MenuFlotante({ en, onClose, children }: { en: DOMRect; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const vidrio = useVidrio<HTMLDivElement>();
  const poner = useCallback((el: HTMLDivElement | null) => { ref.current = el; vidrio(el); }, [vidrio]);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    setPos({ left: Math.max(8, Math.min(en.left + en.width / 2 - w / 2, window.innerWidth - w - 8)), top: en.top - h - 6 > 60 ? en.top - h - 6 : Math.min(en.bottom + 6, window.innerHeight - h - 8) });
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <>
      <div className="dm-menu__fondo" onClick={onClose} />
      <div ref={poner} className="dm-menu vidrio" role="menu" style={pos ?? { visibility: 'hidden', left: 0, top: 0 }}>{children}</div>
    </>,
    document.body,
  );
}
