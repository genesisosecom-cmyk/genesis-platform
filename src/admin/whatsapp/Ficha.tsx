import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from '../../components/Icons';
import { useAsync } from '../../lib/useAsync';
import { useRealtime } from '../../lib/realtime';
import { fechaCorta, momento } from '../dm/api';
import { Lectura } from '../dm/Lectura';
import { Avatar } from '../dm/partes';
import { ETAPAS, fetchAnalisis, fetchDesdeInstagram, fetchLeadDelChat, fetchScripts, guardarFicha, llamar, nombreDe, paraAvatar, telefonoLindo, type Chat, type Etapa } from './api';

/** Lo que se sabe del lead: en qué etapa está, las notas y quién es en Leads. */
export default function Ficha({ chat, agendar = 0, admin, onClose, onCambio }: { chat: Chat; agendar?: number; admin: boolean; onClose: () => void; onCambio: () => void }) {
  const [notas, setNotas] = useState(chat.notas);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const { data: lead, error: noLee } = useAsync(() => fetchLeadDelChat(chat.id), [chat.id, chat.lead_id]);
  const { data: ig } = useAsync(async () => (chat.lead_id ? (await fetchDesdeInstagram([chat.id]))[0] ?? null : null), [chat.id, chat.lead_id]);
  const guardar = async (p: Parameters<typeof guardarFicha>[1]) => {
    setError(null);
    try { await guardarFicha(chat.id, p); onCambio(); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  // Las notas se guardan solas al dejar de escribir y al cerrar.
  const ultimas = useRef(chat.notas);
  const pendiente = useRef(chat.notas);
  pendiente.current = notas;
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
        <div className="dm-ficha__quien"><Avatar chat={paraAvatar(chat)} size={64} /><div><strong>{nombreDe(chat)}</strong>{chat.telefono && <span>{telefonoLindo(chat.telefono)}</span>}{chat.usuario && <span>{chat.usuario}</span>}</div></div>

        <Agendar chat={chat} lead={lead?.nombre ?? null} enfocar={agendar} onGuardar={(contacto) => guardar({ contacto })} />

        <section>
          <h3>Etapa</h3>
          <div className="dm-etapas" role="group" aria-label="Etapa">
            {(Object.keys(ETAPAS) as Etapa[]).map((e) => <button key={e} type="button" className={`chip chip--sm${chat.etapa === e ? ' is-active' : ''}`} aria-pressed={chat.etapa === e} onClick={() => void guardar({ etapa: e })}>{ETAPAS[e]}</button>)}
          </div>
        </section>
        <dl className="dm-datos">
          {ig && <div><dt>Vino de</dt><dd><Link to={`/admin/organico/dm?chat=${encodeURIComponent(ig.dm_id)}`}>Instagram{ig.usuario ? ` @${ig.usuario}` : ''}</Link><small>primer mensaje {momento(ig.empezo_en).toLowerCase()}</small></dd></div>}
          {chat.empezo_en && <div><dt>Primer mensaje</dt><dd>{momento(chat.empezo_en)}</dd></div>}
          {chat.link_enviado_en && <div><dt>Link de agenda</dt><dd>{momento(chat.link_enviado_en)}</dd></div>}
          {chat.agendo_en && <div><dt>Agendó</dt><dd>{momento(chat.agendo_en)}</dd></div>}
        </dl>
        <section>
          <h3><label htmlFor="wa-notas">Notas</label>{guardado && <small>Guardadas</small>}</h3>
          <textarea id="wa-notas" className="field" rows={3} maxLength={4000} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Qué vende, cuánto factura, qué lo frena" />
        </section>
        {error && <p className="state--error">{error}</p>}

        <section className="dm-lead">
          <h3>Lead{lead?.id && admin && <small><Link to={`/admin/leads/${lead.id}`}>Ver en Leads</Link></small>}</h3>
          {noLee && <p className="state--error">{noLee}</p>}
          {lead === null && <p className="muted">{chat.telefono ? 'Ese teléfono no está en Leads.' : 'No compartió su teléfono, así que no se puede buscar en Leads.'}</p>}
          {lead && (
            <dl className="dm-datos">
              <div><dt>Nombre</dt><dd>{lead.nombre || '—'}</dd></div>
              {lead.etapa && <div><dt>Etapa en Leads</dt><dd>{lead.etapa}{lead.lanzamiento && <small>{lead.lanzamiento}</small>}</dd></div>}
              {lead.fuente && <div><dt>Vino de</dt><dd>{lead.fuente}</dd></div>}
              {lead.email && <div><dt>Mail</dt><dd>{lead.email}</dd></div>}
              {lead.instagram && <div><dt>Instagram</dt><dd>@{lead.instagram}</dd></div>}
            </dl>
          )}
        </section>
        {admin && !chat.grupo && <Analizado chat={chat} />}
        <button type="button" className="btn dm-ficha__arch" onClick={() => void guardar({ archivada: !chat.archivada })}>{chat.archivada ? 'Volver a la bandeja' : 'Archivar'}</button>
      </div>
    </aside>
  );
}

/** El nombre con que se agenda a la persona, como en el celular. Se guarda al salir del campo o con Enter. */
function Agendar({ chat, lead, enfocar, onGuardar }: { chat: Chat; lead: string | null; enfocar: number; onGuardar: (contacto: string) => Promise<boolean> }) {
  const [v, setV] = useState(chat.contacto ?? '');
  const [estado, setEstado] = useState<'nada' | 'guardando' | 'guardado'>('nada');
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { setV(chat.contacto ?? ''); }, [chat.contacto]);
  useEffect(() => { if (enfocar) { campo.current?.focus(); campo.current?.select(); } }, [enfocar]);
  const guardar = async (x: string) => {
    const limpio = x.trim().replace(/\s+/g, ' ');
    if (limpio === (chat.contacto ?? '')) return;
    setEstado('guardando');
    setEstado((await onGuardar(limpio)) ? 'guardado' : 'nada');
  };
  const sugerido = lead && lead.trim() && lead.trim() !== chat.contacto ? lead.trim() : chat.nombre && !chat.contacto ? chat.nombre : null;
  return (
    <section>
      <h3><label htmlFor="wa-contacto">Agendado como</label>{estado === 'guardado' && <small>Guardado</small>}</h3>
      <input id="wa-contacto" ref={campo} className="field" maxLength={80} value={v} placeholder={chat.nombre || 'Nombre y apellido'} disabled={estado === 'guardando'}
        onChange={(e) => { setV(e.target.value); setEstado('nada'); }} onBlur={() => void guardar(v)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') setV(chat.contacto ?? ''); }} />
      {sugerido && v.trim() !== sugerido && <p className="muted"><button type="button" className="link" onClick={() => { setV(sugerido); void guardar(sugerido); }}>Usar "{sugerido}"</button>{lead && sugerido === lead.trim() ? ', como está en Leads' : ', el nombre de su perfil'}</p>}
      {!sugerido && !chat.contacto && <p className="muted">Se ve en la lista y en el chat en lugar del número. Lo ve todo el equipo.</p>}
    </section>
  );
}

/** La lectura de la IA de este chat, solo para admins. */
function Analizado({ chat }: { chat: Chat }) {
  const { data: a, reload } = useAsync(() => fetchAnalisis(chat.id), [chat.id]);
  const { data: scripts } = useAsync(fetchScripts, []);
  const [pidiendo, setPidiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useRealtime([{ table: 'wa_analisis', filter: `conversacion_id=eq.${chat.id}` }], reload);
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
        <Link className="link" to="/admin/organico/whatsapp/analisis">Ver todos</Link>
      </div>
    </section>
  );
}
