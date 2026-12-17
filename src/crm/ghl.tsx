import { useEffect, useState } from 'react';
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
  vsl_at: string | null; vsl_by: string | null;
  dia_at: string | null; dia_by: string | null;
  seg2_at: string | null; seg2_by: string | null;
  seg1_at: string | null; seg1_by: string | null;
  listo_at: string | null; listo_by: string | null;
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

const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * Rutina del closer para cada cita, en orden. `before`: hasta cuánto antes de la llamada tiene que
 * estar hecho. `opens`: desde cuánto antes corresponde hacerlo (los primeros, desde que agenda).
 */
export const STEPS = [
  { key: 'grupo', label: 'Grupo', long: 'Grupo creado', before: 24 * HOUR, opens: Infinity },
  { key: 'vsl', label: 'VSL', long: 'VSL enviado', before: 24 * HOUR, opens: Infinity },
  { key: 'confirmado', label: 'Confirmó', long: 'Confirmó la llamada', before: 24 * HOUR, opens: Infinity },
  { key: 'dia', label: 'Conf. día', long: 'Confirmación del día', before: 4 * HOUR, opens: 24 * HOUR },
  { key: 'seg2', label: 'Seg. 2 h', long: 'Seguimiento 2 h antes', before: 2 * HOUR, opens: 4 * HOUR },
  { key: 'seg1', label: 'Seg. 1 h', long: 'Seguimiento 1 h antes', before: HOUR, opens: 2 * HOUR },
  { key: 'listo', label: 'Listo', long: 'Listo para la llamada', before: 20 * MIN, opens: HOUR },
] as const;
export type Step = (typeof STEPS)[number]['key'];
export type StepDef = (typeof STEPS)[number];
export const stepAt = (a: GhlAppointment, s: Step) => a[`${s}_at`];
export const stepBy = (a: GhlAppointment, s: Step) => a[`${s}_by`];
export const stepsDone = (a: GhlAppointment) => STEPS.filter((s) => stepAt(a, s.key)).length;

/**
 * Estado de una etapa:
 * - hecho: ya está marcada.
 * - espera: todavía no corresponde (falta para que se abra).
 * - ahora: corresponde hacerla y todavía está en hora.
 * - ya: se pasó la hora, pero porque agendó tarde (después del límite): hacerla ya, no es falla.
 * - vencida: se pasó la hora límite sin marcarla.
 */
export type StepState = 'hecho' | 'espera' | 'ahora' | 'ya' | 'vencida';
export interface RoutineStep { def: StepDef; state: StepState; due: number; at: string | null; by: string | null }

/** La rutina de una cita (vacía si está cancelada o no tiene horario). */
export function routine(a: GhlAppointment, now = Date.now()): RoutineStep[] {
  if (!a.start_at || isCancelled(a)) return [];
  const start = Date.parse(a.start_at);
  const booked = Date.parse(a.created_at);
  return STEPS.map((def) => {
    const at = stepAt(a, def.key);
    const due = start - def.before;
    let state: StepState;
    if (at) state = 'hecho';
    else if (now > due) state = booked > due ? 'ya' : 'vencida';
    else if (now >= start - def.opens) state = 'ahora';
    else state = 'espera';
    return { def, state, due, at, by: stepBy(a, def.key) };
  });
}

/** Lo próximo para hacer en la cita: la primera etapa atrasada o abierta. */
export const nextStep = (steps: RoutineStep[]) => steps.find((s) => s.state === 'vencida' || s.state === 'ya' || s.state === 'ahora') ?? null;
/** Cuántas etapas hay por estado (para los contadores). */
export function countStates(list: RoutineStep[][]) {
  const out: Record<StepState, number> = { hecho: 0, espera: 0, ahora: 0, ya: 0, vencida: 0 };
  for (const steps of list) for (const s of steps) out[s.state]++;
  return out;
}

/** «en 3 h 10 min» / «hace 25 min». */
export function relTime(ms: number, now = Date.now()) {
  const d = Math.round((ms - now) / MIN);
  const abs = Math.abs(d);
  const txt = abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.floor(abs / 60)} h${abs % 60 ? ` ${abs % 60} min` : ''}` : `${Math.round(abs / 1440)} días`;
  return d >= 0 ? `en ${txt}` : `hace ${txt}`;
}

const STATE_TXT: Record<StepState, string> = { hecho: 'Hecho', espera: 'Todavía no', ahora: 'Para hacer', ya: 'Hacer ya', vencida: 'Atrasada' };

/** Texto del check: qué es, hasta cuándo y quién lo marcó. */
export function stepTitle(s: RoutineStep, now = Date.now()) {
  if (s.state === 'hecho') return `${s.def.long} · ${fmtDateTime(s.at)}${s.by ? ` · ${s.by}` : ''}`;
  const limit = `límite ${fmtDateTime(new Date(s.due).toISOString())} (${relTime(s.due, now)})`;
  if (s.state === 'ya') return `${s.def.long}: hacer ya. Agendó después del límite (${fmtDateTime(new Date(s.due).toISOString())}).`;
  return `${s.def.long}: ${STATE_TXT[s.state].toLowerCase()} · ${limit}`;
}

/** Re-render cada `ms` para que los estados por hora se actualicen solos. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const fmtShort = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtAt = (ms: number) => fmtShort.format(new Date(ms));

/** Una línea de estado para la etapa. */
export function stateText(s: RoutineStep, now = Date.now()) {
  switch (s.state) {
    case 'hecho': return `Hecho${s.at ? ` ${fmtAt(Date.parse(s.at))}` : ''}${s.by ? ` · ${s.by}` : ''}`;
    case 'vencida': return `Atrasada · venció ${relTime(s.due, now)}`;
    case 'ya': return 'Hacer ya · agendó después del límite';
    case 'ahora': return `Vence ${relTime(s.due, now)} · ${fmtAt(s.due)}`;
    default: return `Desde ${fmtAt(s.due - (s.def.opens - s.def.before))} · hasta ${fmtAt(s.due)}`;
  }
}

/** Peor estado de la cita (para el color del calendario): atrasada > hacer ya > para hacer > al día. */
export function routineTone(steps: RoutineStep[]): 'vencida' | 'ya' | 'ahora' | 'ok' | null {
  if (!steps.length) return null;
  if (steps.some((s) => s.state === 'vencida')) return 'vencida';
  if (steps.some((s) => s.state === 'ya')) return 'ya';
  if (steps.some((s) => s.state === 'ahora')) return 'ahora';
  return 'ok';
}

interface RoutineProps {
  a: GhlAppointment;
  now: number;
  busy?: string | null;
  canEdit: boolean;
  onToggle: (a: GhlAppointment, s: Step) => void;
}

/** Tira de 7 puntos, uno por etapa: el color dice el estado; clic marca o desmarca. */
export function RoutineTrack({ a, now, busy, canEdit, onToggle }: RoutineProps) {
  const steps = routine(a, now);
  if (!steps.length) return null;
  const done = steps.filter((s) => s.state === 'hecho').length;
  return (
    <div className="rtrack">
      {steps.map((s) => (
        <button
          key={s.def.key}
          type="button"
          className={`rtrack__dot is-${s.state}`}
          title={`${s.def.long} · ${stateText(s, now)}${canEdit ? ` · clic para ${s.state === 'hecho' ? 'desmarcar' : 'marcar'}` : ''}`}
          aria-label={s.def.long}
          aria-pressed={s.state === 'hecho'}
          disabled={!canEdit || busy === `${a.id}:${s.def.key}`}
          onClick={() => onToggle(a, s.def.key)}
        >
          {s.state === 'hecho' ? '✓' : ''}
        </button>
      ))}
      <span className="rtrack__count">{done}/{steps.length}</span>
    </div>
  );
}

/** Lo próximo para hacer en la cita, con botón para marcarlo. */
export function NextAction({ a, now, busy, canEdit, onToggle }: RoutineProps) {
  const steps = routine(a, now);
  if (!steps.length) return null;
  const n = nextStep(steps);
  if (!n) {
    const wait = steps.find((s) => s.state === 'espera');
    return (
      <div className="rnext is-ok">
        <span className="rnext__txt">{wait ? <>Al día · próximo: <b>{wait.def.long}</b></> : <b>Rutina completa</b>}</span>
        {wait && <span className="rnext__when">desde {fmtAt(wait.due - (wait.def.opens - wait.def.before))}</span>}
      </div>
    );
  }
  const pending = steps.filter((s) => s.state === 'vencida' || s.state === 'ya' || s.state === 'ahora').length;
  const head = n.state === 'vencida' ? 'Atrasada' : n.state === 'ya' ? 'Hacer ya' : 'Para hacer';
  return (
    <div className={`rnext is-${n.state}`}>
      <span className="rnext__txt"><span className="rnext__tag">{head}</span> <b>{n.def.long}</b>{pending > 1 ? <span className="rnext__more"> +{pending - 1}</span> : null}</span>
      <span className="rnext__when">{n.state === 'vencida' ? `venció ${relTime(n.due, now)}` : n.state === 'ya' ? 'agendó tarde' : `vence ${relTime(n.due, now)}`}</span>
      {canEdit && (
        <button type="button" className="rnext__btn" disabled={busy === `${a.id}:${n.def.key}`} onClick={() => onToggle(a, n.def.key)}>✓ Hecho</button>
      )}
    </div>
  );
}

const GROUPS: { title: string; keys: Step[] }[] = [
  { title: 'Hasta 24 h antes', keys: ['grupo', 'vsl', 'confirmado'] },
  { title: 'El día de la llamada', keys: ['dia', 'seg2', 'seg1', 'listo'] },
];
const HINT: Record<Step, string> = {
  grupo: '24 h antes', vsl: '24 h antes', confirmado: '24 h antes',
  dia: '4 h antes', seg2: '2 h antes', seg1: '1 h antes', listo: '20 min antes',
};

/** La rutina completa de una cita: cada etapa con su hora límite, agrupadas por día. */
export function RoutineChecks({ a, now, busy, canEdit, onToggle }: RoutineProps) {
  const steps = routine(a, now);
  if (!steps.length) return <p className="muted">Sin rutina: la cita está cancelada o no tiene horario.</p>;
  return (
    <div className="rlist">
      {GROUPS.map((g) => (
        <section key={g.title} className="rlist__group">
          <h4 className="rlist__title">{g.title}</h4>
          {steps.filter((s) => g.keys.includes(s.def.key)).map((s) => (
            <label key={s.def.key} className={`rstep is-${s.state}`}>
              <input type="checkbox" className="rstep__box" checked={s.state === 'hecho'} disabled={!canEdit || busy === `${a.id}:${s.def.key}`} onChange={() => onToggle(a, s.def.key)} />
              <span className="rstep__body">
                <span className="rstep__label">{s.def.long}<span className="rstep__hint"> · {HINT[s.def.key]}</span></span>
                <span className="rstep__state">{stateText(s, now)}</span>
              </span>
            </label>
          ))}
        </section>
      ))}
    </div>
  );
}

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

const COLS = 'id, appointment_id, calendar_id, calendar_name, prioritario, status, start_at, end_at, timezone, contact_id, full_name, email, phone, notes, lead_id, created_at, updated_at, triage_at, triage_by, chat_at, chat_by, grupo_at, grupo_by, confirmado_at, confirmado_by, vsl_at, vsl_by, dia_at, dia_by, seg2_at, seg2_by, seg1_at, seg1_by, listo_at, listo_by, closer_id, closer_set_at, closer_set_by, ghl_start_at, ghl_end_at, moved_at, moved_by, sales_call_id, sales_call:sales_calls(status, attendance, result, program, amount_total, currency, result_note)';

export const fetchPriorityAppointments = async () =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).eq('prioritario', true).order('start_at', { ascending: true, nullsFirst: false })) as unknown as GhlAppointment[];

export const fetchAllAppointments = async () =>
  unwrap(await supabase.from('ghl_appointments').select(COLS).order('start_at', { ascending: true, nullsFirst: false })) as unknown as GhlAppointment[];

/** Citas de un closer (las que puede leer: el closer solo ve las suyas) desde `from`. */
export const fetchCloserAppointments = async (closerId: string | null, from: string) => {
  let q = supabase.from('ghl_appointments').select(COLS).not('closer_id', 'is', null).gte('start_at', from);
  if (closerId) q = q.eq('closer_id', closerId);
  return unwrap(await q.order('start_at', { ascending: true })) as unknown as GhlAppointment[];
};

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
