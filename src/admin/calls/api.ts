import { supabase, unwrap } from '../../lib/supabase';
import type { LeadRow } from '../../crm/api';

/** Banco de llamadas: grabaciones de Fathom (las trae la función fathom). Solo admin. */

export interface Invitee { name: string | null; email: string | null; email_domain: string | null; is_external: boolean; matched_speaker_display_name?: string | null }
export interface TranscriptLine { speaker: { display_name: string; matched_calendar_invitee_email?: string | null }; text: string; timestamp: string }
export interface ActionItem { description: string; completed: boolean; user_generated: boolean; recording_timestamp: string; recording_playback_url: string; assignee?: { name: string | null; email: string | null } }
export interface Highlight { type: string; summary: string | null; text?: string; start_time: number; end_time: number }

export interface FathomCall {
  id: string;
  recording_id: number;
  title: string;
  meeting_title: string | null;
  meeting_type: string | null;
  url: string | null;
  share_url: string | null;
  meeting_url: string | null;
  fathom_created_at: string | null;
  scheduled_start_time: string | null;
  scheduled_end_time: string | null;
  recording_start_time: string | null;
  recording_end_time: string | null;
  duration_sec: number | null;
  transcript_language: string | null;
  invitees_type: string | null;
  invitees: Invitee[];
  recorded_by_name: string | null;
  recorded_by_email: string | null;
  recorded_by_team: string | null;
  summary_md: string | null;
  summary_template: string | null;
  action_items: ActionItem[];
  highlights: Highlight[];
  transcript: TranscriptLine[];
  crm_matches: { contacts?: { name: string; email: string; record_url: string }[]; companies?: { name: string; record_url: string }[]; deals?: { name: string; amount: number; record_url: string }[]; error?: string | null } | null;
  lead_id: string | null;
  source: 'webhook' | 'sync';
  created_at: string;
  updated_at: string;
}

/** Una cuenta de Fathom vinculada (una por closer). */
export interface FathomConn {
  id: string;
  dueno_id: string | null;
  dueno: string | null;
  cuenta: string | null;
  nombre: string | null;
  key_final: string;
  webhook: boolean;
  vinculado_por: string | null;
  vinculado_el: string;
  ultima_sync: string | null;
  estado: 'pendiente' | 'sincronizando' | 'ok' | 'error';
  error: string | null;
  traidas: number;
  llamadas: number;
}

export interface FathomStatus {
  conectado: boolean;
  conexiones?: FathomConn[];
  cuenta?: string | null;
  nombre?: string | null;
  key_final?: string;
  webhook?: boolean;
  vinculado_por?: string | null;
  vinculado_el?: string;
  ultima_sync?: string | null;
  estado?: 'pendiente' | 'sincronizando' | 'ok' | 'error';
  error?: string | null;
  traidas?: number;
}

/** La lista no trae la transcripción (pesa): se pide en la ficha. */
const LIST_COLS = 'id, recording_id, title, meeting_title, meeting_type, url, share_url, fathom_created_at, recording_start_time, recording_end_time, duration_sec, invitees, invitees_type, recorded_by_name, recorded_by_email, summary_md, action_items, highlights, lead_id, source, created_at, updated_at';

export const callStart = (c: Pick<FathomCall, 'recording_start_time' | 'scheduled_start_time' | 'fathom_created_at' | 'created_at'>) =>
  c.recording_start_time ?? c.scheduled_start_time ?? c.fathom_created_at ?? c.created_at;

export async function fetchCalls() {
  const rows: FathomCall[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from('fathom_calls').select(LIST_COLS)
      .order('recording_start_time', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
      .range(page * 500, page * 500 + 499);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as FathomCall[]));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export const fetchCall = async (id: string) =>
  unwrap(await supabase.from('fathom_calls').select('*').eq('id', id).single()) as FathomCall;

export const fetchStatus = async () => unwrap(await supabase.rpc('fathom_connection_status')) as FathomStatus;

/** Fila del lead (último ciclo) de cada lead con llamada. */
export async function fetchLeadsFor(ids: string[]) {
  const out = new Map<string, LeadRow>();
  if (!ids.length) return out;
  const rows = unwrap(await supabase.from('lead_launches').select('*, lead:leads(*)').in('lead_id', ids)) as LeadRow[];
  const ts = (r: LeadRow) => Date.parse(r.optin_at ?? r.created_at) || 0;
  for (const r of rows) if (!out.has(r.lead_id) || ts(r) > ts(out.get(r.lead_id)!)) out.set(r.lead_id, r);
  return out;
}

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('fathom', { body });
  if (error) {
    // El cuerpo del error trae el motivo (key inválida, etc.).
    const ctx = (error as { context?: Response }).context;
    const detail = ctx ? await ctx.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  if (data?.ok === false) throw new Error(data.error ?? 'Error');
  return data;
}

/** ownerId: el closer (sales_reps.id) dueño de la cuenta; reemplaza solo la cuenta de ese closer. */
export const connectFathom = (apiKey: string, ownerId: string | null) => call({ action: 'connect', api_key: apiKey, owner_id: ownerId });
export const syncFathom = (id: string) => call({ action: 'sync', id });
export const disconnectFathom = (id: string) => call({ action: 'disconnect', id });

export const fmtDuration = (s: number | null) => {
  if (!s) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

/** Invitados que no son del equipo. */
export const externals = (c: Pick<FathomCall, 'invitees'>) => (c.invitees ?? []).filter((i) => i.is_external);

/** Primeras líneas del resumen, sin markdown, para la vista previa. */
export function summaryPreview(md: string | null, max = 220) {
  if (!md) return '';
  const text = md
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join(' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`>]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
