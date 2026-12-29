import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime, fmtMoney } from '../../lib/format';
import { Kpi, Modal, Pill, State } from '../ui';
import { fetchSalesReps } from '../../crm/api';
import { useFunnels } from '../../funnels/FunnelContext';
import { StatusPill, WhatsAppButton } from '../../crm/components';
import { SegmentBadge } from '../../crm/segment';
import { AgendasCalendar, AppointmentDetail, type CalCloser } from './AgendasCalendar';
import { AppointmentStatus, callOutcome, countStates, fetchAllAppointments, fetchLeadRowsFor, isCancelled, markStep, moveAppointment, MovedPill, NextAction, routine, RoutineTrack, setAppointmentCloser, STEPS, stepAt, useNow, type GhlAppointment, type Step } from '../../crm/ghl';
import { Selector } from '@/admin/campos/Selector';

async function load() {
  const [appts, reps] = await Promise.all([fetchAllAppointments(), fetchSalesReps()]);
  const leads = await fetchLeadRowsFor([...new Set(appts.flatMap((a) => (a.lead_id ? [a.lead_id] : [])))]);
  return { appts, reps, leads };
}

type When = 'proximas' | 'pasadas' | 'todas';
type View = 'lista' | 'calendario';
/** Una cita sigue «próxima» hasta 2 horas después de empezar. */
const GRACE = 2 * 3_600_000;

/**
 * Módulo Agendas: las citas de los calendarios de GoHighLevel (por defecto el prioritario) con el
 * detalle de cada lead y la rutina del closer: cada etapa con su hora límite antes de la llamada.
 */
export default function AgendasPage() {
  const { funnel, funnelOf } = useFunnels();
  const { data, loading, error, reload } = useAsync(load, []);
  useLiveReload(['ghl_appointments', 'sales_calls'], reload, { delayMs: 1500 });
  const [when, setWhen] = useState<When>('proximas');
  const [pending, setPending] = useState<Step | 'atrasadas' | 'ahora' | null>(null);
  const [allCals, setAllCals] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Cambios ya guardados, para que el check se vea al instante sin esperar la recarga.
  const [local, setLocal] = useState<Record<string, GhlAppointment>>({});
  // Lista o calendario, y de quién es el calendario: quedan en la dirección para poder guardarla.
  const [params, setParams] = useSearchParams();
  const view: View = params.get('vista') === 'calendario' ? 'calendario' : 'lista';
  const calCloser: CalCloser = params.get('closer') || 'todas';
  const setParam = (k: string, v: string | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v) n.set(k, v);
      else n.delete(k);
      return n;
    }, { replace: true });
  const [openId, setOpenId] = useState<string | null>(null);
  // Movida pendiente de confirmar (se pide al arrastrar en el calendario o desde el detalle).
  const [pendingMove, setPendingMove] = useState<{ a: GhlAppointment; start: Date } | null>(null);

  const now = useNow();
  // Lo que devuelven las acciones no trae el resultado de la llamada: se conserva el de la carga.
  const all = (data?.appts ?? []).map((a) => local[a.id] && local[a.id].updated_at >= a.updated_at ? { ...local[a.id], sales_call: a.sales_call } : a);
  const isUpcoming = (a: GhlAppointment) => !a.start_at || Date.parse(a.start_at) >= now - GRACE;
  const leadOf = (a: GhlAppointment) => (a.lead_id ? data?.leads.get(a.lead_id) : undefined);
  // Cada espacio muestra las citas de su funnel, según el lead. Las que GHL manda sin un lead conocido no se
  // sabe de quién son: se avisan en los dos espacios y se ven aparte, para que ninguna quede sin atender.
  const deQuien = (a: GhlAppointment) => funnelOf(leadOf(a)?.launch_id)?.id ?? null;
  const visibles = all.filter((a) => (allCals || a.prioritario) && (cancelled || !isCancelled(a)));
  const sueltas = funnel ? visibles.filter((a) => !deQuien(a)) : [];
  const sueltasProximas = sueltas.filter(isUpcoming).length;
  const verSueltas = params.get('sin') === 'funnel' && sueltas.length > 0;
  const base = !funnel ? visibles : verSueltas ? sueltas : visibles.filter((a) => deQuien(a) === funnel.id);
  const upcoming = base.filter(isUpcoming);
  const q = query.trim().toLowerCase();
  const filtered = base
    .filter((a) => {
      if (!pending) return true;
      const steps = routine(a, now);
      if (pending === 'atrasadas') return steps.some((x) => x.state === 'vencida');
      if (pending === 'ahora') return steps.some((x) => x.state === 'ahora' || x.state === 'ya');
      return steps.length > 0 && !stepAt(a, pending);
    })
    .filter((a) => {
      if (!q) return true;
      const l = leadOf(a)?.lead;
      return `${a.full_name} ${a.email ?? ''} ${a.phone ?? ''} ${l?.full_name ?? ''} ${l?.email ?? ''} ${l?.phone ?? ''}`.toLowerCase().includes(q);
    });
  const rows = filtered.filter((a) => (when === 'todas' ? true : when === 'proximas' ? isUpcoming(a) : !isUpcoming(a)));
  if (when === 'pasadas') rows.reverse();
  const repName = (id: string | null) => (id ? data?.reps.find((r) => r.id === id)?.name ?? '—' : '—');
  // Closers activos de Equipo (más el ya elegido, aunque después lo hayan pausado o dado de baja).
  const closersFor = (current: string | null) =>
    (data?.reps ?? []).filter((r) => r.closer_status === 'activo' || r.id === current);
  // Citas próximas asignadas a cada closer (activos, más los que tengan alguna asignada).
  const perCloser = (data?.reps ?? [])
    .filter((r) => r.closer_status === 'activo' || upcoming.some((a) => a.closer_id === r.id))
    .map((r) => ({ rep: r, count: upcoming.filter((a) => a.closer_id === r.id).length }));
  const sinCloser = upcoming.filter((a) => !a.closer_id).length;
  // Citas que ya pasaron, con closer, y el closer todavía no cargó qué pasó.
  const sinResultado = base.filter((a) => callOutcome(a, now)?.pending).length;
  // Closers con calendario propio: los activos de Equipo y los que tengan alguna cita asignada.
  const calClosers = (data?.reps ?? [])
    .filter((r) => r.closer_status === 'activo' || base.some((a) => a.closer_id === r.id))
    .sort((x, y) => x.name.localeCompare(y.name, 'es'));
  const openAppt = openId ? all.find((a) => a.id === openId) : undefined;
  // Rutina de las próximas: etapas para hacer ahora, atrasadas y citas al día.
  const upRoutines = upcoming.map((a) => routine(a, now));
  const states = countStates(upRoutines);
  const alDia = upRoutines.filter((st) => st.length && !st.some((x) => x.state === 'vencida')).length;

  const toggle = async (a: GhlAppointment, s: Step) => {
    setBusy(`${a.id}:${s}`);
    setErr(null);
    try {
      const r = await markStep(a.id, s, !stepAt(a, s));
      setLocal((m) => ({ ...m, [a.id]: r }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const askMove = (a: GhlAppointment, start: Date) => {
    setErr(null);
    setOpenId(null);
    setPendingMove({ a, start });
  };

  const confirmMove = async () => {
    if (!pendingMove) return;
    const { a, start } = pendingMove;
    setBusy(`${a.id}:move`);
    setErr(null);
    try {
      const r = await moveAppointment(a.id, start);
      setLocal((m) => ({ ...m, [a.id]: r }));
      setPendingMove(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const pickCloser = async (a: GhlAppointment, closerId: string | null) => {
    setBusy(`${a.id}:closer`);
    setErr(null);
    try {
      const r = await setAppointmentCloser(a.id, closerId);
      setLocal((m) => ({ ...m, [a.id]: r }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="toolbar">
        <p className="muted">Citas del calendario prioritario de GoHighLevel. Llegan solas por el workflow de GHL; el closer marca cada etapa de la rutina antes de su hora límite.</p>
        <div className="toolbar__right">
          <input className="field field--search" type="search" placeholder="Buscar por nombre, email o teléfono…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>

      <State loading={loading} error={error}>
        {funnel && sueltas.length > 0 && (
          <div className="aviso">
            <p>{verSueltas
              ? <>Estás viendo las citas sin lead: no se sabe de qué funnel son.</>
              : <><strong>{sueltasProximas || sueltas.length}</strong> {(sueltasProximas || sueltas.length) === 1 ? 'cita' : 'citas'} {sueltasProximas ? 'por venir' : ''} sin lead: no se sabe de qué funnel {(sueltasProximas || sueltas.length) === 1 ? 'es' : 'son'}.</>}</p>
            <button type="button" className="btn btn--sm" onClick={() => setParam('sin', verSueltas ? null : 'funnel')}>{verSueltas ? `Volver a ${funnel.name}` : 'Verlas'}</button>
          </div>
        )}
        <div className="kpis kpis--4">
          <Kpi label="Próximas" value={upcoming.length} hint={`${alDia} con la rutina al día`} />
          <Kpi label="Para hacer ahora" value={states.ahora + states.ya} tone={states.ahora + states.ya ? 'warn' : 'ok'} hint={states.ya ? `${states.ya} de citas agendadas tarde` : 'Etapas abiertas, todavía en hora'} />
          <Kpi label="Atrasadas" value={states.vencida} tone={states.vencida ? 'bad' : 'ok'} hint="Etapas que pasaron su hora límite" />
          <Kpi label="Sin closer" value={sinCloser} tone={sinCloser ? 'warn' : 'ok'} hint="Citas próximas sin asignar" />
        </div>

        <div className="kpis kpis--4">
          {perCloser.map(({ rep, count }) => (
            <Kpi key={rep.id} label={`Asignadas a ${rep.name}`} value={count} hint="Citas próximas" />
          ))}
          <Kpi label="Sin resultado" value={sinResultado} tone={sinResultado ? 'warn' : 'ok'} hint="Ya pasaron y el closer no cargó qué pasó" />
        </div>

        <div className="toolbar">
          <div className="chips">
            <div className="seg" role="tablist" aria-label="Vista">
              {([['lista', 'Lista'], ['calendario', 'Calendario']] as [View, string][]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={view === k} className={`seg__opt${view === k ? ' is-on' : ''}`} onClick={() => setParam('vista', k === 'lista' ? null : k)}>{label}</button>
              ))}
            </div>
            {view === 'lista' && ([['proximas', 'Próximas'], ['pasadas', 'Ya pasaron'], ['todas', 'Todas']] as [When, string][]).map(([k, label]) => (
              <button key={k} className={`chip${when === k ? ' is-active' : ''}`} onClick={() => setWhen(k)}>{label}</button>
            ))}
          </div>
          <div className="filters">
            <Selector className="field field--select" value={pending ?? ''} onChange={(e) => setPending((e.target.value || null) as Step | 'atrasadas' | 'ahora' | null)} aria-label="Rutina">
              <option value="">Toda la rutina</option>
              <option value="atrasadas">Con etapas atrasadas</option>
              <option value="ahora">Con algo para hacer ahora</option>
              {STEPS.map((s) => <option key={s.key} value={s.key}>Falta: {s.long.toLowerCase()}</option>)}
            </Selector>
            <button type="button" className={`chip${cancelled ? ' is-active' : ''}`} onClick={() => setCancelled((c) => !c)}>Ver canceladas</button>
            <button type="button" className={`chip${allCals ? ' is-active' : ''}`} onClick={() => setAllCals((c) => !c)} title="Por defecto solo el calendario prioritario.">Todos los calendarios</button>
          </div>
        </div>
        {err && <p className="state--error">{err}</p>}

        {view === 'calendario' && (
          <AgendasCalendar
            appts={filtered}
            closers={calClosers}
            closer={calCloser}
            onCloser={(c) => setParam('closer', c === 'todas' ? null : c)}
            leadOf={leadOf}
            onOpen={(a) => setOpenId(a.id)}
            onMove={askMove}
          />
        )}

        {view === 'lista' && <State
          loading={false}
          error={null}
          empty={!rows.length}
          emptyState={base.length ? { title: 'Ninguna cita coincide', text: 'Probá con otra pestaña o filtro.' } : { title: 'Todavía no hay agendas', text: 'Llegan solas cuando alguien agenda en el calendario prioritario de GHL.' }}
        >
          <div className="glass table-wrap">
            <table className="table agendas-table">
              <thead>
                <tr>
                  <th>Cita</th>
                  <th>Lead</th>
                  <th>WhatsApp</th>
                  <th>Califica</th>
                  <th>SDR · closer</th>
                  <th>Estado</th>
                  <th>Rutina</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const r = leadOf(a);
                  return (
                    <tr key={a.id} className={isCancelled(a) ? 'is-off' : undefined}>
                      <td>
                        <div className="cell-main">{a.start_at ? fmtDateTime(a.start_at) : '—'}</div>
                        <div className="cell-sub"><AppointmentStatus a={a} /> <MovedPill a={a} /> {allCals && <span>{a.calendar_name}</span>}</div>
                      </td>
                      <td>
                        <div className="cell-main">
                          {r ? <Link to={`/admin/leads/${r.id}`}>{r.lead.full_name || a.full_name || '—'}</Link> : <span>{a.full_name || '—'}</span>}
                          {r && <span className="lead-badges"><SegmentBadge row={r} /></span>}
                          {!r && <Pill tone="warn">Sin lead</Pill>}
                        </div>
                        <div className="cell-sub">{r?.lead.email ?? a.email ?? '—'}</div>
                      </td>
                      <td><WhatsAppButton phone={r?.lead.phone ?? a.phone?.replace(/\D/g, '') ?? null} small /></td>
                      <td>
                        {r ? (
                          <>
                            <div>{r.califica ? <Pill tone="ok">Califica</Pill> : <span className="muted">No</span>}</div>
                            <div className="cell-sub">{r.inversion_meta ?? '—'}</div>
                          </>
                        ) : <span className="muted">—</span>}
                      </td>
                      <td>
                        <div>{r ? repName(r.lead.sdr_id) : '—'}</div>
                        <Selector
                          className={`field field--select field--sm agendas-closer${a.closer_id ? '' : ' is-empty'}`}
                          value={a.closer_id ?? ''}
                          disabled={busy === `${a.id}:closer`}
                          onChange={(e) => pickCloser(a, e.target.value || null)}
                          aria-label="Closer que la toma"
                          title={a.closer_id && a.closer_set_at ? `Elegido ${fmtDateTime(a.closer_set_at)}${a.closer_set_by ? ` · ${a.closer_set_by}` : ''}` : 'Elegí qué closer la toma'}
                        >
                          <option value="">Elegir closer…</option>
                          {closersFor(a.closer_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Selector>
                        {(() => {
                          const o = callOutcome(a, now);
                          return o && (
                            <div className="agendas-outcome" title={a.sales_call?.result_note ?? undefined}>
                              <Pill tone={o.tone}>{o.label}</Pill>
                              {a.sales_call?.result === 'cerro' && a.sales_call.amount_total != null && <span className="cell-sub">{fmtMoney(Number(a.sales_call.amount_total), a.sales_call.currency)}</span>}
                            </div>
                          );
                        })()}
                      </td>
                      <td>{r ? <StatusPill status={r.post_class_status} /> : <span className="muted">—</span>}</td>
                      <td className="agendas-table__routine">
                        <NextAction a={a} now={now} busy={busy} canEdit onToggle={toggle} />
                        <div className="agendas-routine__foot">
                          <RoutineTrack a={a} now={now} busy={busy} canEdit onToggle={toggle} />
                          <button type="button" className="link link--btn agendas-routine__open" onClick={() => setOpenId(a.id)}>Ver rutina</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginTop: 10 }}>Rutina de cada llamada: grupo, VSL y confirmación hasta 24 h antes; confirmación del día 4 h antes; seguimientos 2 h y 1 h antes; listo 20 min antes. Cada punto es una etapa (verde hecha, azul para hacer, amarillo hacer ya, rojo atrasada, gris todavía no): pasá el mouse para ver la hora límite y hacé clic para marcarla. Cada cambio queda en el historial del lead.</p>
        </State>}

        {openAppt && (
          <Modal title={leadOf(openAppt)?.lead.full_name || openAppt.full_name || 'Cita'} onClose={() => setOpenId(null)}>
            <AppointmentDetail
              a={openAppt}
              lead={leadOf(openAppt)}
              closers={closersFor(openAppt.closer_id)}
              repName={repName}
              busy={busy}
              onToggle={toggle}
              onCloser={pickCloser}
              onMove={askMove}
            />
            {err && <p className="state--error">{err}</p>}
          </Modal>
        )}

        {pendingMove && (() => {
          const { a, start } = pendingMove;
          const backToGhl = a.ghl_start_at ? Date.parse(a.ghl_start_at) === start.getTime() : false;
          return (
            <Modal title="¿Mover esta llamada?" onClose={() => { setPendingMove(null); setErr(null); }}>
              <div className="agcal-confirm">
                <p><strong>{leadOf(a)?.lead.full_name || a.full_name || 'Cita'}</strong>{a.closer_id ? ` · ${repName(a.closer_id)}` : ''}</p>
                <p>De <strong>{a.start_at ? fmtDateTime(a.start_at) : '—'}</strong> a <strong>{fmtDateTime(start.toISOString())}</strong></p>
                {backToGhl ? (
                  <p className="muted">Vuelve al horario que tiene en GoHighLevel.</p>
                ) : (
                  <p className="agcal-confirm__warn">
                    El cambio queda solo en el campus. GoHighLevel sigue con {a.ghl_start_at ? <>el {fmtDateTime(a.ghl_start_at)}</> : 'el horario original'}: al lead no le llega ningún aviso y los recordatorios de GHL salen a la hora vieja. Avisale vos al lead del nuevo horario. Si el lead reagenda en GHL, vale el horario de GHL.
                  </p>
                )}
                {err && <p className="state--error">{err}</p>}
                <div className="agcal-confirm__actions">
                  <button type="button" className="btn btn--ghost" onClick={() => { setPendingMove(null); setErr(null); }}>Cancelar</button>
                  <button type="button" className="btn btn--primary" disabled={busy === `${a.id}:move`} onClick={confirmMove}>{busy === `${a.id}:move` ? 'Moviendo…' : 'Mover'}</button>
                </div>
              </div>
            </Modal>
          );
        })()}
      </State>
    </>
  );
}
