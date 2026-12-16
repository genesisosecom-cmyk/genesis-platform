import { useEffect, useMemo, useRef, useState } from 'react';
import { useContent } from '../content/ContentContext';
import { openFileOrLink } from '../content/files';
import ToolIcon from './ToolIcon';

const ALL = 'Todas';

/** El baúl de herramientas como una tienda de apps: buscador, categorías y fichas con el logo de cada herramienta. */
export default function ToolboxView() {
  const { tools: TOOLS, loading } = useContent();
  const [category, setCategory] = useState(ALL);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    TOOLS.forEach((t) => m.set(t.category, (m.get(t.category) ?? 0) + 1));
    return m;
  }, [TOOLS]);
  const categories = [ALL, ...counts.keys()];

  const q = query.trim().toLowerCase();
  const shown = TOOLS.filter((t) => (category === ALL || t.category === category) && (!q || `${t.name} ${t.description} ${t.category}`.toLowerCase().includes(q)));
  const groups = [...new Set(shown.map((t) => t.category))].map((c) => ({ c, items: shown.filter((t) => t.category === c) }));

  return (
    <div className="tbx">
      <div className="tbx__search">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Buscá entre ${TOOLS.length} herramientas`} aria-label="Buscar herramientas" />
        <kbd className="tbx__kbd">/</kbd>
      </div>

      <div className="tbx__cats" role="tablist" aria-label="Categorías">
        {categories.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={c === category} className={`tbx__cat${c === category ? ' is-on' : ''}`} onClick={() => setCategory(c)}>
            {c}
            <span className="tbx__cat-n">{c === ALL ? TOOLS.length : counts.get(c)}</span>
          </button>
        ))}
      </div>

      {groups.map(({ c, items }) => (
        <section key={c} className="tbx__group">
          <h2 className="tbx__group-title">{c}<span>{items.length}</span></h2>
          <div className="tbx__grid">
            {items.map((t) => (
              <button key={t.id} type="button" className="card spot tool" onClick={() => openFileOrLink(t)}>
                <ToolIcon tool={t} />
                <span className="tool__body">
                  <span className="tool__name">{t.name}</span>
                  {t.description && <span className="tool__desc">{t.description}</span>}
                </span>
                <span className="tool__foot">
                  <span className="tool__type">{t.type}</span>
                  <span className="tool__go">{t.filePath ? 'Descargar ↓' : 'Abrir ↗'}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!loading && !shown.length && (
        <div className="card tbx__empty">
          <p>{TOOLS.length ? 'No hay herramientas con esa búsqueda.' : 'Todavía no hay herramientas publicadas.'}</p>
          {TOOLS.length > 0 && <button type="button" className="btn btn--ghost" onClick={() => { setQuery(''); setCategory(ALL); }}>Ver todas</button>}
        </div>
      )}
    </div>
  );
}
