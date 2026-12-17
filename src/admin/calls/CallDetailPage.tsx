import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { fmtDateTime } from '../../lib/format';
import { Pill, State } from '../ui';
import { ArrowLeft } from '../../components/Icons';
import Markdown from '../../components/Markdown';
import { SegmentBadge } from '../../crm/segment';
import { StatusPill, WhatsAppButton } from '../../crm/components';
import { callStart, fetchCall, fetchLeadsFor, fmtDuration, type FathomCall } from './api';
import CallAnalysisPanel from '../analisis/CallAnalysisPanel';

async function load(id: string) {
  const call = await fetchCall(id);
  const lead = call.lead_id ? (await fetchLeadsFor([call.lead_id])).get(call.lead_id) ?? null : null;
  return { call, lead };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Link a un momento de la grabación (Fathom acepta ?timestamp=segundos). */
const at = (c: FathomCall, s: number) => (c.url ? `${c.url}${c.url.includes('?') ? '&' : '?'}timestamp=${Math.floor(s)}` : undefined);
const toSec = (hms: string) => hms.split(':').reduce((t, n) => t * 60 + Number(n), 0);

/** Ficha de una llamada de Fathom: datos, resumen, tareas, destacados, invitados y transcripción. */
export default function CallDetailPage() {
  const { callId = '' } = useParams();
  const { data, loading, error } = useAsync(() => load(callId), [callId]);
  const [q, setQ] = useState('');

  return (
    <>
      <Link to="/admin/llamadas" className="back"><ArrowLeft width={16} height={16} /> Llamadas</Link>
      <State loading={loading} error={error}>
        {data && (() => {
          const { call: c, lead } = data;
          const lines = c.transcript ?? [];
          const needle = q.trim().toLowerCase();
          const shown = needle ? lines.filter((l) => `${l.speaker.display_name} ${l.text}`.toLowerCase().includes(needle)) : lines;
          return (
            <div className="two-col two-col--top call-detail">
              <div className="stack">
                <section className="glass panel">
                  <div className="call-detail__head">
                    <div>
                      <h1 className="call-detail__title">{c.title || c.meeting_title || 'Llamada sin título'}</h1>
                      <div className="muted">
                        {fmtDateTime(callStart(c))} · {fmtDuration(c.duration_sec)}
                        {c.recorded_by_name && ` · grabó ${c.recorded_by_name}`}
                        {c.meeting_type && ` · ${c.meeting_type}`}
                      </div>
                    </div>
                    <div className="call-detail__links">
                      {c.url && <a className="btn btn--primary" href={c.url} target="_blank" rel="noreferrer">Abrir en Fathom ↗</a>}
                      {c.share_url && <a className="btn btn--ghost" href={c.share_url} target="_blank" rel="noreferrer">Link para compartir ↗</a>}
                    </div>
                  </div>
                </section>

                <CallAnalysisPanel callId={c.id} />

                <section className="glass panel">
                  <h2 className="panel__title">Resumen{c.summary_template ? <span className="muted"> · {c.summary_template}</span> : null}</h2>
                  {c.summary_md ? <Markdown text={c.summary_md} /> : <p className="muted">Fathom todavía no generó el resumen.</p>}
                </section>

                {(c.action_items ?? []).length > 0 && (
                  <section className="glass panel">
                    <h2 className="panel__title">Tareas</h2>
                    <ul className="call-list">
                      {c.action_items.map((a, i) => (
                        <li key={i} className={a.completed ? 'is-done' : undefined}>
                          <span>{a.completed ? '✓' : '○'} {a.description}</span>
                          <span className="muted">
                            {a.assignee?.name && ` · ${a.assignee.name}`}
                            {a.recording_playback_url && <> · <a href={a.recording_playback_url} target="_blank" rel="noreferrer">{a.recording_timestamp}</a></>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {(c.highlights ?? []).length > 0 && (
                  <section className="glass panel">
                    <h2 className="panel__title">Momentos destacados</h2>
                    <ul className="call-list">
                      {c.highlights.map((h, i) => (
                        <li key={i}>
                          <Pill tone="accent">{h.type}</Pill> {h.summary ?? h.text}
                          <span className="muted"> · <a href={at(c, h.start_time)} target="_blank" rel="noreferrer">{clock(h.start_time)}</a></span>
                          {h.text && h.summary && h.text !== h.summary && <div className="muted call-list__quote">«{h.text}»</div>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="glass panel">
                  <div className="call-detail__tr-head">
                    <h2 className="panel__title">Transcripción{c.transcript_language ? <span className="muted"> · {c.transcript_language}</span> : null}</h2>
                    {lines.length > 0 && <input className="field field--search" type="search" placeholder="Buscar en la transcripción…" value={q} onChange={(e) => setQ(e.target.value)} />}
                  </div>
                  {!lines.length ? (
                    <p className="muted">Sin transcripción.</p>
                  ) : (
                    <div className="transcript">
                      {needle && <p className="muted">{shown.length} de {lines.length} líneas</p>}
                      {shown.map((l, i) => (
                        <div key={i} className="transcript__line">
                          <a className="transcript__time" href={at(c, toSec(l.timestamp))} target="_blank" rel="noreferrer">{l.timestamp}</a>
                          <div>
                            <strong>{l.speaker.display_name}</strong>
                            <p>{l.text}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <div className="stack">
                {lead && (
                  <section className="glass panel">
                    <h2 className="panel__title">Lead en la plataforma</h2>
                    <div className="cell-main">
                      <Link to={`/admin/leads/${lead.id}`}>{lead.lead.full_name || lead.lead.email}</Link>
                      <span className="lead-badges"><SegmentBadge row={lead} /></span>
                    </div>
                    <div className="muted">{lead.lead.email}</div>
                    <div className="call-detail__lead">
                      {lead.califica ? <Pill tone="ok">Califica</Pill> : <Pill tone="muted">No califica</Pill>}
                      <StatusPill status={lead.post_class_status} />
                      <WhatsAppButton phone={lead.lead.phone} small />
                    </div>
                    {lead.inversion_meta && <div className="muted">Inversión: {lead.inversion_meta}</div>}
                  </section>
                )}

                <section className="glass panel">
                  <h2 className="panel__title">Participantes</h2>
                  <ul className="call-list">
                    {(c.invitees ?? []).map((i, n) => (
                      <li key={n}>
                        <strong>{i.name || i.email || '—'}</strong> {i.is_external ? <Pill tone="accent">Externo</Pill> : <Pill tone="muted">Equipo</Pill>}
                        {i.email && <div className="muted">{i.email}</div>}
                      </li>
                    ))}
                    {!(c.invitees ?? []).length && <li className="muted">Sin invitados en el calendario.</li>}
                  </ul>
                </section>

                <section className="glass panel">
                  <h2 className="panel__title">Datos de la grabación</h2>
                  <dl className="call-facts">
                    <dt>Evento</dt><dd>{c.meeting_title ?? '—'}</dd>
                    <dt>Agendada</dt><dd>{c.scheduled_start_time ? `${fmtDateTime(c.scheduled_start_time)} – ${fmtDateTime(c.scheduled_end_time)}` : '—'}</dd>
                    <dt>Grabación</dt><dd>{c.recording_start_time ? `${fmtDateTime(c.recording_start_time)} – ${fmtDateTime(c.recording_end_time)}` : '—'}</dd>
                    <dt>Duración</dt><dd>{fmtDuration(c.duration_sec)}</dd>
                    <dt>Grabó</dt><dd>{c.recorded_by_name ?? '—'}{c.recorded_by_email ? ` (${c.recorded_by_email})` : ''}{c.recorded_by_team ? ` · ${c.recorded_by_team}` : ''}</dd>
                    <dt>Invitados</dt><dd>{c.invitees_type === 'one_or_more_external' ? 'Con externos' : c.invitees_type === 'only_internal' ? 'Solo del equipo' : '—'}</dd>
                    <dt>Videollamada</dt><dd>{c.meeting_url ? <a href={c.meeting_url} target="_blank" rel="noreferrer">Link de la reunión</a> : '—'}</dd>
                    <dt>ID en Fathom</dt><dd>{c.recording_id}</dd>
                    <dt>Llegó por</dt><dd>{c.source === 'webhook' ? 'Webhook (al terminar la llamada)' : 'Sincronización'} · {fmtDateTime(c.created_at)}</dd>
                  </dl>
                </section>

                {c.crm_matches && !c.crm_matches.error && ((c.crm_matches.contacts?.length ?? 0) + (c.crm_matches.companies?.length ?? 0) + (c.crm_matches.deals?.length ?? 0)) > 0 && (
                  <section className="glass panel">
                    <h2 className="panel__title">CRM</h2>
                    <ul className="call-list">
                      {c.crm_matches.contacts?.map((x, i) => <li key={`c${i}`}><a href={x.record_url} target="_blank" rel="noreferrer">{x.name}</a> <span className="muted">{x.email}</span></li>)}
                      {c.crm_matches.companies?.map((x, i) => <li key={`e${i}`}><a href={x.record_url} target="_blank" rel="noreferrer">{x.name}</a></li>)}
                      {c.crm_matches.deals?.map((x, i) => <li key={`d${i}`}><a href={x.record_url} target="_blank" rel="noreferrer">{x.name}</a> <span className="muted">US$ {x.amount}</span></li>)}
                    </ul>
                  </section>
                )}
              </div>
            </div>
          );
        })()}
      </State>
    </>
  );
}
