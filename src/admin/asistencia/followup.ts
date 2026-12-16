import { supabase, unwrap } from '../../lib/supabase';
import type { AttendanceRow } from './api';

/** Fases de seguimiento post-clase (propias de este panel, no el estado post-clase del CRM). */
export const PHASES = [
  { key: 'sin_contactar', label: 'Sin contactar', color: '#94a3b8' },
  { key: 'mensaje_enviado', label: 'Mensaje enviado', color: '#3b82f6' },
  { key: 'contesto', label: 'Contestó', color: '#a855f7' },
  { key: 'agendado', label: 'Agendado', color: '#22c55e' },
  { key: 'pidio_replay', label: 'Pidió la replay', color: '#f59e0b' },
  { key: 'descalificado', label: 'Lead descalificado', color: '#ef4444' },
  { key: 'no_quiere_agendar', label: 'No quiere agendar', color: '#f97316' },
] as const;
export type Phase = (typeof PHASES)[number]['key'];
export const phaseOf = (k: Phase) => PHASES.find((p) => p.key === k)!;

export interface FollowupRow {
  launch_id: string;
  email: string;
  phase: Phase;
  updated_at: string;
  updated_by: string | null;
}

export const fetchFollowups = async (launchId: string) =>
  unwrap(await supabase.from('webinar_followup').select('*').eq('launch_id', launchId)) as FollowupRow[];

export const setFollowup = async (launchId: string, email: string, phase: Phase) =>
  unwrap(await supabase.rpc('webinar_followup_set', { p_launch: launchId, p_email: email, p_phase: phase })) as FollowupRow;

export const setClassMinutes = async (launchId: string, minutes: number | null) =>
  unwrap(await supabase.rpc('webinar_attendance_set_class_minutes', { p_launch: launchId, p_minutes: minutes ?? 0 }));

// ---------- Grupos ----------

export type Group = 'agendaron' | 'no-agendaron' | 'no-asistieron';
export const GROUPS: { key: Group; label: string; help: string }[] = [
  {
    key: 'agendaron',
    label: 'Asistieron y agendaron',
    help: 'Estuvieron en el Zoom y tienen una llamada agendada en GHL (o alguien les puso la fase «Agendado»). Revisá que la llamada esté confirmada.',
  },
  {
    key: 'no-agendaron',
    label: 'Asistieron y no agendaron',
    help: 'Estuvieron en el Zoom y no tienen llamada. Incluye a los «Sin registro»: entraron con un email que no está entre los registros de esta clase, así que puede faltar el teléfono o el SDR. Si pasan a «Agendado», se mueven solos a la primera pestaña.',
  },
  {
    key: 'no-asistieron',
    label: 'No asistieron',
    help: 'Se registraron en esta clase y no entraron al Zoom. Primero los calificados.',
  },
];
export const isGroup = (s: string): s is Group => GROUPS.some((g) => g.key === s);

/** Clave de la fase: el email del registro, o el de Zoom si no se registró en esta clase. */
export const followupKey = (r: AttendanceRow) => ((r.registered ? r.email : r.zoom_email) ?? r.email ?? r.zoom_email ?? '').toLowerCase();

export function groupOf(r: AttendanceRow, phase: Phase | undefined): Group {
  if (r.kind === 'no_asistio') return 'no-asistieron';
  return r.appt_id || phase === 'agendado' ? 'agendaron' : 'no-agendaron';
}

/** Fase guardada, o la de por defecto del grupo. */
export const defaultPhase = (r: AttendanceRow): Phase => (r.kind === 'asistio' && r.appt_id ? 'agendado' : 'sin_contactar');

// ---------- Teléfonos ----------

/**
 * Lleva el teléfono a 549 + característica + número (13 dígitos). Corrige el prefijo duplicado
 * (54954… → 549…), suma el 9 si falta y el 549 si viene sin código de país. Solo para mostrar y
 * copiar: el dato del lead no cambia. raro = no da 13 dígitos con 549 adelante.
 */
export function normalizePhone(raw: string | null): { phone: string | null; raro: boolean } {
  let d = (raw ?? '').replace(/\D/g, '');
  if (!d) return { phone: null, raro: false };
  while (d.startsWith('549549')) d = d.slice(3);
  while (d.startsWith('54954')) d = `549${d.slice(5)}`;
  if (!d.startsWith('549') && d.startsWith('54')) d = `549${d.slice(2)}`;
  else if (!d.startsWith('54') && d.length === 10) d = `549${d}`;
  const ok = d.length === 13 && d.startsWith('549');
  return ok ? { phone: d, raro: false } : { phone: (raw ?? '').replace(/\D/g, ''), raro: true };
}

// ---------- Copiar ----------

export async function copyLines(values: (string | null | undefined)[]) {
  const list = [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))];
  await navigator.clipboard.writeText(list.join('\n'));
  return list.length;
}
