import { useEffect, useRef, useState } from 'react';
import GenesisBrain from './GenesisBrain';
import GenesisOrb from './GenesisOrb';

const TOPICS = ['Producto', 'Marca', 'Copy', 'Creativos', 'Métricas', 'Escala', 'Suscripciones', 'Email', 'Operaciones'];

const EXAMPLES = [
  'Gasté USD 230 en un conjunto y el costo por compra me da justo con mi margen. ¿Lo escalo?',
  'Tengo buen CTR pero casi nadie agrega al carrito. ¿Dónde está la fuga?',
  'Armame tres ángulos para una suscripción de colágeno.',
];

const FEATURES = [
  { title: 'Lee tus métricas', text: 'Pegás el reporte del administrador y te marca el cuello de botella con las referencias del mercado argentino.' },
  { title: 'Escribe con tus clientes', text: 'Ángulos, hooks y textos armados con las frases reales de tu VOCC.' },
  { title: 'Responde con el método', text: 'Cada respuesta sale de las más de 700 fichas del programa, las mismas de las clases.' },
];

const THINK_MS = 4800;

/** Genesis IA: el cerebro del método. Vista previa: al preguntar, el cerebro se enciende; todavía no responde. */
export default function IaSection() {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'thinking' | 'done'>('idle');
  const stage = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t || phase === 'thinking') return;
    setAsked(t);
    setQ('');
    setPhase('thinking');
    const el = stage.current;
    if (el) {
      // Deja el cerebro entero a la vista, debajo de la barra de arriba
      const bar = document.querySelector('header')?.getBoundingClientRect().bottom ?? 76;
      const top = el.getBoundingClientRect().top + window.scrollY - bar - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPhase('done'), THINK_MS);
  };

  const thinking = phase === 'thinking';
  return (
    <div className={`ia${thinking ? ' is-thinking' : ''}${asked ? ' has-live' : ''}`}>
      <div className="ia__stage" ref={stage}>
        <GenesisBrain className="ia__brain" active={thinking} />
        {TOPICS.map((t, i) => (
          <span key={t} className={`ia__chip${i === 4 || i === 5 ? ' ia__chip--low' : ''}`} style={{ ['--i' as string]: i }}>{t}</span>
        ))}
        {asked && (
          <div className="ia__live" aria-live="polite">
            <p className="ia__live-q">{asked}</p>
            {thinking ? (
              <p className="ia__live-status">Buscando en las fichas del método<span className="ia__dots" aria-hidden="true"><i /><i /><i /></span></p>
            ) : (
              <p className="ia__live-status is-done">Genesis IA abre muy pronto. Cuando esté, esta pregunta se responde con las fichas del método.</p>
            )}
          </div>
        )}
      </div>
      <header className="ia__hero">
        <span className="ia__badge"><GenesisOrb size={18} /> Próximamente</span>
        <h2 className="ia__title">Genesis IA</h2>
        <p className="ia__lead">El cerebro del método, con más de 700 fichas. Preguntale como le preguntarías a tu mentor. Incluida para alumnos de Genesis Lite y Genesis OS.</p>
      </header>
      <section className="card ia__chat" aria-label="Preguntale a Genesis IA">
        <ul className="ia__examples">
          {EXAMPLES.map((e) => (
            <li key={e}><button type="button" className="ia__bubble" onClick={() => ask(e)} disabled={thinking}>{e}</button></li>
          ))}
        </ul>
        <form className="ia__input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Preguntale algo a Genesis IA" aria-label="Tu pregunta" maxLength={300} disabled={thinking} />
          <button type="submit" className="ia__send" aria-label="Preguntar" disabled={thinking || !q.trim()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      </section>
      <section className="ia__features">
        {FEATURES.map((f) => (
          <div key={f.title} className="card ia__feature">
            <h3 className="ia__feature-title">{f.title}</h3>
            <p className="muted">{f.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
