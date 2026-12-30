import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useRealtime } from '../../lib/realtime';
import { ArrowLeft } from '../../components/Icons';
import { ETAPAS, fechaCorta, fetchAnalisis, fetchPieza, fetchScripts, guardarFicha, llamar, momento, nombreDe, ORIGEN, type Chat, type Etapa } from './api';
import { Avatar } from './partes';
import EnLeads from './EnLeads';
import { Lectura } from './Lectura';

/** Lo que se sabe del lead: de dónde vino, en qué etapa está, las notas y, para el admin, qué leyó la IA. */
export default function Ficha({ chat, admin, onClose, onCambio }: { chat: Chat; admin: boolean; onClose: () => void; onCambio: () => void }) {
  const [notas, setNotas] = useState(chat.notas);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const { data: pieza } = useAsync(() => (chat.origen_pieza && admin ? fetchPieza(chat.origen_pieza) : Promise.resolve(null)), [chat.origen_pieza, admin]);
  const guardar = async (p: Parameters<typeof guardarFicha>[1]) => {
    setError(null);
    try { await guardarFicha(chat.id, p); onCambio(); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  // Las notas se guardan solas al dejar de escribir y al cerrar.
  const ultimas = useRef(chat.notas);
  const pendiente = useRef(chat.notas);
  pendiente.current = notas;
  // Si la cambiaron desde Leads y acá nadie está escribiendo, se muestra la nueva.
  useEffect(() => {
    if (chat.notas === ultimas.current || pendiente.current !== ultimas.current) return;
    ultimas.current = chat.notas;
    setNotas(chat.notas);
  }, [chat.notas]);
  useEffect(() => {
    if (notas === ultimas.current) return;
    setGuardado(false);
    const t = window.setTimeout(async () => { if (await guardar({ notas })) { ultimas.current = notas; setGuardado(true); } }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notas]);
  useEffect(() => () => { if (pendiente.current !== ultimas.current) void guardarFicha(chat.id, { notas: pendiente.current }).then(onCambio).catch(() => undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <aside className="dm-ficha" aria-label={`Ficha de ${nombreDe(chat)}`}>
      <header className="dm-ficha__top"><button type="button" className="dm-ico" onClick={onClose} aria-label="Cerrar la ficha"><ArrowLeft width={22} height={22} /></button><strong>Ficha</strong></header>
      <div className="dm-ficha__cuerpo">
        <div className="dm-ficha__quien"><Avatar chat={chat} size={64} /><div><strong>{nombreDe(chat)}</strong>{chat.usuario && <span>@{chat.usuario}</span>}<span>{[chat.seguidores !== null && `${chat.seguidores.toLocaleString('es-AR')} seguidores`, chat.sigue === true ? 'sigue la cuenta' : chat.sigue === false ? 'no sigue la cuenta' : null].filter(Boolean).join(' · ')}</span></div></div>

        <section>
          <h3>Etapa</h3>
          <div className="dm-etapas" role="group" aria-label="Etapa">
            {(Object.keys(ETAPAS) as Etapa[]).map((e) => <button key={e} type="button" className={`chip chip--sm${chat.etapa === e ? ' is-active' : ''}`} aria-pressed={chat.etapa === e} onClick={() => void guardar({ etapa: e })}>{ETAPAS[e]}</button>)}
          </div>
        </section>
        <dl className="dm-datos">
          <div><dt>Vino de</dt><dd>{chat.origen ? ORIGEN[chat.origen] : 'Sin dato'}{chat.origen_palabra && <> con "{chat.origen_palabra}"</>}{pieza && <small>{pieza.url ? <a href={pieza.url} target="_blank" rel="noreferrer">{pieza.title}</a> : pieza.title}</small>}</dd></div>
          {chat.empezo_en && <div><dt>Primer mensaje</dt><dd>{momento(chat.empezo_en)}</dd></div>}
          {chat.link_enviado_en && <div><dt>Link de agenda</dt><dd>{momento(chat.link_enviado_en)}</dd></div>}
          {chat.agendo_en && <div><dt>Agendó</dt><dd>{momento(chat.agendo_en)}</dd></div>}
        </dl>
        <section>
          <h3><label htmlFor="dm-notas">Notas</label>{guardado && <small>Guardadas</small>}</h3>
          <textarea id="dm-notas" className="field" rows={3} maxLength={4000} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Qué vende, cuánto factura, qué lo frena" />
        </section>
        {error && <p className="state--error">{error}</p>}
        <EnLeads chat={chat} admin={admin} onCambio={onCambio} />
        {admin && <Analizado chat={chat} />}
        <button type="button" className="btn dm-ficha__arch" onClick={() => void guardar({ archivada: !chat.archivada })}>{chat.archivada ? 'Volver a la bandeja' : 'Archivar'}</button>
      </div>
    </aside>
  );
}

function Analizado({ chat }: { chat: Chat }) {
  const { data: a, reload } = useAsync(() => fetchAnalisis(chat.id), [chat.id]);
  const { data: scripts } = useAsync(fetchScripts, []);
  const [pidiendo, setPidiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useRealtime([{ table: 'dm_analisis', filter: `conversacion_id=eq.${chat.id}` }], reload);
  const pedir = async () => {
    setPidiendo(true);
    setError(null);
    try { await llamar('analizar', { chat: chat.id }); } catch (e) { setError((e as Error).message); }
    setPidiendo(false);
    reload();
  };
  const corriendo = pidiendo || a?.estado === 'analizando';
  const viejo = a?.estado === 'listo' && a.hasta && chat.ultimo_en && Date.parse(a.hasta) < Date.parse(chat.ultimo_en) - 1000;
  return (
    <section className="dm-leido">
      <h3>Lectura de la IA{a?.analizado_en && <small>{fechaCorta(a.analizado_en)}</small>}</h3>
      {a?.resultado && a.estado !== 'error' && <Lectura a={a} script={scripts?.find((s) => s.id === a.script_id) ?? null} corta />}
      {(error || a?.estado === 'error') && <p className="state--error">{error ?? a?.error}</p>}
      {!a?.resultado && !error && a?.estado !== 'error' && <p className="muted">Todavía no se analizó.</p>}
      {viejo && <p className="muted">Hay mensajes nuevos desde este análisis.</p>}
      <div className="dm-leido__pie">
        <button type="button" className="btn btn--sm" disabled={corriendo} onClick={() => void pedir()}>{corriendo ? 'Analizando…' : a?.resultado ? 'Analizar de nuevo' : 'Analizar este chat'}</button>
        <Link className="link" to="/admin/organico/dm/analisis">Ver todos</Link>
      </div>
    </section>
  );
}
