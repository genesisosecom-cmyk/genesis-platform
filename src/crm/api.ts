import { supabase, unwrap } from '../lib/supabase';
import { safeName } from '../content/files';
import type { Cadence, Commission, CrmAgent, CrmResource, CrmSettings, Launch, LaunchProgress, Lead, LeadEvent, LeadLaunch, Payment, PostClassStatus, SalesCall, SalesRep, SalesReport } from '../lib/types';

export type LeadRow = LeadLaunch & { lead: Lead };
export type CallRow = SalesCall & { lead_launch: LeadRow };

export const POST_CLASS_STATUSES: PostClassStatus[] = ['Nuevo lead', 'No atendió', 'Agendado', 'No se cerró', 'Cliente · falta onboarding', 'Cliente'];
/** Estados en los que el lead ya no necesita seguimiento del SDR. */
export const CLOSED_STATUSES: (PostClassStatus | null)[] = ['No se cerró', 'Cliente · falta onboarding', 'Cliente'];
const SALE_STATUSES: (PostClassStatus | null)[] = ['Cliente · falta onboarding', 'Cliente'];

export const isSale = (r: LeadLaunch) => SALE_STATUSES.includes(r.post_class_status);

export const RECEIPTS_BUCKET = 'receipts';

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** PostgREST devuelve hasta 1000 filas por request: pide de a páginas. */
async function fetchAll<T>(page: (from: number, to: number) => Page<T>) {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const chunk = unwrap(await page(from, from + size - 1)) ?? [];
    rows.push(...chunk);
    if (chunk.length < size) return rows;
  }
}

// ---------- Lecturas ----------

export const fetchLaunches = async () =>
  unwrap(await supabase.from('launches').select('*').order('starts_at', { ascending: false })) as Launch[];

/** Leads de un lanzamiento; con `sdrId`, solo los de ese SDR. */
export const fetchLeadRows = (launchId: string, sdrId?: string) =>
  fetchAll<LeadRow>((from, to) => {
    let q = supabase.from('lead_launches').select(sdrId ? '*, lead:leads!inner(*)' : '*, lead:leads(*)').eq('launch_id', launchId);
    if (sdrId) q = q.eq('lead.sdr_id', sdrId);
    return q.order('optin_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).range(from, to) as unknown as Page<LeadRow>;
  });

/** El chat de Instagram de cada lead. Solo lo recibe quien puede ver Dm Instagram; para el resto viene vacío. */
export interface LeadChat { id: string; lead_id: string; usuario: string | null; nombre: string; foto: string | null; origen: 'comentario' | 'historia' | 'seguidor' | 'directo' | null; ultimo_en: string | null; ultimo_de: string | null; sin_leer: number }
export const fetchLeadChats = () =>
  fetchAll<LeadChat>((from, to) => supabase.from('dm_conversaciones').select('id, lead_id, usuario, nombre, foto, origen, ultimo_en, ultimo_de, sin_leer').not('lead_id', 'is', null).order('ultimo_en', { ascending: false }).order('id').range(from, to) as unknown as Page<LeadChat>);

export const fetchLeadRow = async (id: string) =>
  unwrap(await supabase.from('lead_launches').select('*, lead:leads(*)').eq('id', id).single()) as LeadRow;

export const fetchLeadEvents = async (leadId: string) =>
  unwrap(await supabase.from('lead_events').select('*').eq('lead_id', leadId).order('created_at', { ascending: false })) as LeadEvent[];

export const fetchCallsOf = async (leadLaunchId: string) =>
  unwrap(await supabase.from('sales_calls').select('*').eq('lead_launch_id', leadLaunchId).order('scheduled_at', { ascending: false })) as SalesCall[];

/** Llamadas con su lead; filtradas por closer y/o lanzamiento. */
export const fetchCalls = ({ closerId, launchId }: { closerId?: string; launchId?: string }) =>
  fetchAll<CallRow>((from, to) => {
    let q = supabase.from('sales_calls').select('*, lead_launch:lead_launches!inner(*, lead:leads(*))');
    if (closerId) q = q.eq('closer_id', closerId);
    if (launchId) q = q.eq('lead_launch.launch_id', launchId);
    return q.order('scheduled_at', { ascending: true }).range(from, to) as unknown as Page<CallRow>;
  });

export const fetchCall = async (id: string) =>
  unwrap(await supabase.from('sales_calls').select('*, lead_launch:lead_launches(*, lead:leads(*))').eq('id', id).single()) as CallRow;


export const fetchSalesReps = async () =>
  unwrap(await supabase.from('sales_reps').select('*').order('name')) as SalesRep[];

/** Cantidad de leads asignados a cada SDR (todos los lanzamientos). */
export async function fetchLeadCountBySdr() {
  const rows = await fetchAll<{ sdr_id: string | null }>((from, to) => supabase.from('leads').select('sdr_id').range(from, to));
  return rows.reduce<Record<string, number>>((acc, r) => (r.sdr_id ? { ...acc, [r.sdr_id]: (acc[r.sdr_id] ?? 0) + 1 } : acc), {});
}

export const fetchSettings = async () =>
  unwrap(await supabase.from('crm_settings').select('*').single()) as CrmSettings;

// ---------- Admin: equipo y configuración ----------

export type RepInput = Pick<SalesRep, 'name' | 'whatsapp_url' | 'profile_id' | 'sdr_status' | 'closer_status' | 'setter_status' | 'sdr_weight' | 'sdr_segment'>;

export async function saveRep(id: string | null, input: RepInput) {
  if (id) unwrap(await supabase.from('sales_reps').update(input).eq('id', id));
  else unwrap(await supabase.from('sales_reps').insert(input));
}

export async function saveDefaultWhatsapp(url: string) {
  unwrap(await supabase.from('crm_settings').update({ default_whatsapp_url: url, updated_at: new Date().toISOString() }).eq('id', true));
}

// ---------- Acciones (funciones crm_* de la base: validan permisos y dejan historial) ----------

async function rpc<T = void>(fn: string, args: Record<string, unknown>) {
  return unwrap(await supabase.rpc(fn, args)) as T;
}

export const setStatus = (leadLaunchId: string, status: PostClassStatus, note?: string) =>
  rpc('crm_set_status', { p_lead_launch: leadLaunchId, p_status: status, p_note: note ?? null });

export const addNote = (leadLaunchId: string, text: string) => rpc('crm_add_note', { p_lead_launch: leadLaunchId, p_text: text });

export const setNextAction = (leadLaunchId: string, text: string, at: string | null) =>
  rpc('crm_set_next_action', { p_lead_launch: leadLaunchId, p_text: text, p_at: at });

export const scheduleCall = (leadLaunchId: string, closerId: string, at: string, note: string) =>
  rpc<string>('crm_schedule_call', { p_lead_launch: leadLaunchId, p_closer: closerId, p_at: at, p_note: note });

export const rescheduleCall = (callId: string, at: string) => rpc('crm_reschedule_call', { p_call: callId, p_at: at });

export interface SalePayment {
  amount: number;
  method: string;
  paid_at: string;
  receipt_path?: string | null;
}
export interface Installment {
  amount: number;
  due_date: string;
}

/** Campos del reporte por fases que se cargan desde el panel. */
export type ReportInput = Partial<Pick<SalesReport, 'first_touch' | 'last_touch' | 'entry_quote' | 'pain' | 'pain_quote' | 'beliefs' | 'buy_reason' | 'no_close_reason' | 'objections' | 'lane' | 'goes_to'>>;

export interface CallResultInput {
  result: 'no_cerro' | 'cerro' | 'seguimiento';
  note: string;
  /** Reporte por fases: sin reporte la base no deja cerrar la llamada. */
  report?: ReportInput | null;
  program?: string;
  amountTotal?: number;
  currency?: string;
  payments?: SalePayment[];
  installments?: Installment[];
  followupAt?: string | null;
}

export const recordCallResult = (callId: string, r: CallResultInput) =>
  rpc<{ client_id: string | null; new_client: boolean; collected: number }>('crm_record_call_result', {
    p_call: callId,
    p_result: r.result,
    p_note: r.note,
    p_program: r.program ?? null,
    p_amount_total: r.amountTotal ?? null,
    p_currency: r.currency ?? 'USD',
    p_payments: r.payments ?? [],
    p_installments: r.installments ?? [],
    p_followup_at: r.followupAt ?? null,
    p_report: r.report ?? null,
  });

// ---------- Reporte de ventas por fases (SOP 04) ----------

export type ReportRow = SalesReport & { lead_launch: LeadRow; sales_call: SalesCall | null };

/** Guarda (o completa) el reporte del lead; con `callId`, el de esa llamada. */
export const saveReport = (leadLaunchId: string, callId: string | null, report: ReportInput) =>
  rpc<string>('crm_save_report', { p_lead_launch: leadLaunchId, p_call: callId, p: report });

export const fetchReportOf = async (leadLaunchId: string, callId: string | null) => {
  const rows = unwrap(await supabase.from('sales_reports').select('*').eq('lead_launch_id', leadLaunchId).order('created_at', { ascending: false })) as SalesReport[];
  return rows.find((r) => r.sales_call_id === callId) ?? rows.find((r) => !r.sales_call_id) ?? null;
};

/** Reportes con su lead y su llamada; con `launchIds`, solo los de esos ciclos. */
export const fetchReports = (launchIds?: string[]) =>
  fetchAll<ReportRow>((from, to) => {
    let q = supabase.from('sales_reports').select('*, lead_launch:lead_launches!inner(*, lead:leads(*)), sales_call:sales_calls(*)');
    if (launchIds) q = q.in('lead_launch.launch_id', launchIds);
    return q.order('created_at', { ascending: false }).range(from, to) as unknown as Page<ReportRow>;
  });

export const markAttendance = (callId: string, attendance: 'se_presento' | 'no_show' | 'cancelo') =>
  rpc('crm_mark_attendance', { p_call: callId, p_attendance: attendance });

export const addSalePayment = (callId: string, p: SalePayment) =>
  rpc('crm_add_payment', { p_call: callId, p_amount: p.amount, p_method: p.method, p_paid_at: p.paid_at, p_receipt_path: p.receipt_path ?? null });

export const setInstallments = (callId: string, list: Installment[]) => rpc('crm_set_installments', { p_call: callId, p_installments: list });

export const fetchSalePayments = async (callIds: string[]) =>
  callIds.length
    ? (unwrap(await supabase.from('payments').select('*').in('sales_call_id', callIds).order('due_date', { ascending: true, nullsFirst: false })) as Payment[])
    : [];

// ---------- SDR: trabajo del lead ----------

export type LeadPatch = Partial<Pick<LeadLaunch, 'answered' | 'real_conversation' | 'sdr_qualified' | 'readiness' | 'agendo' | 'followup_cadence' | 'sdr_notes' | 'asked_agents'
  // Ficha del evergreen
  | 'stage' | 'subavatar' | 'entry_keyword' | 'entry_content_id' | 'entry_channel' | 'pain' | 'quote' | 'sells_today' | 'sells_what' | 'repurchase_cycle' | 'capital' | 'wanted_when' | 'lane'>>;

export const claimLead = (id: string) => rpc('crm_claim', { p_ll: id });
export const releaseLead = (id: string) => rpc('crm_release', { p_ll: id });
export type DialOutcome = 'atendio' | 'no_atendio';
/** Suma (o corrige) un dial. Al sumar, `outcome` dice si atendió: queda en el evento para el pick-up rate por llamada. */
export const dial = (id: string, delta: 1 | -1, outcome?: DialOutcome) =>
  rpc<number>('crm_dial', delta > 0 && outcome ? { p_ll: id, p_delta: delta, p_outcome: outcome } : { p_ll: id, p_delta: delta });
export const updateLead = (id: string, patch: LeadPatch) => rpc('crm_update_lead', { p_ll: id, p: patch });
export const followupDone = (id: string, responded: boolean, note: string) =>
  rpc('crm_followup_done', { p_ll: id, p_responded: responded, p_note: note });
export const finalizeLead = (id: string, reason: string) => rpc('crm_finalize', { p_ll: id, p_reason: reason });
export const reopenLead = (id: string) => rpc('crm_reopen', { p_ll: id });
/** Mover a mano a una lista del SDR (Finalizados y No cuentan van con su motivo). */
export const moveLead = (id: string, list: 'mios' | 'seguimientos' | 'bolsa' | 'confirmados' | 'recurso' | 'ruta_clase' | 'preventa') => rpc('crm_move_lead', { p_ll: id, p_list: list });
export const setNoCuenta = (id: string, reason: string | null) => rpc('crm_set_no_cuenta', { p_ll: id, p_reason: reason });
export const logAgents = (id: string, agentIds: string[], channel: 'whatsapp' | 'copia') =>
  rpc('crm_log_agents', { p_ll: id, p_agents: agentIds, p_channel: channel });

export interface NewLeadInput {
  name: string;
  email: string;
  phone: string;
  inversion: string;
  origin: string;
  assignMe: boolean;
  closerId: string | null;
  callAt: string | null;
  /** Funnel al que entra (por defecto, el webinar). */
  funnelId?: string | null;
  instagram?: string;
}
export const createLead = (v: NewLeadInput) =>
  rpc<string>('crm_create_lead', {
    p_name: v.name,
    p_email: v.email,
    p_phone: v.phone,
    p_inversion: v.inversion,
    p_origin: v.origin,
    p_assign_me: v.assignMe,
    p_closer: v.closerId,
    p_call_at: v.callAt,
    p_funnel: v.funnelId ?? null,
    p_instagram: v.instagram ?? null,
  });

/** Alguien escribió una palabra clave (CUENTA, PISO…): crea o encuentra el lead y lo suma al ciclo del evergreen. */
export interface KeywordInput {
  nombre: string;
  instagram?: string;
  telefono?: string;
  email?: string;
  keyword: string;
  canal?: string;
  content_url?: string;
  launch_id?: string;
}
export const registerKeyword = (v: KeywordInput) =>
  rpc<{ ok: boolean; id: string; lead_launch_id: string; repetido: boolean }>('crm_register_keyword', { p: v });

// ---------- Métricas, agentes, recursos ----------

/** Caja y ventas de un ciclo; sin ciclo, de todo un funnel (o de todos, sin funnel). */
export const fetchLaunchProgress = (launchId: string | null, funnelId?: string | null) =>
  rpc<LaunchProgress | null>('crm_launch_progress', { p_launch: launchId, p_funnel: funnelId ?? null });

export const fetchCommissions = (from?: string | null, to?: string | null) =>
  rpc<Commission[]>('crm_commissions', { p_from: from ?? null, p_to: to ?? null });

export const fetchAgents = async () =>
  unwrap(await supabase.from('crm_agents').select('*').order('sort').order('name')) as CrmAgent[];

export const fetchResources = async () =>
  unwrap(await supabase.from('crm_resources').select('*').order('sort').order('title')) as CrmResource[];

/** Recurso propio de una SDR o un closer (la base solo deja crear con owner_id = el usuario). */
export interface OwnResourceInput {
  title: string;
  kind: CrmResource['kind'];
  url: string | null;
  body: string | null;
}

export async function saveOwnResource(id: string | null, ownerId: string, role: 'sdr' | 'closer', v: OwnResourceInput) {
  if (id) unwrap(await supabase.from('crm_resources').update(v).eq('id', id).eq('owner_id', ownerId));
  else unwrap(await supabase.from('crm_resources').insert({ ...v, owner_id: ownerId, audience: role }));
}

export async function deleteOwnResource(id: string, ownerId: string) {
  unwrap(await supabase.from('crm_resources').delete().eq('id', id).eq('owner_id', ownerId));
}

export type { Cadence };

export const reassignSdr = (leadId: string, sdrId: string | null) => rpc('crm_reassign_sdr', { p_lead: leadId, p_sdr: sdrId });

export const reassignCall = (callId: string, closerId: string) => rpc('crm_reassign_call', { p_call: callId, p_closer: closerId });

/** Reparte los leads sin SDR (o, con `fromRep`, los abiertos de ese SDR) entre los SDR activos. */
export const distributeLeads = (launchId: string, fromRep?: string) =>
  rpc<number>('crm_distribute', { p_launch: launchId, p_from_rep: fromRep ?? null });

// ---------- Comprobantes ----------

export async function uploadReceipt(callId: string, file: File) {
  const path = `${callId}/${crypto.randomUUID()}/${safeName(file.name)}`;
  const { error } = await supabase.storage.from(RECEIPTS_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return path;
}

export async function openReceipt(path: string) {
  // La pestaña se abre antes del await para que el navegador no la bloquee.
  const win = window.open('', '_blank');
  const { data, error } = await supabase.storage.from(RECEIPTS_BUCKET).createSignedUrl(path, 300);
  if (error || !data) {
    win?.close();
    window.alert('No se pudo abrir el comprobante.');
    return;
  }
  if (win) win.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
}

// ---------- Helpers ----------

export const waLink = (phone: string | null) => (phone ? `https://wa.me/${phone}` : null);
export const igLink = (user: string | null) => (user ? `https://instagram.com/${user}` : null);

/**
 * Prioridad del panel SDR: primero los que aplicaron y califican, después los que aplicaron,
 * después los calificados y al final el resto. Los cerrados van al fondo. Dentro de cada grupo,
 * la próxima tarea más cercana y después el optin más reciente.
 */
export function priority(r: LeadRow) {
  if (CLOSED_STATUSES.includes(r.post_class_status)) return 4;
  const applied = r.route === 'aplicado';
  if (applied && r.califica) return 0;
  if (applied) return 1;
  if (r.califica) return 2;
  return 3;
}

export function byPriority(a: LeadRow, b: LeadRow) {
  return (
    priority(a) - priority(b) ||
    (a.next_action_at ?? '9999').localeCompare(b.next_action_at ?? '9999') ||
    (b.applied_at ?? b.optin_at ?? '').localeCompare(a.applied_at ?? a.optin_at ?? '')
  );
}

/** `datetime-local` (hora local del navegador) ↔ ISO. */
export const localToIso = (v: string) => (v ? new Date(v).toISOString() : null);
export function isoToLocal(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
