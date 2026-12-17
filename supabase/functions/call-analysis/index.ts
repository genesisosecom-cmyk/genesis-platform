// Edge Function: análisis con IA de las llamadas de venta (Admin → Ventas → Banco de objeciones).
//
// Pública (desplegar con --no-verify-jwt); cada acción se valida:
//   POST /call-analysis { action: 'weekly' }               pg_cron, viernes 23:00 (AR). Header x-sync-key.
//                                                          Analiza las llamadas de la semana (sábado a
//                                                          viernes) que falten y arma el resumen.
//   POST /call-analysis { action: 'week', week_start? }    admin: lo mismo para una semana (por defecto,
//                                                          la actual). force: true vuelve a analizar todo.
//   POST /call-analysis { action: 'analyze', call_id }     admin: analiza (o re-analiza) una llamada.
//   POST /call-analysis { action: 'continue', … }          interna (x-internal = service role key).
//
// Una llamada por invocación (cada análisis tarda 1–2 min): al terminar se vuelve a llamar a sí
// misma hasta vaciar la cola; con la cola vacía arma el resumen de la semana.
//
// Claude Opus 5.5 con la key del secreto ANTHROPIC_API_KEY. Los scripts B2B/B2C y el banco de
// objeciones se leen del repo de la agencia (público) en cada corrida: si se actualizan ahí, el
// análisis usa la versión nueva. El prompt fijo (instrucciones + scripts) va en caché.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk@1.22.0';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };

const MODEL = 'claude-opus-5-5';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SELF = `${SUPABASE_URL}/functions/v1/call-analysis`;
const PLAYBOOK_BASE = 'https://raw.githubusercontent.com/santiagozurbrigk/agency/main/agentes/mi-negocio/ventas/llamadas-b2b-b2c/';
const PLAYBOOK_FILES = ['01-script-llamada-b2b-genesis.md', '02-script-llamada-b2c-mentoria.md', '03-banco-de-objeciones.md', '00-analisis-llamadas-fathom.md'];
const AR_OFFSET_MS = -3 * 3_600_000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
let anthropic: Anthropic | null = null;
const claude = () => {
  if (!Deno.env.get('ANTHROPIC_API_KEY')) throw new Error('Falta el secreto ANTHROPIC_API_KEY en las Edge Functions de Supabase.');
  return (anthropic ??= new Anthropic());
};

// ---------- Semanas (sábado a viernes, hora Argentina) ----------

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
/** Sábado (YYYY-MM-DD) de la semana que contiene ese instante, en hora Argentina. */
function weekStartOf(at: number) {
  const ar = new Date(at + AR_OFFSET_MS);
  const back = (ar.getUTCDay() + 1) % 7; // sábado = 0
  return isoDate(new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() - back)));
}
/** [desde, hasta) en UTC de la semana que empieza ese sábado. */
function weekRange(weekStart: string) {
  const from = Date.parse(`${weekStart}T03:00:00Z`); // 00:00 AR
  return { from: new Date(from).toISOString(), to: new Date(from + 7 * 86_400_000).toISOString(), end: isoDate(new Date(from + 6 * 86_400_000)) };
}

// ---------- Prompt fijo (va en caché) ----------

let playbook: string | null = null;
async function loadPlaybook() {
  if (playbook) return playbook;
  const parts = await Promise.all(PLAYBOOK_FILES.map(async (f) => {
    const res = await fetch(PLAYBOOK_BASE + f);
    if (!res.ok) throw new Error(`No se pudo leer ${f} del repo de la agencia (${res.status}).`);
    return `<documento nombre="${f}">\n${(await res.text()).trim()}\n</documento>`;
  }));
  return (playbook = parts.join('\n\n'));
}

const INSTRUCTIONS = `Sos el analista de ventas de Genesis, un negocio argentino de mentorías y consultoría de e-commerce. Analizás la transcripción de una llamada de venta grabada con Fathom y la comparás con los scripts y el banco de objeciones de abajo.

Hay dos llamadas distintas:
- B2B (Génesis): dueño de e-commerce que ya vende y quiere escalar. Script: 01-script-llamada-b2b-genesis.md.
- B2C (Mentoría): el que recién arranca o vende sin estabilidad. Script: 02-script-llamada-b2c-mentoria.md.
Decidí cuál es por el perfil del lead y por lo que se ofrece en la llamada. Si no es una llamada de venta (reunión interna, onboarding de un cliente, soporte), marcala "otra" y dejá las listas vacías.

Qué devolvés:
1. Objeciones: cada una con el código del banco (03-banco-de-objeciones.md: B2B-01 a B2B-19, B2C-01 a B2C-16). Si no está en el banco, código "NUEVA" con una etiqueta corta. Clasificala en la Matriz (logística, miedo o humo) y en el tema (plata, pensar, socio u otra). La frase tiene que ser textual, copiada de la transcripción con las palabras del lead, sin corregirla ni resumirla. Indicá el minuto (mm:ss) y si el closer la manejó bien, mal o no la trató, con una línea de por qué comparando con la rama del banco.
2. Dolores y deseos del lead, también con frases textuales: es material para marketing, así que priorizá las frases con emoción, imágenes concretas y números.
3. Desempeño del closer contra el script que corresponda: cada bloque del script (bien, mal o faltó), las preguntas del script que no hizo, las que hizo mal (qué dijo, el problema y cómo debería haber sido según el script), las reglas que no se rompen que rompió, lo mejor de la llamada y qué mejorar. Puntaje de 0 a 100 de qué tan bien siguió el método (no de si vendió).
4. Ideas de contenido orgánico que salen de esta llamada.

Reglas:
- Usá solo lo que está en la transcripción. Si algo no se puede saber, decilo; no inventes frases ni minutos.
- Las frases textuales van tal cual (pueden tener errores de transcripción: no los corrijas).
- Escribí en español rioplatense, claro y directo. Lenguaje neutro: no asumas el género de nadie.
- Lo que le digas al closer, decilo para que lo pueda usar en la próxima llamada.

Scripts y banco de objeciones:`;

// ---------- Esquemas de salida (structured outputs) ----------

type Schema = Record<string, unknown>;
const str = (description?: string): Schema => (description ? { type: 'string', description } : { type: 'string' });
const en = (values: string[], description?: string): Schema => ({ type: 'string', enum: values, ...(description ? { description } : {}) });
const arr = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description ? { description } : {}) });
const obj = (properties: Record<string, Schema>): Schema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const QUOTE = obj({ frase_textual: str('Palabras exactas del lead'), minuto: str('mm:ss'), tema: str('Tema en 2 a 4 palabras') });

const CALL_SCHEMA = obj({
  tipo: en(['b2b', 'b2c', 'otra']),
  resumen: str('Qué pasó en la llamada, en 3 a 5 oraciones'),
  perfil_lead: str('Situación del lead: qué hace, cuánto vende o capital, qué busca'),
  resultado_percibido: en(['cerro', 'sena', 'seguimiento', 'no_cerro', 'no_aplica'], 'Cómo terminó según la transcripción'),
  objeciones: arr(obj({
    codigo: str('B2B-01…B2B-19, B2C-01…B2C-16 o NUEVA'),
    etiqueta: str('Nombre corto de la objeción'),
    matriz: en(['logistica', 'miedo', 'humo']),
    tema: en(['plata', 'pensar', 'socio', 'otra']),
    frase_textual: str('Palabras exactas del lead'),
    minuto: str('mm:ss'),
    manejo: en(['bien', 'mal', 'no_se_trato']),
    comentario_manejo: str('Por qué, comparado con la rama del banco'),
  })),
  dolores: arr(QUOTE),
  deseos: arr(QUOTE),
  desempeno: obj({
    puntaje: { type: 'integer', description: '0 a 100: qué tan bien siguió el método' },
    bloques: arr(obj({ bloque: str('Nombre del bloque del script'), estado: en(['bien', 'mal', 'falto']), comentario: str() })),
    preguntas_faltantes: arr(str('Pregunta del script que no hizo')),
    preguntas_mal_hechas: arr(obj({ lo_que_dijo: str(), problema: str(), como_deberia: str() })),
    reglas_rotas: arr(str()),
    lo_mejor: arr(str()),
    a_mejorar: arr(str()),
  }),
  ideas_contenido: arr(obj({ idea: str(), por_que: str('Qué de la llamada la respalda') })),
});

const WEEK_SCHEMA = obj({
  resumen_equipo: str('Cómo fue la semana de ventas, en un párrafo'),
  conclusiones: arr(str('Hallazgo concreto, con números cuando haya')),
  objeciones_clave: arr(obj({ codigo: str(), etiqueta: str(), por_que_aparece: str(), como_responder: str('Según el banco, ajustado a lo que se vio esta semana') })),
  por_closer: arr(obj({ closer: str(), resumen: str(), fortalezas: arr(str()), a_mejorar: arr(str()), preguntas_que_mas_faltaron: arr(str()), foco_semana_que_viene: str() })),
  marketing: obj({
    angulos: arr(obj({ angulo: str(), evidencia: str('Frases o datos de las llamadas que lo respaldan') })),
    ideas_contenido: arr(obj({ formato: str('Reel, carrusel, historia, email, etc.'), idea: str(), gancho: str('Primera frase, con palabras del lead si se puede') })),
    frases_para_copy: arr(str('Frase textual de un lead')),
    objeciones_a_romper_en_contenido: arr(str()),
  }),
  acciones_semana_que_viene: arr(str()),
});

// ---------- Llamada a Claude ----------

async function ask(system: string, user: string, schema: Schema) {
  const stream = claude().beta.messages.stream({
    model: MODEL,
    max_tokens: 32_000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high', format: { type: 'json_schema', schema } },
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral', ttl: '1h' } }],
    messages: [{ role: 'user', content: user }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('El modelo no quiso analizar esta llamada.');
  if (msg.stop_reason === 'max_tokens') throw new Error('La respuesta quedó cortada (max_tokens).');
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let out: Record<string, unknown>;
  try {
    out = JSON.parse(text);
  } catch {
    throw new Error('La respuesta del modelo no es un JSON válido.');
  }
  return { out, model: msg.model, usage: msg.usage };
}

// ---------- Una llamada ----------

interface Line { speaker?: { display_name?: string; matched_calendar_invitee_email?: string | null }; text?: string; timestamp?: string }
interface Invitee { email?: string | null; name?: string | null; is_external?: boolean }

const secs = (ts?: string) => (ts ?? '').split(':').map(Number).reduce((a, n) => a * 60 + (Number.isFinite(n) ? n : 0), 0);
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Transcripción legible (une las líneas seguidas de la misma persona) y % que habló el equipo en los primeros 30 min. */
function prepare(lines: Line[], invitees: Invitee[], recorder: string | null) {
  const external = new Set(invitees.filter((i) => i.is_external && i.email).map((i) => i.email!.toLowerCase()));
  const isTeam = (l: Line) => {
    const email = l.speaker?.matched_calendar_invitee_email?.toLowerCase();
    if (email) return !external.has(email);
    const name = (l.speaker?.display_name ?? '').trim().toLowerCase();
    return !!recorder && name === recorder.trim().toLowerCase();
  };
  let team = 0;
  let total = 0;
  const out: string[] = [];
  let last = '';
  for (const l of lines) {
    const words = (l.text ?? '').split(/\s+/).filter(Boolean).length;
    if (secs(l.timestamp) < 1800) {
      total += words;
      if (isTeam(l)) team += words;
    }
    const who = l.speaker?.display_name || 'Sin nombre';
    if (who === last && out.length) out[out.length - 1] += ` ${l.text ?? ''}`;
    else out.push(`[${mmss(secs(l.timestamp))}] ${who}${isTeam(l) ? ' (equipo)' : ''}: ${l.text ?? ''}`);
    last = who;
  }
  return { text: out.join('\n'), teamPct: total ? Math.round((team / total) * 1000) / 10 : null };
}

async function analyzeCall(id: string) {
  const { data: c, error } = await db.from('fathom_calls')
    .select('id, title, recording_start_time, duration_sec, recorded_by_name, invitees, transcript, closer_id, lead_id, sales_call_id, closer:sales_reps(name), lead:leads(full_name, email), sales_call:sales_calls(status, attendance, result, program, amount_total, currency, result_note)')
    .eq('id', id).single();
  if (error || !c) throw new Error(`No se encontró la llamada: ${error?.message ?? ''}`);
  const row = c as unknown as {
    title: string; recording_start_time: string | null; duration_sec: number | null; recorded_by_name: string | null;
    invitees: Invitee[]; transcript: Line[]; closer: { name: string } | null; lead: { full_name: string | null; email: string } | null;
    sales_call: { status: string; attendance: string | null; result: string | null; program: string | null; amount_total: number | null; currency: string | null; result_note: string | null } | null;
  };
  const closerName = row.closer?.name ?? row.recorded_by_name ?? 'Sin closer';
  const { text, teamPct } = prepare(row.transcript ?? [], row.invitees ?? [], row.recorded_by_name);
  const sc = row.sales_call;
  const header = [
    `Llamada: ${row.title}`,
    `Fecha: ${row.recording_start_time ?? 'sin fecha'} · duración ${Math.round((row.duration_sec ?? 0) / 60)} min`,
    `Closer: ${closerName}`,
    `Lead: ${row.lead?.full_name ?? (row.invitees ?? []).find((i) => i.is_external)?.name ?? 'sin identificar'}`,
    sc ? `Resultado cargado por el closer: ${sc.result ?? 'sin cargar'}${sc.program ? ` · programa ${sc.program}` : ''}${sc.amount_total ? ` · ${sc.amount_total} ${sc.currency ?? ''}` : ''}${sc.result_note ? `\nNota del closer: ${sc.result_note}` : ''}` : 'Resultado cargado por el closer: no hay',
    teamPct !== null ? `El equipo habló el ${teamPct}% de las palabras en los primeros 30 minutos.` : '',
  ].filter(Boolean).join('\n');

  const system = `${INSTRUCTIONS}\n\n${await loadPlaybook()}`;
  const { out, model, usage } = await ask(system, `${header}\n\n<transcripcion>\n${text}\n</transcripcion>`, CALL_SCHEMA);

  const a = out as {
    tipo: 'b2b' | 'b2c' | 'otra';
    objeciones: { codigo: string; etiqueta: string; matriz: string; tema: string; frase_textual: string; minuto: string; manejo: string; comentario_manejo: string }[];
    dolores: { frase_textual: string; minuto: string; tema: string }[];
    deseos: { frase_textual: string; minuto: string; tema: string }[];
    desempeno: { puntaje: number };
  };
  const score = a.tipo === 'otra' ? null : Math.max(0, Math.min(100, Math.round(Number(a.desempeno?.puntaje) || 0)));
  const insights = [
    ...(a.objeciones ?? []).map((o) => ({ fathom_call_id: id, kind: 'objecion', code: (o.codigo || 'NUEVA').toUpperCase().trim(), label: o.etiqueta, matrix: o.matriz, theme: o.tema, quote: o.frase_textual, handled: o.manejo, note: o.comentario_manejo, at: o.minuto })),
    ...(a.dolores ?? []).map((d) => ({ fathom_call_id: id, kind: 'dolor', label: d.tema, quote: d.frase_textual, at: d.minuto })),
    ...(a.deseos ?? []).map((d) => ({ fathom_call_id: id, kind: 'deseo', label: d.tema, quote: d.frase_textual, at: d.minuto })),
  ].filter((i) => i.quote);

  await check(db.from('call_insights').delete().eq('fathom_call_id', id));
  if (insights.length) await check(db.from('call_insights').insert(insights));
  await check(db.from('call_analyses').update({
    status: 'listo', call_type: a.tipo, closer_name: closerName, score, closer_talk_pct: teamPct,
    analysis: out, model, usage, error: null, analyzed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('fathom_call_id', id));
}

async function check<T extends { error: { message: string } | null }>(p: PromiseLike<T>) {
  const r = await p;
  if (r.error) throw new Error(r.error.message);
  return r;
}

// ---------- Resumen semanal ----------

async function buildReport(weekStart: string) {
  const { from, to } = weekRange(weekStart);
  // Que no lo arme dos veces a la vez.
  const { data: claimed } = await db.from('call_weekly_reports')
    .update({ status: 'procesando', updated_at: new Date().toISOString() })
    .eq('week_start', weekStart).in('status', ['pendiente', 'error']).select('week_start');
  if (!claimed?.length) return;
  try {
    const { data, error } = await db.from('call_analyses')
      .select('call_type, closer_name, score, closer_talk_pct, analysis, call:fathom_calls!inner(id, title, recording_start_time, sales_call:sales_calls(result, program, amount_total, currency))')
      .eq('status', 'listo').neq('call_type', 'otra')
      .gte('call.recording_start_time', from).lt('call.recording_start_time', to);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as {
      call_type: string; closer_name: string; score: number | null; closer_talk_pct: number | null; analysis: Record<string, unknown>;
      call: { id: string; title: string; recording_start_time: string; sales_call: { result: string | null; program: string | null; amount_total: number | null; currency: string | null } | null };
    }[];

    // Números que se calculan acá (no los inventa el modelo).
    const byCloser: Record<string, { llamadas: number; puntaje_promedio: number | null; habla_equipo_pct: number | null; cerradas: number }> = {};
    const objections: Record<string, { etiqueta: string; veces: number; bien: number; mal: number; no_se_trato: number; en_ventas: number }> = {};
    for (const r of rows) {
      const k = r.closer_name || 'Sin closer';
      const s = (byCloser[k] ??= { llamadas: 0, puntaje_promedio: null, habla_equipo_pct: null, cerradas: 0 });
      s.llamadas++;
      if (r.call.sales_call?.result === 'cerro') s.cerradas++;
      for (const o of (r.analysis.objeciones as { codigo: string; etiqueta: string; manejo: string }[]) ?? []) {
        const code = (o.codigo || 'NUEVA').toUpperCase();
        const key = code === 'NUEVA' ? `NUEVA · ${o.etiqueta}` : code;
        const x = (objections[key] ??= { etiqueta: o.etiqueta, veces: 0, bien: 0, mal: 0, no_se_trato: 0, en_ventas: 0 });
        x.veces++;
        if (o.manejo === 'bien' || o.manejo === 'mal' || o.manejo === 'no_se_trato') x[o.manejo]++;
        if (r.call.sales_call?.result === 'cerro') x.en_ventas++;
      }
    }
    for (const [k, s] of Object.entries(byCloser)) {
      const mine = rows.filter((r) => (r.closer_name || 'Sin closer') === k);
      const sc = mine.map((r) => r.score).filter((n): n is number => n !== null);
      const tp = mine.map((r) => r.closer_talk_pct).filter((n): n is number => n !== null);
      s.puntaje_promedio = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
      s.habla_equipo_pct = tp.length ? Math.round(tp.reduce((a, b) => a + Number(b), 0) / tp.length) : null;
    }
    const stats = {
      llamadas: rows.length,
      b2b: rows.filter((r) => r.call_type === 'b2b').length,
      b2c: rows.filter((r) => r.call_type === 'b2c').length,
      cerradas: rows.filter((r) => r.call.sales_call?.result === 'cerro').length,
      por_closer: byCloser,
      objeciones: Object.entries(objections).sort((a, b) => b[1].veces - a[1].veces).map(([codigo, v]) => ({ codigo, ...v })),
    };

    if (!rows.length) {
      await check(db.from('call_weekly_reports').update({ status: 'listo', calls_count: 0, stats, report: null, error: null, generated_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('week_start', weekStart));
      return;
    }

    const calls = rows.map((r) => ({
      llamada: r.call.title, fecha: r.call.recording_start_time, closer: r.closer_name, tipo: r.call_type, puntaje: r.score,
      resultado: r.call.sales_call?.result ?? 'sin cargar', programa: r.call.sales_call?.program ?? null,
      resumen: r.analysis.resumen, objeciones: r.analysis.objeciones, dolores: r.analysis.dolores, deseos: r.analysis.deseos,
      desempeno: r.analysis.desempeno, ideas_contenido: r.analysis.ideas_contenido,
    }));
    const system = `${INSTRUCTIONS}\n\n${await loadPlaybook()}`;
    const user = `Armá el resumen de la semana del ${weekStart} al ${weekRange(weekStart).end} para el equipo de ventas y el de marketing (el contenido orgánico de la semana que viene sale de acá).
Los números de abajo están calculados: usalos tal cual, no los recalcules.

<numeros>\n${JSON.stringify(stats)}\n</numeros>

<analisis_de_cada_llamada>\n${JSON.stringify(calls)}\n</analisis_de_cada_llamada>`;
    const { out, model, usage } = await ask(system, user, WEEK_SCHEMA);
    await check(db.from('call_weekly_reports').update({
      status: 'listo', calls_count: rows.length, stats, report: out, model, usage, error: null,
      generated_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq('week_start', weekStart));
  } catch (e) {
    await db.from('call_weekly_reports').update({ status: 'error', error: (e as Error).message, updated_at: new Date().toISOString() }).eq('week_start', weekStart);
    throw e;
  }
}

// ---------- Cadena: una llamada por invocación ----------

function next(body: Record<string, unknown>) {
  EdgeRuntime.waitUntil(fetch(SELF, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal': SERVICE_KEY },
    body: JSON.stringify({ action: 'continue', ...body }),
  }).catch((e) => console.error('call-analysis: no se pudo seguir la cadena:', (e as Error).message)));
}

async function step(weekStart: string | null, waits = 0) {
  const { data: id, error } = await db.rpc('call_analysis_claim');
  if (error) throw new Error(error.message);
  if (id) {
    try {
      await analyzeCall(id as string);
    } catch (e) {
      const msg = (e as Error).message;
      console.error('call-analysis:', id, msg);
      await db.from('call_analyses').update({ status: 'error', error: msg.slice(0, 1000), updated_at: new Date().toISOString() }).eq('fathom_call_id', id);
    }
    return next({ week_start: weekStart });
  }
  if (!weekStart) return;
  // Si otra cadena todavía está analizando una llamada, espera un poco antes de armar el resumen.
  const { count } = await db.from('call_analyses').select('fathom_call_id', { count: 'exact', head: true })
    .eq('status', 'procesando').gt('updated_at', new Date(Date.now() - 15 * 60_000).toISOString());
  if (count && waits < 20) {
    await new Promise((r) => setTimeout(r, 45_000));
    return next({ week_start: weekStart, waits: waits + 1 });
  }
  await buildReport(weekStart);
}

async function startWeek(weekStart: string, force: boolean, by: string) {
  const { from, to, end } = weekRange(weekStart);
  await check(db.from('call_weekly_reports').upsert({ week_start: weekStart, week_end: end, status: 'pendiente', error: null, requested_by_name: by, updated_at: new Date().toISOString() }));
  await db.rpc('fathom_relink', { p_from: new Date(Date.parse(from) - 7 * 86_400_000).toISOString() });
  const { data: n, error } = await db.rpc('call_analysis_enqueue', { p_from: from, p_to: to, p_call: null, p_force: force });
  if (error) throw new Error(error.message);
  EdgeRuntime.waitUntil(step(weekStart).catch((e) => console.error('call-analysis:', (e as Error).message)));
  return { ok: true, week_start: weekStart, week_end: end, llamadas: n };
}

// ---------- Permisos ----------

async function admin(req: Request) {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return null;
  const { data: me } = await db.from('profiles').select('role, active, must_change_password, full_name, email').eq('id', caller.user.id).single();
  if (!me || me.role !== 'superadmin' || !me.active || me.must_change_password) return null;
  return { id: caller.user.id, name: String(me.full_name || me.email || '') };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === 'continue') {
      if (req.headers.get('x-internal') !== SERVICE_KEY) return json({ error: 'Sin permisos' }, 403);
      EdgeRuntime.waitUntil(step(body.week_start ?? null, Number(body.waits) || 0).catch((e) => console.error('call-analysis:', (e as Error).message)));
      return json({ ok: true });
    }

    if (body.action === 'weekly') {
      const { data: ok } = await db.rpc('cron_key_ok', { p_key: req.headers.get('x-sync-key') ?? '' });
      if (!ok) return json({ error: 'Sin permisos' }, 403);
      // Viernes 23:00 AR: la semana que termina hoy (un minuto antes, por si el cron se atrasa al sábado).
      return json(await startWeek(weekStartOf(Date.now() - 3 * 3_600_000), false, 'Automático (viernes)'));
    }

    const user = await admin(req);
    if (!user) return json({ error: 'Sin permisos' }, 403);
    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ ok: false, error: 'Falta cargar la API key de Anthropic (secreto ANTHROPIC_API_KEY) en Supabase.' }, 400);

    if (body.action === 'week') {
      const ws = typeof body.week_start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.week_start) ? weekStartOf(Date.parse(`${body.week_start}T15:00:00Z`)) : weekStartOf(Date.now());
      return json(await startWeek(ws, body.force === true, user.name));
    }
    if (body.action === 'analyze') {
      if (typeof body.call_id !== 'string') return json({ error: 'Falta la llamada' }, 400);
      const { error } = await db.rpc('call_analysis_enqueue', { p_from: null, p_to: null, p_call: body.call_id, p_force: true });
      if (error) throw new Error(error.message);
      EdgeRuntime.waitUntil(step(null).catch((e) => console.error('call-analysis:', (e as Error).message)));
      return json({ ok: true });
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    console.error('call-analysis:', (e as Error).message);
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
