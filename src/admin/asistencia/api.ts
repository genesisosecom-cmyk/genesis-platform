import { supabase, unwrap } from '../../lib/supabase';
import type { ZoomMeta, ZoomPerson } from './zoomCsv';

/** Fila del reporte de asistencia: un asistente de Zoom o un registrado del ciclo que no vino. */
export interface AttendanceRow {
  kind: 'asistio' | 'no_asistio';
  attendance_id: string | null;
  lead_id: string | null;
  lead_launch_id: string | null;
  /** Se registró en este ciclo (está en Leads de esta clase). */
  registered: boolean;
  name: string | null;
  email: string | null;
  zoom_email: string | null;
  zoom_name: string | null;
  phone: string | null;
  califica: boolean | null;
  inversion_meta: string | null;
  segment: string | null;
  sdr_id: string | null;
  post_class_status: string | null;
  minutes: number | null;
  joins: number | null;
  first_join: string | null;
  last_leave: string | null;
  /** email | cita | otro_ciclo | manual; null = no cruzó con ningún lead. */
  matched_by: 'email' | 'cita' | 'otro_ciclo' | 'manual' | null;
  excluded: boolean;
  excluded_reason: string | null;
  optin_at: string | null;
  appt_id: string | null;
  appt_start: string | null;
  appt_status: string | null;
  appt_created_at: string | null;
  appt_closer_id: string | null;
}

export interface AttendanceUpload {
  launch_id: string;
  topic: string | null;
  meeting_id: string | null;
  host_email: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_min: number | null;
  file_name: string | null;
  rows_in_file: number | null;
  uploaded_at: string;
  uploaded_by: string | null;
  /** Duración de la clase elegida a mano (si no, la de Zoom). */
  class_minutes: number | null;
}

export const fetchAttendanceReport = async (launchId: string) =>
  (unwrap(await supabase.rpc('webinar_attendance_report', { p_launch: launchId })) ?? []) as AttendanceRow[];

export const fetchAttendanceUpload = async (launchId: string) =>
  unwrap(await supabase.from('webinar_attendance_uploads').select('*').eq('launch_id', launchId).maybeSingle()) as AttendanceUpload | null;

export const loadAttendance = async (launchId: string, meta: ZoomMeta, people: ZoomPerson[]) =>
  unwrap(await supabase.rpc('webinar_attendance_load', { p_launch: launchId, p_meta: meta, p_rows: people })) as number;

export const setAttendanceLead = async (id: string, leadId: string | null) =>
  unwrap(await supabase.rpc('webinar_attendance_set_lead', { p_id: id, p_lead: leadId }));

export const setAttendanceExcluded = async (id: string, excluded: boolean, reason?: string) =>
  unwrap(await supabase.rpc('webinar_attendance_set_excluded', { p_id: id, p_excluded: excluded, p_reason: reason ?? null }));

// ---------- Cruce sugerido para quien no cruzó por email ----------

const local = (e: string | null) => (e ?? '').toLowerCase().split('@')[0].replace(/[^a-z0-9]/g, '');
const words = (s: string | null) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);

function lev(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3) return 9;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

/**
 * Registrados que no vinieron y se parecen a un asistente sin cruzar: email casi igual
 * (una o dos letras), mismo comienzo largo, o el apellido del registrado dentro del email del asistente.
 */
export function suggestMatches(a: AttendanceRow, candidates: AttendanceRow[]) {
  const la = local(a.zoom_email);
  const wa = new Set(words(a.zoom_name));
  return candidates
    .map((c) => {
      const lc = local(c.email);
      if (!la || !lc) return null;
      let score = 0;
      const prefix = (() => { let i = 0; while (i < la.length && la[i] === lc[i]) i++; return i; })();
      if (lev(la, lc) <= 2) score = 3;
      else if (prefix >= 8) score = 2;
      else {
        const wc = words(c.name);
        const sameFirst = wc[0] && wa.has(wc[0]);
        const surnameInEmail = wc.slice(1).some((w) => w.length >= 5 && la.includes(w));
        if (sameFirst && surnameInEmail) score = 2;
      }
      return score ? { row: c, score } : null;
    })
    .filter((x): x is { row: AttendanceRow; score: number } => Boolean(x))
    .sort((x, y) => y.score - x.score)
    .slice(0, 3)
    .map((x) => x.row);
}

/** CSV para descargar una lista (para pasarla al equipo o a GHL). */
export function toCsv(rows: AttendanceRow[]) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Nombre', 'Email', 'Email en Zoom', 'Teléfono', 'Califica', 'Inversión en Meta', 'Minutos en la clase', 'Agenda', 'Registrado en esta clase'];
  const lines = rows.map((r) => [
    r.name, r.email, r.zoom_email && r.zoom_email !== r.email ? r.zoom_email : '', r.phone,
    r.califica == null ? '' : r.califica ? 'Sí' : 'No', r.inversion_meta, r.minutes ?? '', r.appt_start ?? '', r.registered ? 'Sí' : 'No',
  ].map(esc).join(','));
  return [head.join(','), ...lines].join('\n');
}
