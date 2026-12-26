import { useEffect, useMemo, useRef, useState } from 'react';
import { borrarConversacion, listarConversaciones, porFecha, type Conversacion } from './conversaciones';

/**
 * El historial: un panel que se abre desde la derecha (no un segundo menú fijo). Buscar, abrir,
 * empezar una nueva y borrar. Renombrar no está porque la base no guarda títulos: el título es la primera pregunta.
 */
export default function Historial({ abierto, onCerrar, actual, onAbrir, onNueva, demo, recargar }: {
  abierto: boolean;
  onCerrar: () => void;
  actual: string;
  onAbrir: (id: string) => void;
  onNueva: () => void;
  demo?: Conversacion[];
  /** Cambia cuando hay que volver a leer la lista (por ejemplo, al terminar una respuesta). */
  recargar: number;
}) {
  const [lista, setLista] = useState<Conversacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [borrando, setBorrando] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const buscar = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!abierto) return;
    if (demo) { setLista(demo); return; }
    let cancel = false;
    setError(null);
    listarConversaciones().then((l) => !cancel && setLista(l)).catch((e) => !cancel && setError(e instanceof Error ? e.message : 'No se pudo leer el historial.'));
    return () => { cancel = true; };
  }, [abierto, recargar, demo]);

  useEffect(() => {
    if (!abierto) { setConfirmar(null); setQ(''); return; }
    const t = window.setTimeout(() => buscar.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCerrar(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, [abierto, onCerrar]);

  const grupos = useMemo(() => {
    const t = q.trim().toLowerCase();
    const l = (lista ?? []).filter((c) => !t || c.titulo.toLowerCase().includes(t));
    return porFecha(l);
  }, [lista, q]);

  const borrar = async (id: string) => {
    setBorrando(id);
    try {
      if (!demo) await borrarConversacion(id);
      setLista((l) => (l ?? []).filter((c) => c.id !== id));
      if (id === actual) onNueva();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar.');
    } finally {
      setBorrando(null);
      setConfirmar(null);
    }
  };

  return (
    <>
      <div className={`gai-hist__scrim${abierto ? ' is-open' : ''}`} onClick={onCerrar} aria-hidden="true" />
      <aside ref={panel} className={`gai-hist${abierto ? ' is-open' : ''}`} aria-label="Historial de conversaciones" aria-hidden={!abierto} {...(!abierto ? { inert: '' } : {})}>
        <div className="gai-hist__top">
          <h2 className="gai-hist__title">Historial</h2>
          <button type="button" className="gai-icon" onClick={onCerrar} aria-label="Cerrar el historial" title="Cerrar (Esc)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <label className="gai-hist__search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input ref={buscar} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar conversaciones" aria-label="Buscar conversaciones" />
        </label>
        <button type="button" className="gai-hist__new" onClick={() => { onNueva(); onCerrar(); }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Nuevo chat
        </button>
        <div className="gai-hist__list">
          {error && <p className="gai-hist__empty" role="status">{error}</p>}
          {!error && lista === null && <p className="gai-hist__empty">Cargando…</p>}
          {!error && lista !== null && grupos.length === 0 && <p className="gai-hist__empty">{q ? 'No hay conversaciones con eso.' : 'Todavía no tenés conversaciones.'}</p>}
          {grupos.map((g) => (
            <section key={g.titulo} className="gai-hist__group">
              <h3>{g.titulo}</h3>
              <ul>
                {g.items.map((c) => (
                  <li key={c.id} className={c.id === actual ? 'is-current' : ''}>
                    {confirmar === c.id ? (
                      <div className="gai-hist__confirm" role="group" aria-label="Confirmar borrado">
                        <span>¿Borrar esta conversación?</span>
                        <button type="button" className="gai-hist__yes" onClick={() => void borrar(c.id)} disabled={borrando === c.id}>{borrando === c.id ? 'Borrando…' : 'Borrar'}</button>
                        <button type="button" className="gai-hist__no" onClick={() => setConfirmar(null)}>Cancelar</button>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="gai-hist__item" onClick={() => { onAbrir(c.id); onCerrar(); }} aria-current={c.id === actual ? 'true' : undefined} title={c.titulo}>
                          <span>{c.titulo}</span>
                        </button>
                        <button type="button" className="gai-hist__del" onClick={() => setConfirmar(c.id)} aria-label={`Borrar la conversación ${c.titulo}`} title="Borrar">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>
    </>
  );
}
