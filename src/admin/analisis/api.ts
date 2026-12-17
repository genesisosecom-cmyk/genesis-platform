import { supabase, unwrap } from '../../lib/supabase';

/**
 * Banco de objeciones y desempeño de closers: análisis con IA de las grabaciones de Fathom
 * (función call-analysis). Solo admin.
 */

export type CallType = 'b2b' | 'b2c' | 'otra';
export type Handled = 'bien' | 'mal' | 'no_se_trato';

export interface Analysis {
  tipo: CallType;
  resumen: string;
  perfil_lead: string;
  resultado_percibido: 'cerro' | 'sena' | 'seguimiento' | 'no_cerro' | 'no_aplica';
  objeciones: { codigo: string; etiqueta: string; matriz: 'logistica' | 'miedo' | 'humo'; tema: string; frase_textual: string; minuto: string; manejo: Handled; comentario_manejo: string }[];
  dolores: { frase_textual: string; minuto: string; tema: string }[];
  deseos: { frase_textual: string; minuto: string; tema: string }[];
  desempeno: {
    puntaje: number;
    bloques: { bloque: string; estado: 'bien' | 'mal' | 'falto'; comentario: string }[];
    preguntas_faltantes: string[];
    preguntas_mal_hechas: { lo_que_dijo: string; problema: string; como_deberia: string }[];
    reglas_rotas: string[];
    lo_mejor: string[];
    a_mejorar: string[];
  };
  ideas_contenido: { idea: string; por_que: string }[];
}

export interface SaleInfo { result: 'cerro' | 'no_cerro' | 'seguimiento' | null; program: string | null; amount_total: number | null; currency: string | null }

export interface CallAnalysisRow {
  fathom_call_id: string;
  status: 'pendiente' | 'procesando' | 'listo' | 'error' | 'omitida';
  call_type: CallType | null;
  closer_name: string | null;
  score: number | null;
  closer_talk_pct: number | null;
  analysis: Analysis | null;
  error: string | null;
  analyzed_at: string | null;
  call: { id: string; title: string; recording_start_time: string | null; duration_sec: number | null; recorded_by_name: string | null; closer: { name: string } | null; sales_call: SaleInfo | null };
}

export interface Insight {
  id: string;
  fathom_call_id: string;
  kind: 'objecion' | 'dolor' | 'deseo';
  code: string | null;
  label: string | null;
  matrix: 'logistica' | 'miedo' | 'humo' | null;
  theme: string | null;
  quote: string;
  handled: Handled | null;
  note: string | null;
  at: string | null;
  call: { id: string; title: string; recording_start_time: string | null; closer: { name: string } | null; recorded_by_name: string | null; sales_call: SaleInfo | null };
}

export interface WeeklyReport {
  week_start: string;
  week_end: string;
  status: 'pendiente' | 'procesando' | 'listo' | 'error';
  calls_count: number;
  error: string | null;
  requested_by_name: string | null;
  generated_at: string | null;
  updated_at: string;
  stats: {
    llamadas: number; b2b: number; b2c: number; cerradas: number;
    por_closer: Record<string, { llamadas: number; puntaje_promedio: number | null; habla_equipo_pct: number | null; cerradas: number }>;
    objeciones: { codigo: string; etiqueta: string; veces: number; bien: number; mal: number; no_se_trato: number; en_ventas: number }[];
  } | null;
  report: {
    resumen_equipo: string;
    conclusiones: string[];
    objeciones_clave: { codigo: string; etiqueta: string; por_que_aparece: string; como_responder: string }[];
    por_closer: { closer: string; resumen: string; fortalezas: string[]; a_mejorar: string[]; preguntas_que_mas_faltaron: string[]; foco_semana_que_viene: string }[];
    marketing: {
      angulos: { angulo: string; evidencia: string }[];
      ideas_contenido: { formato: string; idea: string; gancho: string }[];
      frases_para_copy: string[];
      objeciones_a_romper_en_contenido: string[];
    };
    acciones_semana_que_viene: string[];
  } | null;
}

const CALL = 'call:fathom_calls!inner(id, title, recording_start_time, duration_sec, recorded_by_name, closer:sales_reps(name), sales_call:sales_calls(result, program, amount_total, currency))';

/** Análisis de las grabaciones de un rango (por la hora de la grabación). */
export async function fetchAnalyses(from: string, to: string) {
  const out: CallAnalysisRow[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from('call_analyses').select(`fathom_call_id, status, call_type, closer_name, score, closer_talk_pct, analysis, error, analyzed_at, ${CALL}`)
      .gte('call.recording_start_time', from).lt('call.recording_start_time', to)
      .range(page * 500, page * 500 + 499);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as CallAnalysisRow[]));
    if (!data || data.length < 500) break;
  }
  return out.sort((a, b) => (b.call.recording_start_time ?? '').localeCompare(a.call.recording_start_time ?? ''));
}

export async function fetchInsights(from: string, to: string) {
  const out: Insight[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from('call_insights')
      .select('*, call:fathom_calls!inner(id, title, recording_start_time, recorded_by_name, closer:sales_reps(name), sales_call:sales_calls(result, program, amount_total, currency))')
      .gte('call.recording_start_time', from).lt('call.recording_start_time', to)
      .range(page * 1000, page * 1000 + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as Insight[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const fetchAnalysis = async (callId: string) =>
  unwrap(await supabase.from('call_analyses').select('*').eq('fathom_call_id', callId).maybeSingle()) as Omit<CallAnalysisRow, 'call'> | null;

export const fetchWeeklyReports = async () =>
  unwrap(await supabase.from('call_weekly_reports').select('*').order('week_start', { ascending: false })) as WeeklyReport[];

async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('call-analysis', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const detail = ctx ? await ctx.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  if (data?.ok === false) throw new Error(data.error ?? 'Error');
  return data as { ok: true; week_start?: string; week_end?: string; llamadas?: number };
}

/** Analiza las llamadas de la semana que falten y arma el resumen. force: vuelve a analizar todas. */
export const runWeek = (weekStart: string, force = false) => invoke({ action: 'week', week_start: weekStart, force });
export const analyzeCall = (callId: string) => invoke({ action: 'analyze', call_id: callId });

// ---------- Fechas (semanas de sábado a viernes, hora Argentina) ----------

const AR = -3 * 3_600_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Sábado de la semana (hora Argentina) que contiene ese instante. */
export function weekStartOf(at: number) {
  const ar = new Date(at + AR);
  const back = (ar.getUTCDay() + 1) % 7;
  return iso(new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() - back)));
}
/** Día (YYYY-MM-DD, hora Argentina) → instante de las 00:00 en Argentina. */
export const dayStart = (day: string) => new Date(`${day}T03:00:00Z`).toISOString();
export const addDays = (day: string, n: number) => iso(new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000));
export const todayAr = () => iso(new Date(Date.now() + AR));

export type Period = 'semana' | 'semana_pasada' | 'ultimo_mes' | 'mes_pasado' | 'rango';
export const PERIODS: [Period, string][] = [
  ['semana', 'Esta semana'], ['semana_pasada', 'Semana pasada'], ['ultimo_mes', 'Últimos 30 días'], ['mes_pasado', 'Mes pasado'], ['rango', 'Elegir fechas'],
];

/** [desde, hasta] como días (YYYY-MM-DD, hasta incluido). */
export function periodDays(p: Period, custom: { from: string; to: string }): { from: string; to: string } {
  const today = todayAr();
  if (p === 'semana') return { from: weekStartOf(Date.now()), to: today };
  if (p === 'semana_pasada') {
    const ws = addDays(weekStartOf(Date.now()), -7);
    return { from: ws, to: addDays(ws, 6) };
  }
  if (p === 'ultimo_mes') return { from: addDays(today, -29), to: today };
  if (p === 'mes_pasado') {
    const [y, m] = today.split('-').map(Number);
    const first = iso(new Date(Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 1)));
    const last = iso(new Date(Date.UTC(y, m - 1, 0)));
    return { from: first, to: last };
  }
  return custom;
}

export const fmtDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });

// ---------- Etiquetas ----------

export const MATRIX_LABEL: Record<string, string> = { logistica: 'Logística', miedo: 'Miedo', humo: 'Humo' };
export const HANDLED_LABEL: Record<Handled, string> = { bien: 'Bien manejada', mal: 'Mal manejada', no_se_trato: 'No se trató' };
export const HANDLED_TONE: Record<Handled, 'ok' | 'bad' | 'warn'> = { bien: 'ok', mal: 'bad', no_se_trato: 'warn' };
export const TYPE_LABEL: Record<CallType, string> = { b2b: 'B2B · Génesis', b2c: 'B2C · Mentoría', otra: 'No es de venta' };
export const PROGRAMS = ['Genesis Lite', 'Genesis OS', 'Campus'] as const;

/** Grupo de compra del lead de una llamada, para filtrar las estadísticas. */
export function saleGroup(s: SaleInfo | null): 'compro' | 'no_compro' | 'sin_resultado' {
  if (s?.result === 'cerro') return 'compro';
  if (s?.result === 'no_cerro' || s?.result === 'seguimiento') return 'no_compro';
  return 'sin_resultado';
}

export const scoreTone = (n: number | null) => (n === null ? 'muted' : n >= 75 ? 'ok' : n >= 50 ? 'warn' : 'bad');
export const closerOf = (r: { closer_name?: string | null; call: { closer: { name: string } | null; recorded_by_name: string | null } }) =>
  r.call.closer?.name ?? r.closer_name ?? r.call.recorded_by_name ?? 'Sin closer';
