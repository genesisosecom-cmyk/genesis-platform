// El chat con un agente del Test Builder (o con Genesis AI): guarda la conversación en
// Supabase y corre al agente con la Claude del alumno en la app de escritorio.
// El pedido vive en runs.ts, fuera del componente: si el alumno se va a otro agente o a otra
// sección del campus, el agente sigue trabajando y al volver se ve por dónde va.
import { useCallback, useEffect, useState } from 'react';
import { AGENT, systemFor, type AgentId } from './agents';
import { actionsFor, runAction } from './actions';
import { addMessage, listMessages, listSteps, saveStep, type TbMessage, type TbTest } from './api';
import { desktop, type IaEvent } from './desktop';
import { getRun, guardarActividad, leerActividad, patchRun, runKey, stepSaved, useRun, type Actividad, type Fuente, type RunStep, type StepKind } from './runs';
import { supabase } from '../lib/supabase';
import { conMarca, guardarCapturas, leerCapturas, sinMarca, type Adjunto } from './capturas';
import { AVISO_ENTRADA, detectarEntrada, registrar, revisarFinal, revisarSalida, type Motivo } from './guardia';

export { useAnyChatBusy } from './runs';

export type ChatLine = { id: string | number; role: 'user' | 'assistant'; content: string; streaming?: boolean; fresh?: boolean; images?: string[]; capturas?: number; actividad?: Actividad };

const TOOL_LABEL: Record<string, string> = {
  test_leer: 'Leyendo tu test',
  paso_leer: 'Leyendo un paso anterior',
  paso_guardar: 'Guardando el avance',
  conocimiento_buscar: 'Buscando en el método de Genesis',
  conocimiento_leer: 'Leyendo el método',
  conexiones_estado: 'Revisando lo que tenés conectado',
  gethookd_anuncios: 'Buscando anuncios que ya escalan',
  gethookd_marcas: 'Buscando marcas',
  gethookd_marca: 'Leyendo el reporte de una marca',
  oferta_calcular: 'Calculando',
  shopify_estado: 'Mirando tu Shopify',
  shopify: 'Trabajando en tu tienda',
  tracker_leer: 'Leyendo el tracker',
  meta_estado: 'Mirando tu cuenta de Meta',
  meta_sincronizar: 'Trayendo los números de Meta',
  tracker_cargar: 'Cargando números en el tracker',
  tracker_conjunto: 'Anotando el conjunto en el tracker',
  ads_library_search: 'Buscando en la Biblioteca de anuncios de Meta',
  WebSearch: 'Buscando en la web',
  WebFetch: 'Leyendo una página',
  Agent: 'Repartiendo el trabajo',
};

/** De qué tipo es cada acción, para el ícono de la lista de actividad. */
const KIND: Record<string, StepKind> = {
  test_leer: 'read', paso_leer: 'read', conocimiento_leer: 'read', gethookd_marca: 'read', tracker_leer: 'read', WebFetch: 'read',
  conocimiento_buscar: 'search', gethookd_anuncios: 'search', gethookd_marcas: 'search', ads_library_search: 'search', WebSearch: 'search',
  paso_guardar: 'save', tracker_cargar: 'save', tracker_conjunto: 'save',
  oferta_calcular: 'calc',
};
const kindOf = (name: string): StepKind => KIND[name.split('__').at(-1) ?? name] ?? 'tool';
const comillas = (t: string) => `"${t.length > 60 ? `${t.slice(0, 57)}…` : t}"`;

/** La herramienta, dicha como lo que está haciendo el agente (con la búsqueda o el sitio cuando la app los manda). */
function toolStep(name: string, detail?: string) {
  const short = name.split('__').at(-1) ?? name;
  if (short === 'campus') return null;
  if (detail && short === 'WebSearch') return `Buscando ${comillas(detail)} en la web`;
  if (detail && short === 'WebFetch') return `Leyendo ${detail}`;
  if (detail && short === 'ads_library_search') return `Buscando ${comillas(detail)} en la Biblioteca de anuncios de Meta`;
  if (detail && (short === 'Agent' || short === 'Task')) return `Repartiendo el trabajo: ${detail.charAt(0).toLowerCase()}${detail.slice(1)}`;
  return toolLabel(name);
}

/** Lo que hace una acción del campus, con lo que pidió el agente (por ejemplo, qué buscó). */
function actionStep(action: string, args: Record<string, unknown>) {
  const q = typeof args.q === 'string' ? args.q.trim() : '';
  if (action === 'conocimiento_buscar' && q) return `Buscando ${comillas(q)} en el método de Genesis`;
  return TOOL_LABEL[action] ?? 'Trabajando';
}

/** Con el resultado, el paso dice qué encontró: el título del documento, cuántos resultados. */
function actionResult(action: string, result: unknown): { label?: string; meta?: string } {
  const r = result as Record<string, unknown> | unknown[] | null;
  if (!r || typeof r !== 'object') return {};
  // Qué documento leyó no se muestra: los nombres de las fichas y archivos del cerebro son internos.
  if (action === 'conocimiento_buscar') return { meta: Array.isArray(r) ? `${r.length} ${r.length === 1 ? 'resultado' : 'resultados'}` : 'sin resultados' };
  if (action === 'paso_guardar' && !Array.isArray(r) && r.ok) return { label: r.estado === 'listo' ? 'Guardando el paso como listo' : 'Guardando el avance' };
  return {};
}

/**
 * Lo que consultó, dicho de forma genérica para mostrarlo como fuente: el tipo de material del método
 * (nunca el nombre del documento), la página web por su sitio, la Biblioteca de anuncios. Las llamadas
 * grupales no llegan nunca (las acciones las filtran) y acá tampoco se aceptarían.
 */
function fuenteDeAccion(action: string, result: unknown): Fuente | null {
  if (action !== 'conocimiento_leer') return null;
  const r = result as { tipo?: unknown } | null;
  const tipo = r && typeof r.tipo === 'string' ? r.tipo.split(' ')[0].toLowerCase() : '';
  if (!tipo || tipo === 'llamada') return null;
  return { tipo: `metodo:${tipo}` };
}
function fuenteDeHerramienta(name: string, detail?: string): Fuente | null {
  const short = name.split('__').at(-1) ?? name;
  if (short === 'WebFetch' && detail) return { tipo: 'web', detalle: detail.replace(/^www\./, '').slice(0, 80) };
  if (short === 'ads_library_search') return { tipo: 'biblioteca-meta' };
  if (short.startsWith('gethookd')) return { tipo: 'gethookd' };
  return null;
}

function toolLabel(name: string) {
  const short = name.split('__').at(-1) ?? name;
  if (short === 'campus') return null;
  if (TOOL_LABEL[short]) return TOOL_LABEL[short];
  if (name.startsWith('mcp__fabrica__')) return 'Trabajando con la Fábrica';
  if (/^mcp__.*__ads_/.test(name)) return 'Leyendo tu cuenta de Meta';
  return 'Trabajando';
}

/** El error de la app de escritorio, dicho para el alumno (la app vieja nombra la API key: acá no). */
function errorText(code: string | undefined, message: string) {
  if (code === 'authentication_failed') return 'Tu sesión de Claude no está activa en la app. Tocá Conectar mi Claude y volvé a mandar el mensaje.';
  if (code === 'billing_error') return 'Tu plan de Claude no tiene uso disponible para esto ahora.';
  if (code === 'rate_limit') return 'Llegaste al límite de uso de tu plan de Claude. Probá de nuevo en un rato.';
  if (code === 'overloaded') return 'Claude está con mucha carga. Probá de nuevo en un rato.';
  if (code === 'sin_claude') return 'Todavía falta Claude en esta compu. Tocá Conectar mi Claude y volvé a mandar el mensaje.';
  return message.replace(/\s*o una API key\.?/i, '.');
}

// La sesión de Claude vive en la compu del alumno: se guarda por compu y por usuario, no en la base.
/** Huella de las instrucciones del agente: si cambian (por ejemplo, reglas nuevas de privacidad), la conversación de Claude
 * arranca de cero y no arrastra lo que el agente leyó o dijo con las reglas viejas. El historial visible del chat queda igual. */
function huella(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
/** `store` es el agente o, en Genesis AI, la conversación ("genesis-…"); la huella sale de las instrucciones del agente. */
const sessionKey = (userId: string, agent: AgentId, testId: string | null, store: string = agent) => `genesis-tb-session:${userId}:${store}:${testId ?? 'general'}:${huella(systemFor(agent))}`;

async function currentUserId() {
  return (await supabase.auth.getSession()).data.session?.user.id ?? 'anon';
}

type Opts = {
  onStepSaved?: () => void; context?: Record<string, unknown>; chrome?: boolean; pendientes?: string[];
  /** Genesis AI: la conversación (se guarda como agente "genesis-…"; sin esto, la de siempre). */
  hilo?: string;
};
// Lo último que pasó cada chat montado (para el pedido que sigue corriendo cuando el chat ya no está).
const optsOf = new Map<string, Opts>();
// Cómo cortar del lado del campus un pedido que no contesta después de Detener.
const stoppers = new Map<string, () => void>();
const STOPPED = 'Detuviste al agente. Podés escribirle de nuevo cuando quieras.';

const mergeLine = (lines: ChatLine[], add: ChatLine | null) => (add && !lines.some((x) => String(x.id) === String(add.id)) ? [...lines, add] : lines);

async function claudeConectada() {
  const ia = desktop();
  if (!ia) return false;
  try { return (await ia.status()).connected; } catch { return false; }
}

/** Corre un pedido. Vive fuera de React: sigue aunque el chat se desmonte. */
async function startRun(agent: AgentId, test: TbTest | null, prompt: string, retried = false, adjuntos: Adjunto[] = [], hilo?: string): Promise<void> {
  const ia = desktop();
  const testId = test?.id ?? null;
  const threadTest = agent === 'genesis' ? null : testId;
  // Dónde se guarda la conversación: el agente, o una conversación propia de Genesis AI.
  const store = agent === 'genesis' && hilo ? hilo : agent;
  const key = runKey(store, threadTest);
  const base = { agent, testId: threadTest };
  const isStep = AGENT[agent].order > 0;
  if (!ia) { patchRun(key, base, { error: 'Los agentes corren con tu Claude en la app de escritorio de Genesis. Abrí el campus desde la app.' }); return; }
  if (isStep && !test) { patchRun(key, base, { error: 'Primero creá tu test arriba.' }); return; }
  const opts = () => optsOf.get(key) ?? {};

  if (!retried) {
    patchRun(key, base, (r) => ({ seq: r.seq + 1, busy: true, startedAt: Date.now(), live: '', activity: 'Pensando', steps: [], fuentes: [], userLine: null, savedLine: null, tail: null, error: null, requestId: null, streamed: false, cancelPedido: false }));
    const userMsg = await addMessage(threadTest, store, 'user', conMarca(prompt, adjuntos.length)).catch(() => null);
    const urls = adjuntos.map((a) => a.url);
    const uid = userMsg?.id ?? `u${Date.now()}`;
    void guardarCapturas(uid, urls);
    patchRun(key, base, { userLine: { id: uid, role: 'user', content: prompt, images: urls.length ? urls : undefined, capturas: urls.length || undefined } });
  }
  const sKey = sessionKey(await currentUserId().catch(() => 'anon'), agent, threadTest, store);
  let sessionId: string | undefined = localStorage.getItem(sKey) ?? undefined;
  // Conversación nueva de Claude (por ejemplo, porque cambiaron las instrucciones): el agente no arrastra lo que leyó
  // antes, pero sí lo que el alumno le contó de su negocio en este chat (solo sus mensajes, no las respuestas).
  const previos = sessionId ? [] : await listMessages(threadTest, store)
    .then((ms) => ms.filter((m) => m.role === 'user').map((m) => sinMarca(m.content).texto.trim()).filter((t) => t && t !== prompt).slice(-20).map((t) => t.slice(0, 1500)))
    .catch(() => [] as string[]);
  if (isStep && test && !retried) {
    const st = (await listSteps(test.id).catch(() => [])).find((s) => s.step === agent);
    if (!st || st.status === 'sin_empezar') await saveStep(test.id, agent, { status: 'trabajando' }).catch(() => {});
    stepSaved();
  }

  const onSaved = () => { opts().onStepSaved?.(); stepSaved(); };
  const ctx = { agent, test, onStepSaved: onSaved, leidos: [] as string[] };
  // Pedidos de saltear reglas, de datos de otros o de copiar el método: no se bloquean, se registran (sin el texto
  // del alumno) y el agente recibe un recordatorio junto al mensaje.
  const entrada = retried ? [] : detectarEntrada(prompt);
  for (const e of entrada) registrar(e.tipo, agent, e.pista);
  const registrados = new Set<Motivo>();
  const avisar = (ms: Motivo[]) => { for (const m of ms) if (!registrados.has(m)) { registrados.add(m); registrar(m, agent); } };
  let acc = '';
  let finished = false;
  let gotAny = false;
  let reqId: string | null = null;
  const early: IaEvent[] = [];
  let stepSeq = 0;
  // Un paso nuevo cierra el anterior; si es el mismo (por ejemplo, dos búsquedas seguidas), se suma al que está.
  const pushStep = (label: string, kind: StepKind = 'tool'): number => {
    const id = ++stepSeq;
    patchRun(key, base, (r) => {
      const now = Date.now();
      const steps: RunStep[] = r.steps.map((s) => (s.done ? s : { ...s, done: true, end: now }));
      const last = steps.at(-1);
      if (last && last.label === label && kind === 'think') steps[steps.length - 1] = { ...last, done: false, end: undefined };
      else steps.push({ id, label, kind, at: now, done: false });
      return { steps: steps.slice(-40), activity: label };
    });
    return id;
  };
  const addFuente = (f: Fuente) => patchRun(key, base, (r) => {
    const prev = r.fuentes ?? [];
    const i = prev.findIndex((x) => x.tipo === f.tipo && x.detalle === f.detalle);
    if (i >= 0) return { fuentes: prev.map((x, j) => (j === i ? { ...x, n: (x.n ?? 1) + 1 } : x)) };
    return { fuentes: [...prev, { ...f, n: 1 }].slice(0, 30) };
  });
  const patchStep = (id: number, p: Partial<RunStep>) => patchRun(key, base, (r) => ({ steps: r.steps.map((s) => (s.id === id ? { ...s, ...p } : s)) }));
  const actividad = (): Actividad | undefined => {
    const r = getRun(key);
    if (!r?.steps.length) return undefined;
    return { ms: Date.now() - r.startedAt, steps: r.steps.map((s) => ({ label: s.label, kind: s.kind, meta: s.meta })), ...(r.fuentes?.length ? { fuentes: r.fuentes } : {}) };
  };

  const finish = async (ok: boolean, newSession?: string, errMsg?: string, code?: string) => {
    if (finished) return;
    finished = true;
    off();
    stoppers.delete(key);
    // La sesión se venció o se abrió justo antes: si la app dice que ya está conectada, se prueba una vez más sola.
    if (!ok && code === 'authentication_failed' && !gotAny && !retried && (await claudeConectada())) {
      patchRun(key, base, { activity: 'Reconectando con tu Claude' });
      return startRun(agent, test, prompt, true, adjuntos, hilo);
    }
    if (newSession && (ok || gotAny)) localStorage.setItem(sKey, newSession);
    else if (!ok && !gotAny) localStorage.removeItem(sKey);
    // Lo que se guarda y queda a la vista pasa por el control completo (también nombres de otras personas).
    const rev = acc.trim() ? await revisarFinal(acc.trim(), agent, ctx.leidos) : { texto: '', motivos: [] as Motivo[] };
    avisar(rev.motivos);
    const partial = rev.texto.trim();
    const act = actividad();
    if (ok && partial) {
      const saved = await addMessage(threadTest, store, 'assistant', partial).catch(() => null);
      const id = saved?.id ?? `a${Date.now()}`;
      if (act && saved?.id) guardarActividad(saved.id, act);
      patchRun(key, base, (r) => ({ busy: false, activity: null, live: '', requestId: null, steps: r.steps.map((s) => ({ ...s, done: true })), seq: r.seq + 1, savedLine: { id, role: 'assistant', content: partial, actividad: act } }));
    } else if (code === 'cancelado') {
      // Detenido por el alumno: lo que alcanzó a escribir queda a la vista y el aviso dice que puede seguir.
      patchRun(key, base, (r) => ({
        busy: false, activity: null, live: '', requestId: null, seq: r.seq + 1, cancelPedido: false,
        tail: partial ? { id: `t${Date.now()}`, role: 'assistant', content: partial, actividad: act } : null,
        error: STOPPED,
      }));
    } else {
      const msg = ok ? null : errMsg ?? 'No se pudo completar el pedido.';
      patchRun(key, base, (r) => ({
        busy: false, activity: null, live: '', requestId: null, seq: r.seq + 1,
        // Lo que alcanzó a escribir queda a la vista; el error va abajo, en el aviso.
        tail: partial ? { id: `t${Date.now()}`, role: 'assistant', content: partial } : msg ? { id: `t${Date.now()}`, role: 'assistant', content: msg } : null,
        error: partial ? msg : null,
      }));
    }
    onSaved();
  };

  const handle = (e: IaEvent) => {
    if (e.type === 'session' || e.type === 'text' || e.type === 'tool' || e.type === 'action' || e.type === 'thinking') gotAny = true;
    if (e.type === 'text') {
      if (e.subagent) return;
      acc += e.text;
      const rev = revisarSalida(acc, agent, ctx.leidos);
      avisar(rev.motivos);
      patchRun(key, base, { live: rev.texto, activity: null, streamed: true });
    } else if (e.type === 'thinking') {
      if (!e.subagent) pushStep('Pensando', 'think');
    } else if (e.type === 'tool') {
      const label = toolStep(e.name, e.detail);
      if (label) pushStep(label, kindOf(e.name));
      const f = fuenteDeHerramienta(e.name, e.detail);
      if (f) addFuente(f);
    } else if (e.type === 'action') {
      const stepId = pushStep(actionStep(e.action, e.args ?? {}), kindOf(e.action));
      // Entre párrafos de texto separados por herramientas, un corte de línea
      if (acc && !acc.endsWith('\n')) acc += '\n\n';
      runAction(e.action, e.args, ctx).then((result) => {
        const extra = actionResult(e.action, result);
        if (extra.label || extra.meta) patchStep(stepId, extra);
        const f = fuenteDeAccion(e.action, result);
        if (f) addFuente(f);
        ia.respondAction(e.callId, result);
      });
    } else if (e.type === 'session') {
      sessionId = e.sessionId;
    } else if (e.type === 'error') {
      void finish(false, sessionId, errorText(e.code, e.message), e.code);
    } else if (e.type === 'done') {
      void finish(e.ok, e.sessionId ?? sessionId, e.ok ? undefined : e.reason === 'cancelado' ? STOPPED : 'El agente no pudo terminar. Probá de nuevo.', e.reason === 'cancelado' ? 'cancelado' : undefined);
    }
  };

  // Los eventos que llegan antes de saber el id del pedido se guardan y se procesan después.
  const off = ia.onEvent((e: IaEvent) => {
    if (!reqId) { early.push(e); return; }
    if (e.requestId === reqId) handle(e);
  });

  stoppers.set(key, () => void finish(false, sessionId, STOPPED, 'cancelado'));
  // Detenido antes de arrancar en la app: no se manda nada.
  if (getRun(key)?.cancelPedido) { void finish(false, sessionId, STOPPED, 'cancelado'); return; }
  try {
    const o = opts();
    const { requestId } = await ia.run({
      agent: 'tb',
      instructions: systemFor(agent),
      web: AGENT[agent].web,
      prompt,
      sessionId,
      context: { ...(entrada.length ? { aviso_de_seguridad: entrada.map((e) => AVISO_ENTRADA[e.tipo]).join(' ') } : {}), alumno: o.context ?? {}, test: test ? { nombre: test.name, producto: test.product || undefined, paso_actual: test.current_step } : null, pantalla: `Test Builder · ${AGENT[agent].name}`, ...(previos.length ? { lo_que_conto_el_alumno: previos } : {}), ...(o.pendientes?.length ? { conexiones_pendientes: o.pendientes } : {}) },
      actions: actionsFor(agent).map((a) => ({ name: a.name, description: a.description })),
      ...(AGENT[agent].fabrica ? { fabrica: AGENT[agent].fabrica } : {}),
      // Meta por el conector oficial de la Claude del alumno, solo lectura (la app lo ignora si no está).
      ...(AGENT[agent].needs.includes('meta') || AGENT[agent].metaLectura ? { meta: 'leer' as const } : {}),
      ...(AGENT[agent].chrome && o.chrome ? { navegador: 'chrome' as const } : {}),
      ...(adjuntos.length ? { images: adjuntos.map((a) => ({ media_type: a.media_type, data: a.data })) } : {}),
    });
    reqId = requestId;
    patchRun(key, base, { requestId });
    if (getRun(key)?.cancelPedido) ia.cancel(requestId);
    for (const e of early.splice(0)) if (e.requestId === requestId) handle(e);
  } catch (e) {
    void finish(false, undefined, e instanceof Error ? errorText(undefined, e.message) : 'No se pudo hablar con la app de escritorio.');
  }
}

export function useAgentChat(agent: AgentId, test: TbTest | null, opts: Opts = {}) {
  const testId = test?.id ?? null;
  const threadTest = agent === 'genesis' ? null : testId;
  const store = agent === 'genesis' && opts.hilo ? opts.hilo : agent;
  const key = runKey(store, threadTest);
  optsOf.set(key, opts);
  const run = useRun(key);
  const [db, setDb] = useState<ChatLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | number | null>(null);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setDb([]);
    setLoadError(null);
    listMessages(threadTest, store)
      .then((ms: TbMessage[]) => {
        if (cancel) return;
        const parsed: ChatLine[] = ms.map((m) => { const { texto, cantidad } = sinMarca(m.content); return { id: m.id, role: m.role, content: texto, capturas: cantidad || undefined, actividad: m.role === 'assistant' ? leerActividad(m.id) : undefined }; });
        setDb((d) => [...parsed, ...d].reduce<ChatLine[]>((acc, l) => mergeLine(acc, l), []));
        // Las capturas de esta compu se buscan aparte (no están en la base).
        for (const l of parsed) {
          if (!l.capturas) continue;
          void leerCapturas(l.id).then((urls) => { if (urls && !cancel) setDb((d) => d.map((x) => (x.id === l.id ? { ...x, images: urls } : x))); });
        }
      })
      .catch((e) => !cancel && setLoadError(e.message))
      .finally(() => !cancel && setLoading(false));
    return () => { cancel = true; };
  }, [agent, threadTest, store]);

  // Lo que pasó en el pedido (aunque haya sido mientras el chat no estaba en pantalla) se suma al chat.
  useEffect(() => {
    if (!run) return;
    setDb((d) => mergeLine(mergeLine(d, run.userLine), run.savedLine));
    if (run.savedLine && !run.busy && !run.streamed) setFreshId(run.savedLine.id);
  }, [run?.seq, run?.userLine?.id, run?.savedLine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines: ChatLine[] = db.map((l) => (l.id === freshId ? { ...l, fresh: true } : l));
  if (run?.busy) lines.push({ id: 'live', role: 'assistant', content: run.live, streaming: true });
  if (run?.tail && !run.busy) lines.push({ ...run.tail, fresh: !run.streamed });

  const send = useCallback(async (text: string, adjuntos: Adjunto[] = []) => {
    const prompt = text.trim() || (adjuntos.length > 1 ? 'Mirá estas capturas.' : adjuntos.length ? 'Mirá esta captura.' : '');
    if (!prompt || getRun(key)?.busy) return;
    await startRun(agent, test, prompt, false, adjuntos, store === agent ? undefined : store);
  }, [agent, test, key, store]);

  const cancel = useCallback(() => {
    const r = getRun(key);
    if (!r?.busy) return;
    patchRun(key, { agent, testId: threadTest }, { cancelPedido: true, activity: 'Deteniendo' });
    if (r.requestId) desktop()?.cancel(r.requestId);
    // Si la app no confirma en unos segundos, el campus lo da por detenido igual.
    const seq = r.seq;
    window.setTimeout(() => { const now = getRun(key); if (now?.busy && now.seq === seq) stoppers.get(key)?.(); }, 4000);
  }, [key, agent, threadTest]);

  return {
    lines,
    loading,
    busy: Boolean(run?.busy),
    activity: run?.busy ? run.activity : null,
    steps: run?.busy ? run.steps : [],
    startedAt: run?.busy ? run.startedAt : 0,
    fuentes: run?.busy ? run.fuentes ?? [] : [],
    error: run?.error ?? loadError,
    send,
    cancel,
    available: Boolean(desktop()),
  };
}
