import GenesisOrb from '../brand/GenesisOrb';

const EXAMPLES = [
  'Gasté USD 230 en un conjunto y el costo por compra me da justo con mi margen. ¿Lo escalo?',
  'Tengo buen CTR pero casi nadie agrega al carrito. ¿Dónde está la fuga?',
  'Armame tres ángulos para una suscripción de colágeno.',
  '¿Qué le mando al suscriptor antes del segundo cobro para que no se dé de baja?',
];

const FEATURES = [
  { title: 'Lee tus métricas', text: 'Pegás el reporte del administrador y te marca el cuello de botella con las referencias del mercado argentino.' },
  { title: 'Escribe con tus clientes', text: 'Ángulos, hooks y textos armados con las frases reales de tu VOCC.' },
  { title: 'Responde con el método', text: 'Cada respuesta sale de las más de 700 fichas del programa, las mismas de las clases.' },
];

/** Vista previa de Genesis IA: todavía no responde. */
export default function IaPage() {
  return (
    <div className="fade-in ia">
      <header className="ia__hero">
        <GenesisOrb size={168} className="ia__orb" />
        <span className="badge badge--soon">Próximamente</span>
        <h1 className="ia__title">Genesis IA</h1>
        <p className="ia__lead">Preguntale al método como le preguntarías a tu mentor. Incluida para alumnos de Genesis Lite y Genesis OS.</p>
      </header>

      <section className="ia__features">
        {FEATURES.map((f) => (
          <div key={f.title} className="glass ia__feature">
            <h2 className="ia__feature-title">{f.title}</h2>
            <p className="muted">{f.text}</p>
          </div>
        ))}
      </section>

      <section className="glass ia__chat" aria-label="Vista previa del chat">
        <span className="eyebrow">Lo que vas a poder preguntarle</span>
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
