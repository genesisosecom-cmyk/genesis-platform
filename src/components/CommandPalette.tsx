import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useContent } from '../content/ContentContext';
import { PATH } from '../testbuilder/agents';

/**
 * Buscador del campus (Ctrl+K o Cmd+K): escribís y saltás a una sección, un módulo, una clase o un
 * agente del Test Builder. Estructura tomada del command palette de 21st.dev, con el estilo del campus.
 */
type Item = { id: string; group: string; label: string; hint?: string; to: string; words: string };

const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const SECCIONES: { label: string; to: string; hint: string }[] = [
  { label: 'Inicio', to: '/', hint: 'Qué hacer ahora' },
  { label: 'Tu avance', to: '/avance', hint: 'Cuánto llevás del programa' },
  { label: 'Módulos', to: '/modulos', hint: 'Todas las clases' },
  { label: 'Baúl de herramientas', to: '/herramientas', hint: 'Recursos y plantillas' },
  { label: 'Mi tienda', to: '/tienda', hint: 'Tu Shopify' },
  { label: 'Genesis AI', to: '/ia', hint: 'Preguntale al método' },
  { label: 'Test Builder', to: '/test-builder', hint: 'Tu test, paso a paso' },
  { label: 'Anuncios', to: '/anuncios', hint: 'Biblioteca de anuncios' },
];

export default function CommandPalette({ open, onClose, prefix = '' }: { open: boolean; onClose: () => void; prefix?: string }) {
  const navigate = useNavigate();
  const { modules } = useContent();
  const [q, setQ] = useState('');
  const [on, setOn] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = SECCIONES.map((s) => ({ id: `s:${s.to}`, group: 'Secciones', label: s.label, hint: s.hint, to: s.to, words: norm(`${s.label} ${s.hint}`) }));
    for (const a of PATH) {
      out.push({ id: `a:${a.id}`, group: 'Agentes del Test Builder', label: `${String(a.order).padStart(2, '0')} · ${a.name}`, hint: a.tagline, to: `/test-builder?agente=${a.id}`, words: norm(`${a.name} ${a.tagline} agente paso ${a.order}`) });
    }
    for (const m of modules ?? []) {
      out.push({ id: `m:${m.id}`, group: 'Módulos', label: `Módulo ${m.number} · ${m.title}`, to: `/modulos/${m.id}`, words: norm(`modulo ${m.number} ${m.title}`) });
      for (const l of m.lessons) {
        if (!l.published) continue;
        out.push({ id: `l:${m.id}:${l.id}`, group: 'Clases', label: l.title, hint: `Módulo ${m.number}`, to: `/modulos/${m.id}/${l.id}`, words: norm(`${l.title} ${m.title} clase`) });
      }
    }
    return out;
  }, [modules]);

  const found = useMemo(() => {
    const t = norm(q.trim());
    if (!t) return items.filter((i) => i.group === 'Secciones' || i.group === 'Agentes del Test Builder');
    const parts = t.split(/\s+/);
    return items
      .filter((i) => parts.every((p) => i.words.includes(p)))
      .sort((a, b) => Number(!norm(a.label).startsWith(parts[0])) - Number(!norm(b.label).startsWith(parts[0])))
      .slice(0, 40);
  }, [items, q]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setOn(0);
    const t = window.setTimeout(() => input.current?.focus(), 10);
    return () => window.clearTimeout(t);
  }, [open]);
  useEffect(() => { setOn(0); }, [q]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${on}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [on]);

  if (!open) return null;

  const go = (i: Item | undefined) => {
    if (!i) return;
    onClose();
    navigate(prefix + i.to);
  };
  let last = '';

  return (
    <div className="cmdk" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmdk__box" role="dialog" aria-modal="true" aria-label="Buscar en el campus">
        <div className="cmdk__field">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscá un módulo, una clase o un agente"
            aria-label="Buscar"
            aria-controls="cmdk-list"
            aria-activedescendant={found[on] ? `cmdk-${on}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setOn((n) => Math.min(found.length - 1, n + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setOn((n) => Math.max(0, n - 1)); }
              else if (e.key === 'Enter') { e.preventDefault(); go(found[on]); }
              else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk__list" id="cmdk-list" role="listbox" ref={list}>
          {found.length === 0 && <p className="cmdk__empty">No encontré nada con "{q}". Probá con otra palabra.</p>}
          {found.map((i, n) => {
            const head = i.group !== last ? i.group : null;
            last = i.group;
            return (
              <div key={i.id}>
                {head && <p className="cmdk__group">{head}</p>}
                <button type="button" id={`cmdk-${n}`} data-i={n} role="option" aria-selected={n === on} className={`cmdk__item${n === on ? ' is-on' : ''}`}
                  onMouseMove={() => n !== on && setOn(n)} onClick={() => go(i)}>
                  <span className="cmdk__label">{i.label}</span>
                  {i.hint && <span className="cmdk__hint">{i.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <p className="cmdk__foot"><kbd>↑</kbd><kbd>↓</kbd> para moverte · <kbd>Enter</kbd> para abrir</p>
      </div>
    </div>
  );
}

