// El chat con un agente del Test Builder (o con Genesis AI): guarda la conversación en
// Supabase y corre al agente con la Claude del alumno en la app de escritorio.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AGENT, systemFor, type AgentId } from './agents';
import { actionsFor, runAction } from './actions';
import { addMessage, listMessages, listSteps, saveStep, type TbMessage, type TbTest } from './api';
import { desktop, type IaEvent } from './desktop';
import { supabase } from '../lib/supabase';

export type ChatLine = { id: string | number; role: 'user' | 'assistant'; content: string; streaming?: boolean };

const TOOL_LABEL: Record<string, string> = {
  test_leer: 'Leyendo tu test',
  paso_leer: 'Leyendo un paso anterior',
  paso_guardar: 'Guardando el avance',
  conocimiento_buscar: 'Buscando en el cerebro de Genesis',
  conocimiento_leer: 'Leyendo el método',
  conexiones_estado: 'Mirando tus conexiones',
  gethookd_anuncios: 'Buscando anuncios en GetHookd',
  gethookd_marcas: 'Buscando marcas en GetHookd',
  gethookd_marca: 'Leyendo el reporte de la marca',
  oferta_calcular: 'Calculando',
  shopify_estado: 'Mirando tu Shopify',
  tracker_leer: 'Leyendo el tracker',
  meta_estado: 'Mirando tu cuenta de Meta',
  meta_sincronizar: 'Trayendo los números de Meta',
  tracker_cargar: 'Cargando números en el tracker',
  tracker_conjunto: 'Anotando el conjunto en el tracker',
  WebSearch: 'Buscando en la web',
  WebFetch: 'Leyendo una página',
};

// La sesión de Claude vive en la compu del alumno: se guarda por compu y por usuario, no en la base.
const sessionKey = (userId: string, agent: AgentId, testId: string | null) => `genesis-tb-session:${userId}:${agent}:${testId ?? 'general'}`;

// Qué chats están respondiendo ahora, para que la página no deje cambiar de test en el medio.
const busyChats = new Set<string>();
const busyListeners = new Set<() => void>();
function setChatBusy(id: string, on: boolean) {
  if (on) busyChats.add(id); else busyChats.delete(id);
  for (const fn of busyListeners) fn();
}
/** True mientras algún agente está respondiendo. */
export function useAnyChatBusy() {
  const [busy, set] = useState(busyChats.size > 0);
  useEffect(() => {
    const fn = () => set(busyChats.size > 0);
    busyListeners.add(fn);
    fn();
    return () => { busyListeners.delete(fn); };
  }, []);
  return busy;
}

async function currentUserId() {
  return (await supabase.auth.getSession()).data.session?.user.id ?? 'anon';
}

export function useAgentChat(agent: AgentId, test: TbTest | null, opts: { onStepSaved?: () => void; context?: Record<string, unknown>; chrome?: boolean; pendientes?: string[] } = {}) {
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef<string | null>(null);
  const busyRef = useRef(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const testId = test?.id ?? null;
  const isStep = AGENT[agent].order > 0;

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setLines([]);
    setError(null);
    listMessages(agent === 'genesis' ? null : testId, agent)
      .then((ms: TbMessage[]) => !cancel && setLines(ms.map((m) => ({ id: m.id, role: m.role, content: m.content }))))
      .catch((e) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoading(false));
    return () => { cancel = true; };
  }, [agent, testId]);

  const send = useCallback(async (text: string) => {
    const prompt = text.trim();
    const ia = desktop();
    if (!prompt || busyRef.current) return;
    if (!ia) { setError('Los agentes corren con tu Claude en la app de escritorio de Genesis. Abrí el campus desde la app.'); return; }
    if (isStep && !test) { setError('Primero creá o elegí un test.'); return; }
    busyRef.current = true;
    const chatId = `${agent}:${testId ?? 'general'}:${Date.now()}`;
    setChatBusy(chatId, true);
    setError(null);
    setBusy(true);
    setActivity('Pensando');
    const threadTest = agent === 'genesis' ? null : testId;
    const key = sessionKey(await currentUserId().catch(() => 'anon'), agent, threadTest);
    const userMsg = await addMessage(threadTest, agent, 'user', prompt).catch(() => null);
    setLines((l) => [...l, { id: userMsg?.id ?? `u${Date.now()}`, role: 'user', content: prompt }, { id: 'live', role: 'assistant', content: '', streaming: true }]);

    let sessionId: string | undefined = localStorage.getItem(key) ?? undefined;
    if (isStep && test) {
      const st = (await listSteps(test.id).catch(() => [])).find((s) => s.step === agent);
      if (!st || st.status === 'sin_empezar') await saveStep(test.id, agent, { status: 'trabajando' }).catch(() => {});
    }

    const ctx = { agent, test, onStepSaved: () => optsRef.current.onStepSaved?.() };
    let acc = '';
    let finished = false;
    let gotAny = false;
    const early: IaEvent[] = [];
    const finish = async (ok: boolean, newSession?: string, errMsg?: string) => {
      if (finished) return;
      finished = true;
      off();
      reqId.current = null;
      busyRef.current = false;
      setBusy(false);
      setActivity(null);
      setChatBusy(chatId, false);
      // Si la sesión llegó a responder, se guarda aunque el pedido termine mal (cancelado, límite, etc.).
      // Si falló antes de arrancar (por ejemplo, una sesión de otra compu), el próximo mensaje empieza una nueva.
      if (newSession && (ok || gotAny)) localStorage.setItem(key, newSession);
      else if (!ok && !gotAny) localStorage.removeItem(key);
      const content = acc.trim() || (ok ? '' : errMsg ?? 'No se pudo completar el pedido.');
      if (content) {
        const saved = ok ? await addMessage(threadTest, agent, 'assistant', content).catch(() => null) : null;
        setLines((l) => l.map((x) => (x.id === 'live' ? { id: saved?.id ?? `a${Date.now()}`, role: 'assistant', content } : x)));
      } else setLines((l) => l.filter((x) => x.id !== 'live'));
      if (!ok && errMsg) setError(errMsg);
      optsRef.current.onStepSaved?.();
    };

    const handle = (e: IaEvent) => {
      if (e.type === 'session' || e.type === 'text' || e.type === 'tool' || e.type === 'action') gotAny = true;
      if (e.type === 'text') {
        if (e.subagent) return;
        acc += e.text;
        setActivity(null);
        setLines((l) => l.map((x) => (x.id === 'live' ? { ...x, content: acc } : x)));
      } else if (e.type === 'tool') {
        const short = e.name.replace(/^mcp__campus__/, '');
        if (short !== 'campus') setActivity(TOOL_LABEL[short] ?? 'Trabajando');
      } else if (e.type === 'action') {
        setActivity(TOOL_LABEL[e.action] ?? 'Trabajando');
        // Entre párrafos de texto separados por herramientas, un corte de línea
        if (acc && !acc.endsWith('\n')) acc += '\n\n';
        runAction(e.action, e.args, ctx).then((result) => ia.respondAction(e.callId, result));
      } else if (e.type === 'session') {
        sessionId = e.sessionId;
      } else if (e.type === 'error') {
        void finish(false, sessionId, e.message);
      } else if (e.type === 'done') {
        void finish(e.ok, e.sessionId ?? sessionId, e.ok ? undefined : e.reason === 'cancelado' ? 'Cancelaste el pedido.' : 'El agente no pudo terminar. Probá de nuevo.');
      }
    };

    // Los eventos que llegan antes de saber el id del pedido se guardan y se procesan después.
    const off = ia.onEvent((e: IaEvent) => {
      if (!reqId.current) { early.push(e); return; }
      if (e.requestId === reqId.current) handle(e);
    });

    try {
      const { requestId } = await ia.run({
        agent: 'tb',
        instructions: systemFor(agent),
        web: AGENT[agent].web,
        prompt,
        sessionId,
        context: { alumno: optsRef.current.context ?? {}, test: test ? { nombre: test.name, producto: test.product, nicho: test.niche, paso_actual: test.current_step } : null, pantalla: `Test Builder · ${AGENT[agent].name}`, ...(optsRef.current.pendientes?.length ? { conexiones_pendientes: optsRef.current.pendientes } : {}) },
        actions: actionsFor(agent).map((a) => ({ name: a.name, description: a.description })),
        ...(AGENT[agent].fabrica ? { fabrica: AGENT[agent].fabrica } : {}),
        // Meta por el conector oficial de la Claude del alumno, solo lectura (la app lo ignora si no está).
        ...(AGENT[agent].needs.includes('meta') ? { meta: 'leer' as const } : {}),
        ...(AGENT[agent].chrome && optsRef.current.chrome ? { navegador: 'chrome' as const } : {}),
      });
      reqId.current = requestId;
      for (const e of early.splice(0)) if (e.requestId === requestId) handle(e);
    } catch (e) {
      void finish(false, undefined, e instanceof Error ? e.message : 'No se pudo hablar con la app de escritorio.');
    }
  }, [agent, isStep, test, testId]);

  const cancel = useCallback(() => {
    if (reqId.current) desktop()?.cancel(reqId.current);
  }, []);

  return { lines, loading, busy, activity, error, send, cancel, available: Boolean(desktop()) };
}
