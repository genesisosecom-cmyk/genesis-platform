// El chat con un agente del Test Builder (o con Genesis AI): guarda la conversación en
// Supabase y corre al agente con la Claude del alumno en la app de escritorio.
// El pedido vive en runs.ts, fuera del componente: si el alumno se va a otro agente o a otra
// sección del campus, el agente sigue trabajando y al volver se ve por dónde va.
import { useCallback, useEffect, useState } from 'react';
import { AGENT, systemFor, type AgentId } from './agents';
import { actionsFor, runAction } from './actions';
import { addMessage, listMessages, listSteps, saveStep, type TbMessage, type TbTest } from './api';
import { desktop, type IaEvent } from './desktop';
import { getRun, patchRun, runKey, stepSaved, useRun, type RunStep } from './runs';
import { supabase } from '../lib/supabase';
import { conMarca, guardarCapturas, leerCapturas, sinMarca, type Adjunto } from './capturas';

export { useAnyChatBusy } from './runs';

export type ChatLine = { id: string | number; role: 'user' | 'assistant'; content: string; streaming?: boolean; fresh?: boolean; images?: string[]; capturas?: number };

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
  if (code === 'authentication_failed') return 'Tu sesión de Claude no está activa en la app. Tocá Iniciar sesión con Claude arriba y volvé a mandar el mensaje.';
  if (code === 'billing_error') return 'Tu plan de Claude no tiene uso disponible para esto ahora.';
  if (code === 'rate_limit') return 'Llegaste al límite de uso de tu plan de Claude. Probá de nuevo en un rato.';
  if (code === 'overloaded') return 'Claude está con mucha carga. Probá de nuevo en un rato.';
  if (code === 'sin_claude') return 'No encontré Claude en esta compu. Cerrá y volvé a abrir la app.';
  return message.replace(/\s*o una API key\.?/i, '.');
}

// La sesión de Claude vive en la compu del alumno: se guarda por compu y por usuario, no en la base.
const sessionKey = (userId: string, agent: AgentId, testId: string | null) => `genesis-tb-session:${userId}:${agent}:${testId ?? 'general'}`;

async function currentUserId() {
  return (await supabase.auth.getSession()).data.session?.user.id ?? 'anon';
}

type Opts = { onStepSaved?: () => void; context?: Record<string, unknown>; chrome?: boolean; pendientes?: string[] };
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
async function startRun(agent: AgentId, test: TbTest | null, prompt: string, retried = false, adjuntos: Adjunto[] = []): Promise<void> {
  const ia = desktop();
  const testId = test?.id ?? null;
  const threadTest = agent === 'genesis' ? null : testId;
  const key = runKey(agent, threadTest);
  const base = { agent, testId: threadTest };
  const isStep = AGENT[agent].order > 0;
  if (!ia) { patchRun(key, base, { error: 'Los agentes corren con tu Claude en la app de escritorio de Genesis. Abrí el campus desde la app.' }); return; }
  if (isStep && !test) { patchRun(key, base, { error: 'Primero creá tu test arriba.' }); return; }
  const opts = () => optsOf.get(key) ?? {};

  if (!retried) {
    patchRun(key, base, (r) => ({ seq: r.seq + 1, busy: true, startedAt: Date.now(), live: '', activity: 'Pensando', steps: [], userLine: null, savedLine: null, tail: null, error: null, requestId: null, streamed: false, cancelPedido: false }));
    const userMsg = await addMessage(threadTest, agent, 'user', conMarca(prompt, adjuntos.length)).catch(() => null);
    const urls = adjuntos.map((a) => a.url);
    const uid = userMsg?.id ?? `u${Date.now()}`;
    void guardarCapturas(uid, urls);
    patchRun(key, base, { userLine: { id: uid, role: 'user', content: prompt, images: urls.length ? urls : undefined, capturas: urls.length || undefined } });
  }
  const sKey = sessionKey(await currentUserId().catch(() => 'anon'), agent, threadTest);
  let sessionId: string | undefined = localStorage.getItem(sKey) ?? undefined;
  if (isStep && test && !retried) {
    const st = (await listSteps(test.id).catch(() => [])).find((s) => s.step === agent);
    if (!st || st.status === 'sin_empezar') await saveStep(test.id, agent, { status: 'trabajando' }).catch(() => {});
    stepSaved();
  }

  const onSaved = () => { opts().onStepSaved?.(); stepSaved(); };
  const ctx = { agent, test, onStepSaved: onSaved };
  let acc = '';
  let finished = false;
  let gotAny = false;
  let reqId: string | null = null;
  const early: IaEvent[] = [];
  const pushStep = (label: string) => patchRun(key, base, (r) => {
    const steps: RunStep[] = r.steps.map((s) => ({ ...s, done: true }));
    if (steps.at(-1)?.label === label) steps[steps.length - 1] = { ...steps[steps.length - 1], done: false };
    else steps.push({ label, at: Date.now(), done: false });
    return { steps: steps.slice(-12), activity: label };
  });

  const finish = async (ok: boolean, newSession?: string, errMsg?: string, code?: string) => {
    if (finished) return;
    finished = true;
    off();
    stoppers.delete(key);
    // La sesión se venció o se abrió justo antes: si la app dice que ya está conectada, se prueba una vez más sola.
    if (!ok && code === 'authentication_failed' && !gotAny && !retried && (await claudeConectada())) {
      patchRun(key, base, { activity: 'Reconectando con tu Claude' });
      return startRun(agent, test, prompt, true, adjuntos);
    }
    if (newSession && (ok || gotAny)) localStorage.setItem(sKey, newSession);
    else if (!ok && !gotAny) localStorage.removeItem(sKey);
    const partial = acc.trim();
    if (ok && partial) {
      const saved = await addMessage(threadTest, agent, 'assistant', partial).catch(() => null);
      patchRun(key, base, (r) => ({ busy: false, activity: null, live: '', requestId: null, steps: r.steps.map((s) => ({ ...s, done: true })), seq: r.seq + 1, savedLine: { id: saved?.id ?? `a${Date.now()}`, role: 'assistant', content: partial } }));
    } else if (code === 'cancelado') {
      // Detenido por el alumno: lo que alcanzó a escribir queda a la vista y el aviso dice que puede seguir.
      patchRun(key, base, (r) => ({
        busy: false, activity: null, live: '', requestId: null, seq: r.seq + 1, cancelPedido: false,
        tail: partial ? { id: `t${Date.now()}`, role: 'assistant', content: partial } : null,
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
    if (e.type === 'session' || e.type === 'text' || e.type === 'tool' || e.type === 'action') gotAny = true;
    if (e.type === 'text') {
      if (e.subagent) return;
      acc += e.text;
      patchRun(key, base, { live: acc, activity: null, streamed: true });
    } else if (e.type === 'tool') {
      const label = toolLabel(e.name);
      if (label) pushStep(label);
    } else if (e.type === 'action') {
      pushStep(TOOL_LABEL[e.action] ?? 'Trabajando');
      // Entre párrafos de texto separados por herramientas, un corte de línea
      if (acc && !acc.endsWith('\n')) acc += '\n\n';
      runAction(e.action, e.args, ctx).then((result) => ia.respondAction(e.callId, result));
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
      context: { alumno: o.context ?? {}, test: test ? { nombre: test.name, producto: test.product || undefined, paso_actual: test.current_step } : null, pantalla: `Test Builder · ${AGENT[agent].name}`, ...(o.pendientes?.length ? { conexiones_pendientes: o.pendientes } : {}) },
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
  const key = runKey(agent, threadTest);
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
    listMessages(threadTest, agent)
      .then((ms: TbMessage[]) => {
        if (cancel) return;
        const parsed: ChatLine[] = ms.map((m) => { const { texto, cantidad } = sinMarca(m.content); return { id: m.id, role: m.role, content: texto, capturas: cantidad || undefined }; });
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
  }, [agent, threadTest]);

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
    await startRun(agent, test, prompt, false, adjuntos);
  }, [agent, test, key]);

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
    error: run?.error ?? loadError,
    send,
    cancel,
    available: Boolean(desktop()),
  };
}
