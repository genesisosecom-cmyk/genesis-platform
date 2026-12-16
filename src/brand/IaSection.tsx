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

/** Genesis IA: el cerebro del método. Vista previa, todavía no responde. */
export default function IaSection() {
  return (
    <div className="ia">
      <div className="ia__stage">
        <GenesisBrain className="ia__brain" />
        {TOPICS.map((t, i) => (
          <span key={t} className="ia__chip" style={{ ['--i' as string]: i }}>{t}</span>
        ))}
      </div>
      <header className="ia__hero">
        <span className="ia__badge"><GenesisOrb size={18} /> Próximamente</span>
        <h2 className="ia__title">Genesis IA</h2>
        <p className="ia__lead">El cerebro del método, con más de 700 fichas. Preguntale como le preguntarías a tu mentor. Incluida para alumnos de Genesis Lite y Genesis OS.</p>
      </header>
      <section className="ia__features">
        {FEATURES.map((f) => (
          <div key={f.title} className="card ia__feature">
            <h3 className="ia__feature-title">{f.title}</h3>
            <p className="muted">{f.text}</p>
          </div>
        ))}
      </section>
      <section className="card ia__chat" aria-label="Vista previa del chat">
        <ul className="ia__examples">
          {EXAMPLES.map((q) => <li key={q} className="ia__bubble">{q}</li>)}
        </ul>
        <div className="ia__input" aria-disabled="true">
          <span>Disponible pronto</span>
          <span className="ia__send" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </span>
        </div>
      </section>
    </div>
  );
}
