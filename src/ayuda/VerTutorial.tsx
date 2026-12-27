import { useEffect, useRef, useState } from 'react';
import Captura from './Captura';
import type { Tutorial } from './pasos';
import './tutorial.css';

const Cruz = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;

/**
 * "Ver cómo se hace": abre el tutorial por pasos, con una captura y una acción por paso. Al cerrarlo se acuerda del
 * paso, así el alumno puede ir a hacerlo y volver. Si el tutorial no existe, no muestra nada.
 * (Estructura de avance arriba, tarjeta y botones abajo: 21st.dev/@ddoemonn/components/wizard-steps)
 */
export default function VerTutorial({ t, texto = 'Ver cómo se hace' }: { t?: Tutorial; texto?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [i, setI] = useState(0);
  const total = t?.pasos.length ?? 0;

  useEffect(() => {
    if (!abierto) return;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const antes = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => { document.documentElement.style.overflow = antes; };
  }, [abierto]);
  // Al cambiar de paso se arranca desde arriba y la captura que sigue ya queda bajada.
  useEffect(() => {
    if (!abierto || !t) return;
    cuerpo.current?.scrollTo({ top: 0 });
    const sigue = t.pasos[i + 1]?.src;
    if (sigue) new Image().src = sigue;
  }, [abierto, i, t]);

  if (!t) return null;
  const p = t.pasos[i];
  const ultimo = i === total - 1;
  const cerrar = () => ref.current?.close();
  const ir = (n: number) => setI(Math.min(total - 1, Math.max(0, n)));

  return (
    <>
      <button type="button" className="tut-btn" onClick={() => setAbierto(true)} aria-haspopup="dialog">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 16-5-5-9 9" /></svg>
        {texto} <span className="tut-btn__n">{total} pasos</span>
      </button>
      {abierto && (
        <dialog
          ref={ref} className="tut" aria-label={t.titulo}
          onClose={() => { setAbierto(false); if (ultimo) setI(0); }}
          onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}
          onKeyDown={(e) => {
            // Las teclas son del tutorial: no le llegan a la pantalla de atrás.
            e.stopPropagation();
            if (e.key === 'ArrowRight') ir(i + 1);
            if (e.key === 'ArrowLeft') ir(i - 1);
          }}
        >
          <div className="tut__caja">
            <header className="tut__head">
              <div>
                <p className="tut__cuenta" aria-live="polite">Paso {i + 1} de {total}</p>
                <h2 className="tut__titulo">{t.titulo}</h2>
              </div>
              <button type="button" className="tut__cruz" onClick={cerrar} aria-label="Cerrar"><Cruz /></button>
            </header>
            <ol className="tut__avance">
              {t.pasos.map((x, n) => (
                <li key={x.img}><button type="button" className={n === i ? 'is-on' : n < i ? 'is-ok' : ''} onClick={() => ir(n)} aria-label={`Paso ${n + 1}: ${x.titulo}`} aria-current={n === i ? 'step' : undefined} /></li>
              ))}
            </ol>
            <div className="tut__cuerpo" ref={cuerpo} key={p.img}>
              <Captura paso={p} ya />
              <div className="tut__txt">
                <h3>{p.titulo}</h3>
                <p>{p.texto}</p>
              </div>
            </div>
            <footer className="tut__pie">
              <button type="button" className="btn btn--ghost" onClick={() => ir(i - 1)} disabled={i === 0}>Anterior</button>
              <button type="button" className="btn btn--primary" onClick={() => (ultimo ? cerrar() : ir(i + 1))} autoFocus>{ultimo ? 'Listo' : 'Siguiente'}</button>
            </footer>
          </div>
        </dialog>
      )}
    </>
  );
}
