import { useMemo, useState } from 'react';
import { useContent } from '../content/ContentContext';
import { openFileOrLink } from '../content/files';
import { External } from '../components/Icons';

const Download = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);

const ALL = 'Todas';

export default function ToolboxPage() {
  const { tools: TOOLS, loading } = useContent();
  const [category, setCategory] = useState(ALL);
  const [query, setQuery] = useState('');
  const categories = useMemo(() => [ALL, ...new Set(TOOLS.map((t) => t.category))], [TOOLS]);

  const q = query.trim().toLowerCase();
  const tools = TOOLS.filter(
    (t) =>
      (category === ALL || t.category === category) &&
      (!q || `${t.name} ${t.description}`.toLowerCase().includes(q)),
  );

  return (
    <div className="fade-in">
      <header className="page__header">
        <span className="eyebrow">03 · Baúl de herramientas</span>
        <h1 className="page__title">Herramientas</h1>
        <p className="page__lead">Plantillas, recursos y software para aplicar lo que aprendés.</p>
      </header>

      <div className="toolbar">
        <div className="chips" role="tablist">
          {categories.map((c) => (
            <button key={c} role="tab" aria-selected={c === category} className={`chip${c === category ? ' is-active' : ''}`} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
        <input className="field field--search" type="search" placeholder="Buscar…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="grid">
        {tools.map((t) => (
          <button key={t.id} type="button" onClick={() => openFileOrLink(t)} className="glass tool-card tool-card--btn">
            <h2 className="tool-card__title">{t.name}</h2>
            {t.description && <p className="muted">{t.description}</p>}
            <span className="tool-card__foot">
              <span>{t.category}</span>
              <span className="tool-card__action">
                {t.filePath ? <>Descargar <Download /></> : <>Abrir <External width={16} height={16} /></>}
              </span>
            </span>
          </button>
        ))}
        {!loading && !tools.length && <p className="muted">{TOOLS.length ? 'No hay herramientas que coincidan con tu búsqueda.' : 'Todavía no hay herramientas publicadas.'}</p>}
      </div>
    </div>
  );
}
