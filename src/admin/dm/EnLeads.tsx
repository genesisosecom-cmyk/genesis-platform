import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { Field } from '../ui';
import { fetchLeadDelChat, guardarContacto, marcarLead, type Chat } from './api';

/** El lead de este chat: su mail y WhatsApp, y si corresponde que esté en Leads. */
export default function EnLeads({ chat, admin, onCambio }: { chat: Chat; admin: boolean; onCambio: () => void }) {
  const { data: lead, error: noLee, loading, reload } = useAsync(() => fetchLeadDelChat(chat.id), [chat.id, chat.lead_id, chat.es_lead]);
  const [email, setEmail] = useState('');
  const [tel, setTel] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const guardadoTel = lead?.telefono ? `+${lead.telefono}` : '';
  useEffect(() => { setEmail(lead?.email ?? ''); setTel(guardadoTel); }, [lead?.id, lead?.email, guardadoTel]);
  const nuevo = (v: string, antes: string) => v.trim() !== '' && v.trim() !== antes;
  const cambio = Boolean(lead) && (nuevo(email, lead?.email ?? '') || nuevo(tel, guardadoTel));

  const hacer = async (f: () => Promise<string | null>) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try { setAviso(await f()); reload(); onCambio(); } catch (e) { setError((e as Error).message); }
    setOcupado(false);
  };
  const guardar = (e: FormEvent) => {
    e.preventDefault();
    if (cambio) void hacer(async () => ((await guardarContacto(chat.id, email, tel)).unido ? 'Ya estaba cargado con ese dato: quedó en un solo lead.' : 'Guardado.'));
  };

  return (
    <section className="dm-lead">
      <h3>Lead{lead && admin && <small><Link to={`/admin/organico/leads?lead=${lead.id}`}>Ver en Leads</Link></small>}</h3>
      {noLee && <p className="state--error">{noLee}</p>}
      {!loading && !noLee && !lead && (
        <>
          <p className="muted">{chat.es_lead === false ? 'Lo marcaron como que no es un lead.' : chat.ultimo_lead_en ? 'Este chat no está en Leads.' : 'Todavía no escribió, así que no está en Leads. Cuando escriba, entra solo.'}</p>
          <button type="button" className="btn" disabled={ocupado} onClick={() => void hacer(async () => { await marcarLead(chat.id, true); return null; })}>{ocupado ? 'Sumando…' : 'Sumar a Leads'}</button>
        </>
      )}
      {lead && (
        <form onSubmit={guardar}>
          <Field label="Mail"><input className="field" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Si te lo pasa, cargalo acá" /></Field>
          <Field label="WhatsApp"><input className="field" type="tel" autoComplete="off" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="+54 9 11 2345 6789" /></Field>
          <p className="muted">Con el mail o el WhatsApp, su agenda se une sola a este lead.</p>
          {lead.duplicado && <p className="dm-pie__aviso es-ojo">Puede ser alguien que ya está cargado con otro Instagram.</p>}
          <div className="dm-lead__pie">
            {cambio && <button className="btn btn--primary" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>}
            <button type="button" className="btn btn--ghost" disabled={ocupado} onClick={() => void hacer(async () => { await marcarLead(chat.id, false); return null; })}>No es un lead</button>
          </div>
        </form>
      )}
      <p role="status" className={aviso ? 'muted' : undefined}>{aviso}</p>
      {error && <p className="state--error">{error}</p>}
    </section>
  );
}
