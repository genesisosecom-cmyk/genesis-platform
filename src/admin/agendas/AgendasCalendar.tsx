import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { fmtDateTime } from '../../lib/format';
import { Pill } from '../ui';
import type { SalesRep } from '../../lib/types';
import type { LeadRow } from '../../crm/api';
import { StatusPill, WhatsAppButton } from '../../crm/components';
import { SegmentBadge } from '../../crm/segment';
import { AppointmentStatus, isCancelled, STEPS, stepAt, stepBy, type GhlAppointment, type Step } from '../../crm/ghl';

/** Qué calendario se mira: todas las citas, las de un closer o las que no tienen closer. */
export type CalCloser = 'todas' | 'sin' | string;
type Range = 'semana' | 'mes';

const HOUR_PX = 52;
/** Si GHL no manda la hora de fin, la cita ocupa 45 minutos. */
const DEFAULT_MIN = 45;
const DAY_MS = 86_400_000;

const fmtTime = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' });
const fmtWeekday = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
const fmtShort = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });
const fmtMonth = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const mondayOf = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const startOf = (a: GhlAppointment) => new Date(a.start_at!);
const endOf = (a: GhlAppointment) => {
  const s = Date.parse(a.start_at!);
  const e = a.end_at ? Date.parse(a.end_at) : NaN;
  return new Date(e > s ? e : s + DEFAULT_MIN * 60_000);
};

/**
 * Lugar de cada cita dentro de su día: las que se pisan van lado a lado.
 * Devuelve la columna de cada cita y cuántas columnas tiene su grupo.
 */
function layoutDay(list: GhlAppointment[]) {
  const sorted = [...list].sort((a, b) => a.start_at!.localeCompare(b.start_at!));
  const out = new Map<string, { col: number; cols: number }>();
  let group: { a: GhlAppointment; col: number }[] = [];
  let colEnds: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    for (const g of group) out.set(g.a.id, { col: g.col, cols: colEnds.length });
    group = [];
    colEnds = [];
  };
  for (const a of sorted) {
    const s = startOf(a).getTime();
    const e = endOf(a).getTime();
    if (s >= groupEnd) flush();
    let col = colEnds.findIndex((end) => end <= s);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(e);
    } else colEnds[col] = e;
    group.push({ a, col });
    groupEnd = Math.max(groupEnd === -Infinity ? e : groupEnd, e);
  }
  flush();
  return out;
}

/**
 * Calendario de las citas de Agendas: semana (con horas) o mes. Se puede ver el general (todas
 * las citas, cada closer con su color) o el de un closer.
 */
export function AgendasCalendar({ appts, closers, closer, onCloser, leadOf, onOpen }: {
  appts: GhlAppointment[];
  /** Closers con pestaña propia, en el orden en que se muestran. Definen también los colores. */
  closers: SalesRep[];
  closer: CalCloser;
  onCloser: (c: CalCloser) => void;
  leadOf: (a: GhlAppointment) => LeadRow | undefined;
  onOpen: (a: GhlAppointment) => void;
}) {
  const [range, setRange] = useState<Range>('semana');
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  // Reloj para la línea de «ahora» (se mueve cada minuto).
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const colorOf = (a: GhlAppointment) => {
    const i = closers.findIndex((c) => c.id === a.closer_id);
    return i === -1 ? (a.closer_id ? 'otro' : 'sin') : String(i % 6);
  };
  const closerName = (a: GhlAppointment) => (a.closer_id ? closers.find((c) => c.id === a.closer_id)?.name ?? 'Otro closer' : 'Sin closer');
  const nameOf = (a: GhlAppointment) => leadOf(a)?.lead.full_name || a.full_name || a.email || '—';

  const dated = appts.filter((a) => a.start_at);
  const mine = dated.filter((a) => (closer === 'todas' ? true : closer === 'sin' ? !a.closer_id : a.closer_id === closer));

  // Días a mostrar.
  const days = useMemo(() => {
    if (range === 'semana') {
      const m = mondayOf(anchor);
      return Array.from({ length: 7 }, (_, i) => addDays(m, i));
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = mondayOf(first);
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    const weeks = Math.ceil(((last.getTime() - start.getTime()) / DAY_MS + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  }, [range, anchor]);
  const from = days[0];
  const to = addDays(days[days.length - 1], 1);
  const inView = (a: GhlAppointment) => startOf(a) >= from && startOf(a) < to;
  const byDay = useMemo(() => {
    const m = new Map<string, GhlAppointment[]>();
    for (const a of mine) {
      const k = dayKey(startOf(a));
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    for (const list of m.values()) list.sort((a, b) => a.start_at!.localeCompare(b.start_at!));
    return m;
  }, [mine]);

  const move = (n: number) =>
    setAnchor((d) => (range === 'semana' ? addDays(d, 7 * n) : new Date(d.getFullYear(), d.getMonth() + n, 1)));
  const label = range === 'semana'
    ? `${fmtShort.format(days[0])} – ${fmtShort.format(days[6])} ${days[6].getFullYear()}`
    : fmtMonth.format(anchor);

  // Cuántas citas (no canceladas) tiene cada pestaña en lo que se ve.
  const visible = dated.filter((a) => inView(a) && !isCancelled(a));
  const count = (c: CalCloser) => visible.filter((a) => (c === 'todas' ? true : c === 'sin' ? !a.closer_id : a.closer_id === c)).length;
  const tabs: [CalCloser, string][] = [['todas', 'General'], ...closers.map((c): [CalCloser, string] => [c.id, c.name]), ['sin', 'Sin closer']];

  // Horas de la grilla semanal: de 8 a 22, o más si hay citas antes o después.
  const weekAppts = mine.filter(inView);
  const firstHour = Math.min(8, ...weekAppts.map((a) => startOf(a).getHours()));
  const lastHour = Math.max(22, ...weekAppts.map((a) => Math.ceil((endOf(a).getHours() * 60 + endOf(a).getMinutes()) / 60)));
  const hours = Array.from({ length: Math.min(24, lastHour) - firstHour }, (_, i) => firstHour + i);
  const todayKey = dayKey(now);

  const chip = (a: GhlAppointment, style?: CSSProperties, compact?: boolean) => (
    <button
      key={a.id}
      type="button"
      style={style}
      className={`agcal__ev agcal__ev--c${colorOf(a)}${isCancelled(a) ? ' is-off' : ''}${compact ? ' agcal__ev--compact' : ''}`}
      onClick={() => onOpen(a)}
      title={`${fmtTime.format(startOf(a))} · ${nameOf(a)} · ${closerName(a)}`}
    >
      <span className="agcal__ev-time">{fmtTime.format(startOf(a))}</span>
      <span className="agcal__ev-who">{nameOf(a)}</span>
      {!compact && closer === 'todas' && <span className="agcal__ev-closer">{closerName(a)}</span>}
    </button>
  );

  return (
    <section className="agcal">
      <div className="agcal__bar">
        <div className="seg" role="tablist" aria-label="Calendario">
          {tabs.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={closer === k} className={`seg__opt${closer === k ? ' is-on' : ''}`} onClick={() => onCloser(k)}>
              {k !== 'todas' && <i className={`agcal__dot agcal__dot--c${k === 'sin' ? 'sin' : closers.findIndex((c) => c.id === k) % 6}`} />}
              {l} <span className="muted">{count(k)}</span>
            </button>
          ))}
        </div>
        <div className="agcal__nav">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => move(-1)} aria-label={range === 'semana' ? 'Semana anterior' : 'Mes anterior'}>←</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAnchor(startOfDay(new Date()))}>Hoy</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => move(1)} aria-label={range === 'semana' ? 'Semana siguiente' : 'Mes siguiente'}>→</button>
          <strong className="agcal__label">{label}</strong>
          <div className="seg">
            <button type="button" className={`seg__opt${range === 'semana' ? ' is-on' : ''}`} onClick={() => setRange('semana')}>Semana</button>
            <button type="button" className={`seg__opt${range === 'mes' ? ' is-on' : ''}`} onClick={() => setRange('mes')}>Mes</button>
          </div>
        </div>
      </div>

      {range === 'semana' ? (
        <div className="glass agcal__scroll">
          <div className="agcal__week">
            <div className="agcal__corner" />
            {days.map((d) => (
              <div key={dayKey(d)} className={`agcal__dayhead${dayKey(d) === todayKey ? ' is-today' : ''}`}>
                <span>{fmtWeekday.format(d)}</span> <strong>{d.getDate()}</strong>
              </div>
            ))}
            <div className="agcal__hours" style={{ height: hours.length * HOUR_PX }}>
              {hours.map((h) => <span key={h} style={{ top: (h - firstHour) * HOUR_PX }}>{String(h).padStart(2, '0')}:00</span>)}
            </div>
            {days.map((d) => {
              const list = byDay.get(dayKey(d)) ?? [];
              const lay = layoutDay(list);
              const isToday = dayKey(d) === todayKey;
              const nowTop = ((now.getHours() - firstHour) * 60 + now.getMinutes()) / 60 * HOUR_PX;
              return (
                <div key={dayKey(d)} className={`agcal__col${isToday ? ' is-today' : ''}`} style={{ height: hours.length * HOUR_PX }}>
                  {hours.map((h) => <div key={h} className="agcal__slot" style={{ top: (h - firstHour) * HOUR_PX, height: HOUR_PX }} />)}
                  {list.map((a) => {
                    const s = startOf(a);
                    const mins = (endOf(a).getTime() - s.getTime()) / 60_000;
                    const top = ((s.getHours() - firstHour) * 60 + s.getMinutes()) / 60 * HOUR_PX;
                    const { col, cols } = lay.get(a.id) ?? { col: 0, cols: 1 };
                    return chip(a, {
                      top,
                      height: Math.max(24, (mins / 60) * HOUR_PX - 2),
                      left: `calc(${(col / cols) * 100}% + 2px)`,
                      width: `calc(${100 / cols}% - 4px)`,
                    }, mins < 35 || cols > 2);
                  })}
                  {isToday && nowTop >= 0 && nowTop <= hours.length * HOUR_PX && <div className="agcal__now" style={{ top: nowTop }} />}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="glass agcal__scroll">
          <div className="agcal__month">
            {days.slice(0, 7).map((d) => <div key={`h${dayKey(d)}`} className="agcal__mhead">{fmtWeekday.format(d)}</div>)}
            {days.map((d) => {
              const list = byDay.get(dayKey(d)) ?? [];
              const out = d.getMonth() !== anchor.getMonth();
              return (
                <div key={dayKey(d)} className={`agcal__cell${out ? ' is-out' : ''}${dayKey(d) === todayKey ? ' is-today' : ''}`}>
                  <button type="button" className="agcal__date" onClick={() => { setAnchor(d); setRange('semana'); }} title="Ver la semana">{d.getDate()}</button>
                  {list.slice(0, 4).map((a) => chip(a, undefined, true))}
                  {list.length > 4 && (
                    <button type="button" className="agcal__more" onClick={() => { setAnchor(d); setRange('semana'); }}>+{list.length - 4} más</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {closer === 'todas' && (
        <div className="agcal__legend muted">
          {closers.map((c, i) => <span key={c.id}><i className={`agcal__dot agcal__dot--c${i % 6}`} />{c.name}</span>)}
          <span><i className="agcal__dot agcal__dot--csin" />Sin closer</span>
          <span>Tocá una cita para ver el detalle, elegir el closer o marcar los pasos.</span>
        </div>
      )}
      {mine.length === 0 && <p className="muted" style={{ marginTop: 10 }}>No hay citas para este calendario con los filtros de arriba.</p>}
    </section>
  );
}

/** Detalle de una cita (se abre desde el calendario): lead, closer y checklist. */
export function AppointmentDetail({ a, lead, closers, repName, busy, onToggle, onCloser }: {
  a: GhlAppointment;
  lead: LeadRow | undefined;
  closers: SalesRep[];
  repName: (id: string | null) => string;
  busy: string | null;
  onToggle: (a: GhlAppointment, s: Step) => void;
  onCloser: (a: GhlAppointment, closerId: string | null) => void;
}) {
  const r = lead;
  return (
    <div className="agcal-detail">
      <div className="agcal-detail__head">
        <strong>{a.start_at ? fmtDateTime(a.start_at) : 'Sin fecha'}</strong>
        <AppointmentStatus a={a} />
        <span className="muted">{a.calendar_name}</span>
      </div>
      <dl className="call-facts">
        <dt>Lead</dt>
        <dd>
          {r ? <Link to={`/admin/leads/${r.id}`}>{r.lead.full_name || a.full_name || '—'}</Link> : <span>{a.full_name || '—'}</span>}
          {r && <span className="lead-badges"><SegmentBadge row={r} /></span>}
          {!r && <> <Pill tone="warn">Sin lead</Pill></>}
        </dd>
        <dt>Email</dt>
        <dd>{r?.lead.email ?? a.email ?? '—'}</dd>
        <dt>WhatsApp</dt>
        <dd><WhatsAppButton phone={r?.lead.phone ?? a.phone?.replace(/\D/g, '') ?? null} small /></dd>
        <dt>Califica</dt>
        <dd>{r ? (r.califica ? <Pill tone="ok">Califica</Pill> : <span className="muted">No</span>) : '—'}{r?.inversion_meta ? <span className="muted"> · {r.inversion_meta}</span> : null}</dd>
        <dt>Estado</dt>
        <dd>{r ? <StatusPill status={r.post_class_status} /> : '—'}</dd>
        <dt>SDR</dt>
        <dd>{r ? repName(r.lead.sdr_id) : '—'}</dd>
        <dt>Closer</dt>
        <dd>
          <select
            className={`field field--select field--sm agendas-closer${a.closer_id ? '' : ' is-empty'}`}
            value={a.closer_id ?? ''}
            disabled={busy === `${a.id}:closer`}
            onChange={(e) => onCloser(a, e.target.value || null)}
            aria-label="Closer que la toma"
          >
            <option value="">Elegir closer…</option>
            {closers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </dd>
        {a.notes && (<><dt>Notas</dt><dd>{a.notes}</dd></>)}
      </dl>
      <div className="agcal-detail__steps">
        {STEPS.map((s) => {
          const at = stepAt(a, s.key);
          const by = stepBy(a, s.key);
          return (
            <label key={s.key} className={`agcal-detail__step${at ? ' is-done' : ''}`} title={at ? `${fmtDateTime(at)}${by ? ` · ${by}` : ''}` : undefined}>
              <span className={`step-check${at ? ' is-done' : ''}`}>
                <input type="checkbox" checked={Boolean(at)} disabled={busy === `${a.id}:${s.key}`} onChange={() => onToggle(a, s.key)} aria-label={s.long} />
              </span>
              <span>{s.long}{at && <small className="muted"> · {fmtDateTime(at)}{by ? ` · ${by}` : ''}</small>}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
