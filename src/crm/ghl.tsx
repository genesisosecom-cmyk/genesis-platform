import { Link } from 'react-router-dom';
import { supabase, unwrap } from '../lib/supabase';
import { fmtDateTime } from '../lib/format';
import { Pill } from '../admin/ui';
import { StatusPill, WhatsAppButton } from './components';
import { SegmentBadge } from './segment';
import type { LeadRow } from './api';
import type { SalesRep } from '../lib/types';

/**
 * Citas de los calendarios de GoHighLevel. Llegan por webhook (ingest/agenda) y se cruzan con el
 * lead por email o teléfono. Solo las ve el admin. «Prioritaria» = el calendario dice «priorit».
 */
export interface GhlAppointment {
  id: string;
  appointment_id: string;
  calendar_id: string | null;
  calendar_name: string;
  prioritario: boolean;
  status: string | null;
  start_at: string | null;
  end_at: string | null;
  timezone: string | null;
  contact_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  lead_id: string | null;
  created_at: string;
  updated_at: string;
}

const COLS = 'id, appointment_id, calendar_id, calendar_name, prioritario, status, start_at, end_at, timezone, contact_id, full_name, email, phone, notes, lead_id, created_at, updated_at';

export const fetchPriorityAppointments = async () =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).eq('prioritario', true).order('start_at', { ascending: true, nullsFirst: false })) as GhlAppointment[];

export const fetchLeadAppointments = async (leadId: string) =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).eq('lead_id', leadId).order('start_at', { ascending: false })) as GhlAppointment[];

const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'muted' | 'accent' }> = {
  confirmed: { label: 'Confirmada', tone: 'accent' },
  booked: { label: 'Agendada', tone: 'accent' },
  new: { label: 'Agendada', tone: 'accent' },
  showed: { label: 'Asistió', tone: 'ok' },
  noshow: { label: 'No asistió', tone: 'warn' },
  cancelled: { label: 'Cancelada', tone: 'muted' },
  invalid: { label: 'Inválida', tone: 'muted' },
};
export const isCancelled = (a: GhlAppointment) => ['cancelled', 'invalid'].includes((a.status ?? '').toLowerCase());

export function AppointmentStatus({ a }: { a: GhlAppointment }) {
  const s = STATUS[(a.status ?? '').toLowerCase()] ?? { label: a.status || 'Agendada', tone: 'accent' as const };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

/** Cita prioritaria que conviene mostrar de un lead: la próxima no cancelada, o la última. */
export function mainAppointment(list: GhlAppointment[] | undefined) {
  if (!list?.length) return null;
  const now = Date.now();
  const live = list.filter((a) => !isCancelled(a));
  return live.find((a) => a.start_at && Date.parse(a.start_at) >= now) ?? live[live.length - 1] ?? list[list.length - 1];
}

/** Etiqueta en la lista de leads. */
export function PriorityBadge({ a }: { a: GhlAppointment | null }) {
  if (!a) return null;
  return (
    <span className={`prio-badge${isCancelled(a) ? ' prio-badge--off' : ''}`} title={`Agenda en «${a.calendar_name}»${a.status ? ` · ${a.status}` : ''}`}>
      Prioritario{a.start_at ? ` · ${fmtDateTime(a.start_at)}` : ''}
    </span>
  );
}

/**
 * Panel de la pantalla Leads: las agendas prioritarias del ciclo (próximas primero) con el detalle
 * del lead, y las que todavía no cruzan con ningún lead.
 */
export function PriorityPanel({ appts, rows, reps, linkTo }: { appts: GhlAppointment[]; rows: LeadRow[]; reps: SalesRep[]; linkTo: (r: LeadRow) => string }) {
  const byLead = new Map(rows.map((r) => [r.lead_id, r]));
  const mine = appts.filter((a) => a.lead_id && byLead.has(a.lead_id));
  const loose = appts.filter((a) => !a.lead_id);
  if (!mine.length && !loose.length) return null;
  const now = Date.now();
  const upcoming = mine.filter((a) => !a.start_at || Date.parse(a.start_at) >= now - 2 * 3_600_000);
  const past = mine.filter((a) => !upcoming.includes(a)).reverse();
  const name = (id: string | null) => (id ? reps.find((r) => r.id === id)?.name ?? '—' : '—');

  const line = (a: GhlAppointment) => {
    const r = byLead.get(a.lead_id!)!;
    return (
      <tr key={a.id}>
        <td>
          <div>{a.start_at ? fmtDateTime(a.start_at) : '—'}</div>
          <div className="cell-sub">{a.calendar_name}</div>
        </td>
        <td>
          <div className="cell-main">
            <Link to={linkTo(r)}>{r.lead.full_name || a.full_name || '—'}</Link>
            <span className="lead-badges"><SegmentBadge row={r} /></span>
          </div>
          <div className="cell-sub">{r.lead.email ?? (r.lead.phone ? `+${r.lead.phone}` : '—')}</div>
        </td>
        <td><WhatsAppButton phone={r.lead.phone} small /></td>
        <td><AppointmentStatus a={a} /></td>
        <td>
          <div>{r.inversion_meta ?? '—'}</div>
          {r.califica && <div className="cell-sub"><Pill tone="ok">Califica</Pill></div>}
        </td>
        <td>{name(r.lead.sdr_id)}</td>
        <td>{name(r.closer_id)}</td>
        <td><StatusPill status={r.post_class_status} /></td>
      </tr>
    );
  };

  return (
    <section className="glass panel prio-panel">
      <h2 className="panel__title">Agendas prioritarias (GHL)</h2>
      <p className="muted">Leads de este ciclo que agendaron en el calendario prioritario de GoHighLevel. Tocá el nombre para ver la ficha completa.</p>
      {mine.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Cita</th><th>Lead</th><th>WhatsApp</th><th>Estado de la cita</th><th>Inversión</th><th>SDR</th><th>Closer</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {upcoming.map(line)}
              {past.length > 0 && (
                <tr><td colSpan={8} className="muted prio-panel__sep">Ya pasaron</td></tr>
              )}
              {past.map(line)}
            </tbody>
          </table>
        </div>
      )}
      {loose.length > 0 && (
        <>
          <h3 className="prio-panel__sub">Sin lead en la plataforma ({loose.length})</h3>
          <p className="muted">No coinciden por email ni por teléfono con ningún lead. Se vuelven a cruzar solas cuando llega otra agenda.</p>
          <ul className="prio-panel__loose">
            {loose.map((a) => (
              <li key={a.id}>
                <strong>{a.full_name || '—'}</strong> · {a.email ?? '—'} · {a.phone ?? '—'} · {a.start_at ? fmtDateTime(a.start_at) : '—'} <AppointmentStatus a={a} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Bloque de la ficha del lead (admin): sus citas en los calendarios de GHL. */
export function LeadAppointments({ appts }: { appts: GhlAppointment[] }) {
  if (!appts.length) return null;
  return (
    <>
      <h2 className="panel__title">Agendas en GoHighLevel</h2>
      <ul className="prio-list">
        {appts.map((a) => (
          <li key={a.id} className={a.prioritario ? 'is-prio' : undefined}>
            <div className="prio-list__head">
              <strong>{a.start_at ? fmtDateTime(a.start_at) : 'Sin fecha'}</strong>
              {a.prioritario && <span className="prio-badge">Prioritario</span>}
              <AppointmentStatus a={a} />
            </div>
            <div className="muted">
              Calendario «{a.calendar_name || '—'}» · agendó el {fmtDateTime(a.created_at)}
              {a.updated_at !== a.created_at ? ` · actualizada ${fmtDateTime(a.updated_at)}` : ''}
            </div>
            {a.notes && <div className="prio-list__notes">{a.notes}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}
