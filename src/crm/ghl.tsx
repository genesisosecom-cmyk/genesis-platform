import { supabase, unwrap } from '../lib/supabase';
import { fmtDateTime } from '../lib/format';
import { Pill } from '../admin/ui';
import type { LeadRow } from './api';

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
  triage_at: string | null; triage_by: string | null;
  chat_at: string | null; chat_by: string | null;
  grupo_at: string | null; grupo_by: string | null;
  confirmado_at: string | null; confirmado_by: string | null;
  /** Closer que va a tomar la cita (se elige en Agendas). */
  closer_id: string | null; closer_set_at: string | null; closer_set_by: string | null;
  /** Último horario que mandó GHL. Si la cita se movió en el campus, start_at es otro. */
  ghl_start_at: string | null; ghl_end_at: string | null;
  /** Cuándo y quién la movió en el campus (null si tiene el horario de GHL). */
  moved_at: string | null; moved_by: string | null;
  /** Llamada del CRM de esta cita (se crea sola al asignar closer): ahí el closer carga el resultado. */
  sales_call_id: string | null;
  sales_call?: CallOutcomeRow | null;
}

/** Lo que muestra Agendas del resultado que cargó el closer. */
export interface CallOutcomeRow {
  status: 'agendada' | 'realizada' | 'cancelada';
  attendance: 'se_presento' | 'no_show' | 'cancelo' | null;
  result: 'cerro' | 'no_cerro' | 'seguimiento' | null;
  program: string | null;
  amount_total: number | null;
  currency: string;
  result_note: string | null;
}

/** Resultado de la cita en una línea, con su tono. `null` si todavía no corresponde (sin closer o futura). */
export function callOutcome(a: GhlAppointment, now = Date.now()): { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' | 'accent'; pending: boolean } | null {
  if (!a.closer_id || isCancelled(a)) return null;
  const c = a.sales_call;
  const past = Boolean(a.start_at && Date.parse(a.start_at) < now);
  if (c?.result === 'cerro') return { label: `Cerró${c.program ? ` · ${c.program}` : ''}`, tone: 'ok', pending: false };
  if (c?.result === 'seguimiento') return { label: 'Seguimiento', tone: 'accent', pending: false };
  if (c?.result === 'no_cerro') return { label: 'No cerró', tone: 'muted', pending: false };
  if (c?.attendance === 'no_show') return { label: 'No se presentó', tone: 'bad', pending: false };
  if (c?.attendance === 'cancelo') return { label: 'Canceló', tone: 'muted', pending: false };
  if (!past) return null;
  return { label: c?.attendance === 'se_presento' ? 'Se presentó · sin resultado' : 'Sin resultado', tone: 'warn', pending: true };
}

/** Pasos del módulo Agendas, en orden. */
export const STEPS = [
  { key: 'triage', label: 'Triage', long: 'Triage hecho' },
  { key: 'chat', label: 'Chat', long: 'Enviado por chat' },
  { key: 'grupo', label: 'Grupo', long: 'Grupo creado' },
  { key: 'confirmado', label: 'Confirmó', long: 'Confirmó el horario' },
] as const;
export type Step = (typeof STEPS)[number]['key'];
export const stepAt = (a: GhlAppointment, s: Step) => a[`${s}_at`];
export const stepBy = (a: GhlAppointment, s: Step) => a[`${s}_by`];
export const stepsDone = (a: GhlAppointment) => STEPS.filter((s) => stepAt(a, s.key)).length;

export const markStep = async (id: string, step: Step, done: boolean) =>
  unwrap(await supabase.rpc('ghl_appointment_mark', { p_id: id, p_step: step, p_done: done })) as GhlAppointment;

/** Mueve la cita a otro día u horario, solo en el campus (GHL no se entera). Sin fin, mantiene la duración. */
export const moveAppointment = async (id: string, start: Date, end?: Date) =>
  unwrap(await supabase.rpc('ghl_appointment_move', { p_id: id, p_start: start.toISOString(), p_end: end ? end.toISOString() : null })) as GhlAppointment;

export const setAppointmentCloser = async (id: string, closerId: string | null) =>
  unwrap(await supabase.rpc('ghl_appointment_set_closer', { p_id: id, p_closer: closerId })) as GhlAppointment;

/** Fila del lead (último ciclo en el que entró) de cada lead con cita. */
export async function fetchLeadRowsFor(leadIds: string[]) {
  if (!leadIds.length) return new Map<string, LeadRow>();
  const rows = unwrap(await supabase.from('lead_launches').select('*, lead:leads(*)').in('lead_id', leadIds)) as LeadRow[];
  const out = new Map<string, LeadRow>();
  const ts = (r: LeadRow) => Date.parse(r.optin_at ?? r.created_at) || 0;
  for (const r of rows) if (!out.has(r.lead_id) || ts(r) > ts(out.get(r.lead_id)!)) out.set(r.lead_id, r);
  return out;
}

const COLS = 'id, appointment_id, calendar_id, calendar_name, prioritario, status, start_at, end_at, timezone, contact_id, full_name, email, phone, notes, lead_id, created_at, updated_at, triage_at, triage_by, chat_at, chat_by, grupo_at, grupo_by, confirmado_at, confirmado_by, closer_id, closer_set_at, closer_set_by, ghl_start_at, ghl_end_at, moved_at, moved_by, sales_call_id, sales_call:sales_calls(status, attendance, result, program, amount_total, currency, result_note)';

export const fetchPriorityAppointments = async () =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).eq('prioritario', true).order('start_at', { ascending: true, nullsFirst: false })) as unknown as GhlAppointment[];

export const fetchAllAppointments = async () =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).order('start_at', { ascending: true, nullsFirst: false })) as unknown as GhlAppointment[];

export const fetchLeadAppointments = async (leadId: string) =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).eq('lead_id', leadId).order('start_at', { ascending: false })) as unknown as GhlAppointment[];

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
            <div className="prio-list__steps">
              {STEPS.map((s) => (
                <span key={s.key} className={stepAt(a, s.key) ? 'is-done' : undefined} title={stepAt(a, s.key) ? `${s.long} · ${fmtDateTime(stepAt(a, s.key))}${stepBy(a, s.key) ? ` · ${stepBy(a, s.key)}` : ''}` : `${s.long}: pendiente`}>
                  {stepAt(a, s.key) ? '✓' : '○'} {s.label}
                </span>
              ))}
            </div>
            {a.notes && <div className="prio-list__notes">{a.notes}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Marca de una cita movida en el campus: GHL sigue con el horario original. */
export function MovedPill({ a }: { a: GhlAppointment }) {
  if (!a.moved_at) return null;
  return (
    <span title={`Movida en el campus${a.moved_by ? ` por ${a.moved_by}` : ''} el ${fmtDateTime(a.moved_at)}. En GHL sigue ${a.ghl_start_at ? `el ${fmtDateTime(a.ghl_start_at)}` : 'con el horario original'}.`}>
      <Pill tone="warn">Movida · en GHL {a.ghl_start_at ? fmtDateTime(a.ghl_start_at) : 'otro horario'}</Pill>
    </span>
  );
}
