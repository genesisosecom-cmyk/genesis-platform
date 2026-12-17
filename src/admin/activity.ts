// Semáforo de actividad en el campus de cada cliente.
// La «última actividad» es lo más reciente entre la última vez que abrió el campus
// (profiles.last_seen_at) y la última clase que vio o completó (lesson_progress).
import { supabase, unwrap } from '../lib/supabase';
import type { Client, LessonProgressRow, Profile } from '../lib/types';

/** Días sin entrar: verde hasta 3, amarillo de 4 a 9, rojo desde 10. */
export const ACTIVITY_DAYS = { green: 3, red: 10 } as const;

export type ActivityLevel = 'verde' | 'amarillo' | 'rojo' | 'nunca' | 'sin_usuario';

export const ACTIVITY_LABEL: Record<ActivityLevel, string> = {
  verde: 'Activo',
  amarillo: 'Bajando',
  rojo: 'Inactivo',
  nunca: 'Nunca entró',
  sin_usuario: 'Sin usuario',
};

export interface ClientActivity {
  level: ActivityLevel;
  /** Fecha de la última actividad (null si nunca entró o no tiene usuario). */
  last: string | null;
  /** Días enteros desde la última actividad. */
  days: number | null;
}

type ProgressLite = Pick<LessonProgressRow, 'user_id' | 'completed_at' | 'last_watched_at'>;
type ProfileLite = Pick<Profile, 'id' | 'last_seen_at'>;

const DAY = 86400000;
const latest = (...dates: (string | null | undefined)[]) =>
  dates.reduce<string | null>((max, d) => (d && (!max || d > max) ? d : max), null);

/** Última actividad de cada usuario, combinando entradas al campus y clases vistas. */
export function lastActivityByUser(profiles: ProfileLite[], progress: ProgressLite[]) {
  const map = new Map<string, string | null>(profiles.map((p) => [p.id, p.last_seen_at]));
  for (const r of progress) {
    if (!map.has(r.user_id)) continue;
    map.set(r.user_id, latest(map.get(r.user_id), r.last_watched_at, r.completed_at));
  }
  return map;
}

export function levelFor(last: string | null, now = Date.now()): Omit<ClientActivity, 'last'> {
  if (!last) return { level: 'nunca', days: null };
  const days = Math.max(0, Math.floor((now - new Date(last).getTime()) / DAY));
  const level: ActivityLevel = days <= ACTIVITY_DAYS.green ? 'verde' : days < ACTIVITY_DAYS.red ? 'amarillo' : 'rojo';
  return { level, days };
}

export function clientActivity(client: Pick<Client, 'profile_id'>, byUser: Map<string, string | null>, now = Date.now()): ClientActivity {
  if (!client.profile_id || !byUser.has(client.profile_id)) return { level: 'sin_usuario', last: null, days: null };
  const last = byUser.get(client.profile_id) ?? null;
  return { ...levelFor(last, now), last };
}

/** Texto corto para la tabla: «Hoy», «Hace 5 días», «Nunca entró», «Sin usuario». */
export function activityText(a: ClientActivity) {
  if (a.level === 'sin_usuario' || a.level === 'nunca') return ACTIVITY_LABEL[a.level];
  if (a.days === 0) return 'Hoy';
  if (a.days === 1) return 'Ayer';
  return `Hace ${a.days} días`;
}

export const activityTone = (level: ActivityLevel): 'ok' | 'warn' | 'bad' | 'muted' =>
  level === 'verde' ? 'ok' : level === 'amarillo' ? 'warn' : level === 'rojo' || level === 'nunca' ? 'bad' : 'muted';

/** Necesita atención: activo y en rojo, o con usuario y nunca entró. */
export const needsAttention = (c: Pick<Client, 'status'>, a: ClientActivity) =>
  c.status === 'activo' && (a.level === 'rojo' || a.level === 'nunca');

/** Lo mínimo para calcular el semáforo de todos los clientes (perfiles y avance, solo fechas). */
export async function fetchActivityInputs() {
  const [profiles, progress] = await Promise.all([
    supabase.from('profiles').select('id, last_seen_at').then((r) => unwrap(r) as ProfileLite[]),
    supabase.from('lesson_progress').select('user_id, completed_at, last_watched_at').then((r) => unwrap(r) as ProgressLite[]),
  ]);
  return lastActivityByUser(profiles, progress);
}
