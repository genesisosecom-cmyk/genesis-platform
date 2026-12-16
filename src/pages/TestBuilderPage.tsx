import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

type Mode = 'auto' | 'review' | 'manual';
type Stage = { n: number; name: string; mode: Mode; ai: string; you: string[]; out: string; gate?: string };

// Etapas del Fast Roadmap. La IA trabaja con el método de cada clase; lo que necesita una persona queda como checklist.
const STAGES: Stage[] = [
  { n: 1, name: 'Búsqueda de producto', mode: 'auto', ai: 'Busca entre los anuncios que están escalando, en Amazon y en Mercado Libre, y te trae de 8 a 10 candidatos con un top 3 y la hipótesis de cada uno.', you: ['Elegir qué candidatos pasan a validación'], out: 'Lista de candidatos y top 3' },
  { n: 2, name: 'Validación', mode: 'review', ai: 'Pasa cada candidato por el Documento de validación: filtros eliminatorios, puntaje, sofisticación del mercado y competencia en Argentina.', you: ['Mirar la biblioteca de anuncios de Meta filtrada por Argentina', 'Pedir el visto bueno del equipo de Genesis'], out: 'Documento de validación con GO o NO-GO', gate: 'GO y visto bueno del equipo' },
  { n: 3, name: 'Documento fundacional', mode: 'auto', ai: 'Junta frases reales de clientes de reseñas, comentarios y transcripciones de anuncios, y arma avatares, deseos, creencias, el mecanismo y los ángulos con su fuerza.', you: ['Pegar comentarios de redes si la IA no llega a leerlos'], out: 'Documento fundacional', gate: '75 frases reales de clientes o más' },
  { n: 4, name: 'Setup fiscal', mode: 'manual', ai: 'Te explica qué categoría de monotributo te toca y qué vas a necesitar después.', you: ['Darte de alta en el monotributo', 'Hablar con un contador'], out: 'CUIT', gate: 'Tener el CUIT' },
  { n: 5, name: 'Marca', mode: 'review', ai: 'Audita la competencia, te propone 10 nombres, la estrategia y 3 territorios visuales, y arma el logo, la paleta y el Brand Board.', you: ['Chequear el nombre en el INPI', 'Registrar el dominio y el Instagram', 'Elegir el territorio y el logo'], out: 'Brand Board, logos y archivo de marca', gate: 'Nombre libre en el INPI' },
  { n: 6, name: 'Oferta', mode: 'review', ai: 'Arma los packs con descuento escalonado y calcula el CPA de equilibrio con tus costos.', you: ['Pasar el costo del producto, el envío y las comisiones', 'Definir el precio final'], out: 'Tabla de packs y CPA de equilibrio' },
  { n: 7, name: 'Tienda, fotos y píxel', mode: 'review', ai: 'Configura Shopify, genera la galería de fotos del producto y arma la tienda con el kit Genesis, tomando la estructura de una marca que ya escala.', you: ['Crear la cuenta de Shopify y conectar Mercado Pago', 'Sacarle una foto real al producto', 'Aprobar los textos y publicar', 'Hacer una compra de prueba en iPhone y en Android', 'Conectar el píxel'], out: 'Tienda publicada', gate: 'Compra de prueba que llega al píxel' },
  { n: 8, name: 'Estrategia de lanzamiento', mode: 'review', ai: 'Arma los conceptos (persona, ángulo y oferta) con los ángulos más fuertes del fundacional, de 4 a 6 anuncios por concepto, el presupuesto y los nombres de cada conjunto.', you: ['Aprobar el plan'], out: 'Plan de test y tracker cargado' },
  { n: 9, name: 'Creativos', mode: 'review', ai: 'Hace los estáticos, los native ads, los textos de cada anuncio y los guiones para el editor, en distintos estadios de conciencia.', you: ['Aprobar los textos', 'Elegir las mejores imágenes', 'Pasarle los guiones al editor'], out: 'Los anuncios de cada concepto, con su nombre listo para el tracker' },
  { n: 10, name: 'Páginas y calentamiento', mode: 'manual', ai: 'Te da los nombres y las biografías de las páginas, la lista de palabras para ocultar y el calendario de calentamiento.', you: ['Crear las páginas en el Business Manager', 'Correr la campaña de interacción de USD 5 por día', 'Cargar tu tarjeta en la cuenta publicitaria'], out: 'Cuenta caliente', gate: '50 anuncios aprobados' },
  { n: 11, name: 'Campaña de lanzamiento', mode: 'manual', ai: 'Te deja el checklist, los nombres, los parámetros de URL y revisa los textos y la página contra las palabras que Meta frena.', you: ['Cargar y publicar la campaña'], out: 'Test corriendo', gate: '4 días sin tocar nada' },
  { n: 12, name: 'Métricas, optimizar y escalar', mode: 'auto', ai: 'Lee cada conjunto con los KPIs del mercado argentino, marca los ganadores (USD 200 gastados y rentables) y propone qué iterar. Lo que no funciona vuelve a Creativos.', you: ['Pasarle los datos o las capturas', 'Apagar o escalar en el administrador'], out: 'Veredicto por conjunto y próximos anuncios' },
];
const MODES: Record<Mode, { l: string; d: string }> = {
  auto: { l: 'La hace la IA', d: 'Corre sola con tus datos' },
  review: { l: 'IA + tu aprobación', d: 'La IA propone, vos elegís' },
  manual: { l: 'La hacés vos', d: 'La IA te guía paso a paso' },
};

export default function TestBuilderPage() {
  const [open, setOpen] = useState<number | null>(1);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const count = (m: Mode) => STAGES.filter((s) => s.mode === m).length;

  return (
    <div className="tb fade-in">
      <Link to="/" className="tb__back">← Volver al campus</Link>

      <header className="tb__hero">
        <span className="badge badge--soon">Próximamente</span>
        <h1 className="tb__title">Test Builder</h1>
        <p className="tb__lead">Cargás tu producto y la IA arma el camino completo hasta tu primer test en Meta, etapa por etapa, con el método del Fast Roadmap. Vos aprobás y hacés lo que necesita tu mano: las cuentas, la plata y el producto real.</p>
        <div className="tb__start card">
          <input className="field" placeholder="Contanos tu producto o el nicho que querés probar" disabled aria-label="Tu producto" />
          <button type="button" className="btn btn--primary" disabled>Empezar</button>
        </div>
      </header>

      <div className="tb__modes">
        {(Object.keys(MODES) as Mode[]).map((m) => (
          <div key={m} className={`tb__mode tb__mode--${m}`}>
            <strong>{count(m)}</strong>
            <span>{MODES[m].l}<small>{MODES[m].d}</small></span>
          </div>
        ))}
      </div>

      <ol className="tb__stages">
        {STAGES.map((s) => {
          const isOpen = open === s.n;
          return (
            <li key={s.n} className={`tb__stage tb__stage--${s.mode}${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="tb__stage-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.n)}>
                <span className="tb__n">{String(s.n).padStart(2, '0')}</span>
                <span className="tb__name">{s.name}</span>
                <span className={`tb__tag tb__tag--${s.mode}`}>{MODES[s.mode].l}</span>
                <svg className="tb__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {isOpen && (
                <div className="tb__body">
                  <div className="tb__col">
                    <span className="tb__kicker">La IA</span>
                    <p>{s.ai}</p>
                    <span className="tb__kicker">Te entrega</span>
                    <p>{s.out}</p>
                  </div>
                  <div className="tb__col">
                    <span className="tb__kicker">Vos</span>
                    <ul className="tb__check">{s.you.map((y) => <li key={y}>{y}</li>)}</ul>
                    {s.gate && <><span className="tb__kicker">Para pasar a la siguiente</span><p className="tb__gate">{s.gate}</p></>}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
