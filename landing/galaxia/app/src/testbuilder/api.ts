// Datos del Test Builder en Supabase (tablas tb_* y kb_docs; ver la migración 20261217180000).
import { supabase, unwrap } from '../lib/supabase';
import type { AgentId, ConnectionId } from './agents';
import type { DayRow, SetRow } from './tracker';

export type StepStatus = 'sin_empezar' | 'trabajando' | 'esperando' | 'listo';

export type TbTest = {
  id: string; user_id: string; name: string; product: string; niche: string; current_step: string;
  archived: boolean; created_at: string; updated_at: string;
};
export type TbStep = {
  test_id: string; step: string; status: StepStatus; waiting_for: string; summary: string;
  output: Record<string, unknown>; session_id: string | null; updated_at: string;
};
export type TbMessage = { id: number; test_id: string | null; agent: string; role: 'user' | 'assistant'; content: string; created_at: string };
export type TbCost = { test_id: string; unit_cost: number; currency: 'ARS' | 'USD'; units_note: string; set_at: string };
export type TbConnection = { provider: ConnectionId; status: 'pendiente' | 'conectado' | 'error'; detail: Record<string, unknown>; verified_at: string | null };
export type KbHit = { slug: string; kind: string; title: string; snippet: string; rank: number; doc_date: string | null };
export type KbDoc = { slug: string; kind: string; title: string; body: string; doc_date?: string | null };

/** El usuario logueado. Las consultas filtran por él: un superadmin ve todo por RLS y acá solo queremos lo suyo. */
async function me() {
  const id = (await supabase.auth.getSession()).data.session?.user.id;
  if (!id) throw new Error('Tu sesión se cerró. Volvé a entrar al campus.');
  return id;
}

export async function listTests(): Promise<TbTest[]> {
  return (unwrap(await supabase.from('tb_tests').select('*').eq('user_id', await me()).eq('archived', false).order('created_at', { ascending: false })) ?? []) as TbTest[];
}

export async function createTest(fields: { name: string; product?: string; niche?: string }): Promise<TbTest> {
  return unwrap(await supabase.from('tb_tests').insert({ name: fields.name.slice(0, 120), product: fields.product ?? '', niche: fields.niche ?? '' }).select('*').single()) as TbTest;
}

export async function updateTest(id: string, fields: Partial<Pick<TbTest, 'name' | 'product' | 'niche' | 'current_step' | 'archived'>>) {
  unwrap(await supabase.from('tb_tests').update(fields).eq('id', id));
}

export async function listSteps(testId: string): Promise<TbStep[]> {
  return (unwrap(await supabase.from('tb_steps').select('*').eq('test_id', testId)) ?? []) as TbStep[];
}

export async function saveStep(testId: string, step: AgentId, fields: Partial<Pick<TbStep, 'status' | 'waiting_for' | 'summary' | 'output' | 'session_id'>>) {
  return unwrap(await supabase.from('tb_steps').upsert({ test_id: testId, step, ...fields }, { onConflict: 'test_id,step' }).select('*').single()) as TbStep;
}

export async function getCost(testId: string): Promise<TbCost | null> {
  return unwrap(await supabase.from('tb_costs').select('test_id,unit_cost,currency,units_note,set_at').eq('test_id', testId).maybeSingle());
}

export async function listMessages(testId: string | null, agent: AgentId | string, limit = 200): Promise<TbMessage[]> {
  let q = supabase.from('tb_messages').select('id,test_id,agent,role,content,created_at').eq('user_id', await me()).eq('agent', agent).order('created_at', { ascending: true }).limit(limit);
  q = testId ? q.eq('test_id', testId) : q.is('test_id', null);
  return (unwrap(await q) ?? []) as TbMessage[];
}

export async function addMessage(testId: string | null, agent: AgentId | string, role: 'user' | 'assistant', content: string) {
  return unwrap(await supabase.from('tb_messages').insert({ test_id: testId, agent, role, content: content.slice(0, 200_000) }).select('id,test_id,agent,role,content,created_at').single()) as TbMessage;
}

export async function listConnections(): Promise<TbConnection[]> {
  return (unwrap(await supabase.from('tb_connections').select('provider,status,detail,verified_at').eq('user_id', await me())) ?? []) as TbConnection[];
}

export async function setConnection(provider: ConnectionId, status: TbConnection['status'], detail: Record<string, unknown> = {}) {
  unwrap(await supabase.from('tb_connections').upsert({ provider, status, detail, verified_at: status === 'conectado' ? new Date().toISOString() : null }, { onConflict: 'user_id,provider' }));
}

// El cerebro se lee con las funciones kb_search y kb_leer (cupo diario y registro en la base, ver la migración
// 20261220090000_ia_seguridad). Si kb_leer no está en la base, se lee como antes.
const noExiste = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? '')));

/** Las palabras que pesan de una búsqueda, unidas con "or": la búsqueda normal pide que estén todas juntas. */
function conAlguna(q: string): string | null {
  const vistas = new Set<string>();
  const ws = (q.toLowerCase().match(/[a-záéíóúüñ0-9]{4,}/g) ?? []).filter((w) => !vistas.has(w) && vistas.add(w)).slice(0, 8);
  return ws.length > 1 ? ws.join(' or ') : null;
}

export async function kbSearch(q: string, agent: AgentId | null, n = 6): Promise<KbHit[]> {
  const buscar = async (texto: string, ag: AgentId | null) => unwrap(await supabase.rpc('kb_search', { q: texto, agent: ag, n })) as KbHit[];
  let hits = await buscar(q, agent);
  // Sin resultados en lo del agente: se busca en todo el cerebro
  if (!hits.length && agent) hits = await buscar(q, null);
  if (hits.length) return hits;
  // Con todas las palabras juntas no hubo nada (pasa con búsquedas largas): alcanza con que esté alguna.
  const alguna = conAlguna(q);
  if (!alguna) return hits;
  hits = await buscar(alguna, agent);
  if (!hits.length && agent) hits = await buscar(alguna, null);
  return hits;
}

/** Un documento entero; si está partido, junta sus partes. kind 'cupo' = se alcanzó el límite de lecturas del día. */
export async function kbRead(slug: string, agent?: AgentId): Promise<KbDoc | null> {
  const { data, error } = await supabase.rpc('kb_leer', { p_slug: slug, p_agente: agent ?? null });
  if (!error) {
    const row = ((data ?? []) as KbDoc[])[0];
    return row ?? null;
  }
  if (!noExiste(error)) throw new Error(error.message);
  const one = unwrap(await supabase.from('kb_docs').select('slug,kind,title,body,doc_date').eq('slug', slug).maybeSingle()) as KbDoc | null;
  if (one) return one;
  const parts = unwrap(await supabase.from('kb_docs').select('slug,kind,title,body').like('slug', `${slug.replace(/[\\%_]/g, (c) => `\\${c}`)}.p%`).order('slug')) as KbDoc[];
  if (!parts.length) return null;
  parts.sort((a, b) => Number(a.slug.split('.p').pop()) - Number(b.slug.split('.p').pop()));
  return { slug, kind: parts[0].kind, title: parts[0].title.replace(/ \(parte \d+ de \d+\)$/, ''), body: parts.map((p) => p.body).join('\n\n') };
}

export type TbApproval = { test_id: string; step: string; note: string; approved_at: string };

export async function listApprovals(testId: string): Promise<TbApproval[]> {
  return (unwrap(await supabase.from('tb_approvals').select('test_id,step,note,approved_at').eq('test_id', testId)) ?? []) as TbApproval[];
}

// ---------- Equipo Genesis (superadmin) ----------

export type AdminTestRow = TbTest & {
  owner: { full_name: string | null; email: string | null } | null;
  steps: Pick<TbStep, 'step' | 'status' | 'summary' | 'waiting_for' | 'output' | 'updated_at'>[];
  cost: TbCost | null;
  costNotes: string;
  approvals: TbApproval[];
};

export async function adminListTests(): Promise<AdminTestRow[]> {
  const tests = (unwrap(await supabase.from('tb_tests').select('*').eq('archived', false).order('updated_at', { ascending: false }).limit(300)) ?? []) as TbTest[];
  if (!tests.length) return [];
  const ids = tests.map((t) => t.id);
  const owners = [...new Set(tests.map((t) => t.user_id))];
  const [steps, costs, approvals, profiles, notes] = await Promise.all([
    supabase.from('tb_steps').select('test_id,step,status,summary,waiting_for,output,updated_at').in('test_id', ids).in('step', ['validador', 'cotizacion', 'investigador', 'buscador']),
    supabase.from('tb_costs').select('test_id,unit_cost,currency,units_note,set_at').in('test_id', ids),
    supabase.from('tb_approvals').select('test_id,step,note,approved_at').in('test_id', ids),
    supabase.from('profiles').select('id,full_name,email').in('id', owners),
    supabase.from('tb_cost_notes').select('test_id,notes').in('test_id', ids),
  ]);
  const nt = (unwrap(notes) ?? []) as { test_id: string; notes: string }[];
  const st = (unwrap(steps) ?? []) as (TbStep & { test_id: string })[];
  const co = (unwrap(costs) ?? []) as TbCost[];
  const ap = (unwrap(approvals) ?? []) as TbApproval[];
  const pr = (unwrap(profiles) ?? []) as { id: string; full_name: string | null; email: string | null }[];
  return tests.map((t) => ({
    ...t,
    owner: pr.find((p) => p.id === t.user_id) ?? null,
    steps: st.filter((x) => x.test_id === t.id),
    cost: co.find((c) => c.test_id === t.id) ?? null,
    costNotes: nt.find((x) => x.test_id === t.id)?.notes ?? '',
    approvals: ap.filter((a) => a.test_id === t.id),
  }));
}

export async function adminSetCost(testId: string, fields: { unit_cost: number; currency: 'ARS' | 'USD'; units_note: string; notes: string }) {
  const by = await me();
  const { notes, ...cost } = fields;
  unwrap(await supabase.from('tb_costs').upsert({ test_id: testId, ...cost, set_by: by, set_at: new Date().toISOString() }, { onConflict: 'test_id' }));
  unwrap(await supabase.from('tb_cost_notes').upsert({ test_id: testId, notes }, { onConflict: 'test_id' }));
  // El paso de Cotización queda listo para el alumno.
  unwrap(await supabase.from('tb_steps').upsert({ test_id: testId, step: 'cotizacion', status: 'listo', waiting_for: '', summary: 'Costo por unidad cargado.' }, { onConflict: 'test_id,step' }));
}

export async function adminApprove(testId: string, step: AgentId, note: string) {
  const by = await me();
  unwrap(await supabase.from('tb_approvals').upsert({ test_id: testId, step, note: note.slice(0, 2000), approved_by: by, approved_at: new Date().toISOString() }, { onConflict: 'test_id,step' }));
  // El visto bueno queda como nota del equipo: el paso lo cierra el Validador con su veredicto.
}

export async function adminRevoke(testId: string, step: AgentId) {
  unwrap(await supabase.from('tb_approvals').delete().eq('test_id', testId).eq('step', step));
  // El visto bueno del equipo es opcional: sacarlo no frena el paso del alumno.
}

// ---------- Cerebro de Genesis (kb_docs), lo carga el equipo ----------

export type KbUpload = { slug: string; kind: string; title: string; agents: string[]; source: string; body: string };

export async function kbStats(): Promise<{ count: number; updated_at: string | null }> {
  const { count, error } = await supabase.from('kb_docs').select('slug', { count: 'exact', head: true });
  if (error) throw new Error(error.message);
  const last = unwrap(await supabase.from('kb_docs').select('updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle()) as { updated_at: string } | null;
  return { count: count ?? 0, updated_at: last?.updated_at ?? null };
}

const KINDS = ['clase', 'skill', 'sop', 'regla', 'fabrica', 'conocimiento', 'recurso'];

/** Revisa el archivo que genera scripts/cerebro-a-campus.mjs --json. */
export function parseKbFile(text: string): KbUpload[] {
  const data = JSON.parse(text) as unknown;
  const list = (Array.isArray(data) ? data : (data as { docs?: unknown })?.docs) as unknown;
  if (!Array.isArray(list) || !list.length) throw new Error('El archivo no tiene documentos.');
  return list.map((d, i) => {
    const x = d as Partial<KbUpload>;
    if (typeof x.slug !== 'string' || !/^[a-z0-9][a-z0-9/_.-]{1,160}$/.test(x.slug)) throw new Error(`El documento ${i + 1} tiene un slug inválido.`);
    if (!KINDS.includes(String(x.kind))) throw new Error(`${x.slug}: tipo "${x.kind}" desconocido.`);
    if (typeof x.title !== 'string' || typeof x.body !== 'string' || !x.body.trim()) throw new Error(`${x.slug}: falta el título o el texto.`);
    return { slug: x.slug, kind: String(x.kind), title: x.title.slice(0, 500), agents: Array.isArray(x.agents) ? x.agents.map(String) : [], source: typeof x.source === 'string' ? x.source : '', body: x.body };
  });
}

/** Sube el cerebro en tandas y borra los documentos que ya no están en el archivo (las llamadas no se tocan). */
export async function kbUpload(docs: KbUpload[], onProgress: (done: number) => void) {
  const BATCH = 40;
  for (let i = 0; i < docs.length; i += BATCH) {
    unwrap(await supabase.from('kb_docs').upsert(docs.slice(i, i + BATCH), { onConflict: 'slug' }));
    onProgress(Math.min(docs.length, i + BATCH));
  }
  const keep = new Set(docs.map((d) => d.slug));
  const existing: { slug: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const page = (unwrap(await supabase.from('kb_docs').select('slug').not('kind', 'in', '(llamada,aprendizaje)').order('slug').range(from, from + 999)) ?? []) as { slug: string }[];
    existing.push(...page);
    if (page.length < 1000) break;
  }
  const stale = existing.map((e) => e.slug).filter((s) => !keep.has(s));
  for (let i = 0; i < stale.length; i += 100) unwrap(await supabase.from('kb_docs').delete().not('kind', 'in', '(llamada,aprendizaje)').in('slug', stale.slice(i, i + 100)));
  return { uploaded: docs.length, removed: stale.length };
}

// ---------- Llamadas grupales (Fathom) en el cerebro ----------

export type CallRow = { id: string; title: string | null; at: string | null; minutes: number | null; recorded_by: string | null; included: boolean | null; label: string; in_brain: boolean; speakers: number | null; students: number | null; auto: boolean };
export type CallSettings = {
  call_title_contains: string; last_calls_sync_at: string | null; last_calls_sync_count: number | null;
  /** Regla por participantes: entra sola si dura auto_min_minutes y hablan auto_min_students alumnos o auto_min_speakers personas. */
  auto_group?: boolean; auto_min_students?: number; auto_min_speakers?: number; auto_min_minutes?: number;
};

/** Las llamadas de Fathom (solo el equipo las ve) con si están elegidas para el cerebro. */
export async function adminListCalls(): Promise<CallRow[]> {
  type F = { id: string; title: string | null; recording_start_time: string | null; duration_sec: number | null; recorded_by_name: string | null };
  const calls = (unwrap(await supabase.from('fathom_calls').select('id,title,recording_start_time,duration_sec,recorded_by_name').order('recording_start_time', { ascending: false, nullsFirst: false }).limit(300)) ?? []) as F[];
  const sources = (unwrap(await supabase.from('kb_call_sources').select('fathom_call_id,included,label')) ?? []) as { fathom_call_id: string; included: boolean; label: string }[];
  const docs = (unwrap(await supabase.from('kb_docs').select('slug').eq('kind', 'llamada')) ?? []) as { slug: string }[];
  const bySrc = new Map(sources.map((x) => [x.fathom_call_id, x]));
  const inBrain = new Set(docs.map((d) => d.slug.slice(-8)));
  // Quiénes hablan y si entra sola por la regla de participantes (si la base todavía no la tiene, queda vacío).
  type A = { fathom_call_id: string; speakers: number; students: number; auto: boolean };
  const autoRes = await supabase.rpc('kb_calls_auto');
  const byAuto = new Map(((autoRes.error ? [] : autoRes.data) as A[] | null ?? []).map((x) => [x.fathom_call_id, x]));
  return calls.map((c) => ({
    id: c.id, title: c.title, at: c.recording_start_time, minutes: c.duration_sec == null ? null : Math.round(c.duration_sec / 60), recorded_by: c.recorded_by_name,
    included: bySrc.get(c.id)?.included ?? null, label: bySrc.get(c.id)?.label ?? '', in_brain: inBrain.has(c.id.slice(0, 8)),
    speakers: byAuto.get(c.id)?.speakers ?? null, students: byAuto.get(c.id)?.students ?? null, auto: byAuto.get(c.id)?.auto ?? false,
  }));
}

export async function adminCallSettings(): Promise<CallSettings> {
  const empty = { call_title_contains: '', last_calls_sync_at: null, last_calls_sync_count: null };
  // Con la regla por participantes; si la base todavía no tiene esas columnas, se lee lo de antes.
  const full = await supabase.from('kb_sync_settings').select('call_title_contains,last_calls_sync_at,last_calls_sync_count,auto_group,auto_min_students,auto_min_speakers,auto_min_minutes').eq('id', 1).maybeSingle();
  if (!full.error) return (full.data ?? empty) as CallSettings;
  return (unwrap(await supabase.from('kb_sync_settings').select('call_title_contains,last_calls_sync_at,last_calls_sync_count').eq('id', 1).maybeSingle()) ?? empty) as CallSettings;
}

/** Prende o apaga la regla por participantes. */
export async function adminSetCallAuto(on: boolean) {
  unwrap(await supabase.from('kb_sync_settings').update({ auto_group: on }).eq('id', 1));
}

/** included null = vuelve a las reglas (título o participantes). */
export async function adminSetCall(id: string, included: boolean | null, label = '') {
  if (included === null) unwrap(await supabase.from('kb_call_sources').delete().eq('fathom_call_id', id));
  else unwrap(await supabase.from('kb_call_sources').upsert({ fathom_call_id: id, included, label: label.slice(0, 120), added_by: await me() }, { onConflict: 'fathom_call_id' }));
}

export async function adminSetCallRule(text: string) {
  unwrap(await supabase.from('kb_sync_settings').update({ call_title_contains: text.trim().slice(0, 80) }).eq('id', 1));
}

/** Rehace con Claude los criterios del método que salen de las llamadas (sin alumnos, marcas ni fechas). Tarda 1 o 2 minutos. */
export async function adminRegenerarAprendizajes(): Promise<{ temas: number; criterios: number; descartados: number }> {
  const { data, error } = await supabase.functions.invoke('cerebro-aprendizajes', { body: { action: 'regenerar' } });
  if (error) throw new Error('No se pudieron rehacer los criterios. Probá de nuevo en un rato.');
  if (data?.ok === false) throw new Error(String(data.error ?? 'No se pudieron rehacer los criterios.'));
  return { temas: Number(data?.temas) || 0, criterios: Number(data?.criterios) || 0, descartados: Number(data?.descartados) || 0 };
}

/** Pasa ya las llamadas elegidas al cerebro (sola corre cada hora). */
export async function adminSyncCalls(): Promise<number> {
  return Number(unwrap(await supabase.rpc('kb_sync_calls')));
}

// ---------- Tracker ----------

export async function listTrackerSets(testId: string): Promise<SetRow[]> {
  return (unwrap(await supabase.from('tb_tracker_sets').select('code,concept,name,launched_on,active,daily_budget_usd,confirmed,notes,meta_adset_id').eq('test_id', testId).order('code')) ?? []) as SetRow[];
}

export async function listTrackerDays(testId: string, from?: string): Promise<DayRow[]> {
  // Supabase corta cada pedido en 1000 filas: se lee por páginas para no perder los días nuevos.
  const out: DayRow[] = [];
  for (let i = 0; i < 100_000; i += 1000) {
    let q = supabase.from('tb_tracker_days').select('set_code,ad_code,ad_name,day,spend_usd,sales,revenue,impressions,reach,link_clicks,views_3s,thruplays,visits,carts,checkouts,ad_active')
      .eq('test_id', testId).order('day').order('set_code').order('ad_code').range(i, i + 999);
    if (from) q = q.gte('day', from);
    const page = (unwrap(await q) ?? []) as DayRow[];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out.map((r) => ({ ...r, spend_usd: Number(r.spend_usd), revenue: Number(r.revenue) }));
}

export async function upsertTrackerSet(testId: string, set: Partial<SetRow> & { code: string }) {
  unwrap(await supabase.from('tb_tracker_sets').upsert({ test_id: testId, ...set }, { onConflict: 'test_id,code' }));
}

export async function upsertTrackerDays(testId: string, rows: (Partial<DayRow> & { set_code: string; day: string })[]) {
  if (!rows.length) return;
  unwrap(await supabase.from('tb_tracker_days').upsert(rows.map((r) => ({ test_id: testId, ad_code: '', ...r })), { onConflict: 'test_id,set_code,ad_code,day' }));
}

export async function confirmTrackerSet(testId: string, code: string, confirmed: 'ganador' | 'no_ganador' | null) {
  unwrap(await supabase.from('tb_tracker_sets').update({ confirmed, confirmed_at: confirmed ? new Date().toISOString() : null }).eq('test_id', testId).eq('code', code));
}

/** El CPA de equilibrio en dólares que guardó la Oferta. */
export async function breakEvenUsd(testId: string): Promise<number | null> {
  const st = (await listSteps(testId)).find((s) => s.step === 'oferta');
  const v = Number((st?.output?.datos as { cpa_equilibrio_usd?: unknown } | undefined)?.cpa_equilibrio_usd);
  return Number.isFinite(v) && v > 0 ? v : null;
}
