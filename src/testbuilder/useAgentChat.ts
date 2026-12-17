// El chat con un agente del Test Builder (o con Genesis AI): guarda la conversación en
// Supabase y corre al agente con la Claude del alumno en la app de escritorio.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AGENT, systemFor, type AgentId } from './agents';
import { actionsFor, runAction } from './actions';
import { addMessage, listMessages, listSteps, saveStep, type TbMessage, type TbTest } from './api';
import { desktop, type IaEvent } from './desktop';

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

const sessionKey = (agent: AgentId, testId: string | null) => `genesis-tb-session:${agent}:${testId ?? 'general'}`;

export function useAgentChat(agent: AgentId, test: TbTest | null, opts: { onStepSaved?: () => void; context?: Record<string, unknown> } = {}) {
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef<string | null>(null);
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
    if (!prompt || busy) return;
    if (!ia) { setError('Los agentes corren con tu Claude en la app de escritorio de Genesis. Abrí el campus desde la app.'); return; }
    if (isStep && !test) { setError('Primero creá o elegí un test.'); return; }
    setError(null);
    setBusy(true);
    setActivity('Pensando');
    const threadTest = agent === 'genesis' ? null : testId;
    const userMsg = await addMessage(threadTest, agent, 'user', prompt).catch(() => null);
    setLines((l) => [...l, { id: userMsg?.id ?? `u${Date.now()}`, role: 'user', content: prompt }, { id: 'live', role: 'assistant', content: '', streaming: true }]);

    // Sesión de Claude para seguir la conversación
    let sessionId: string | undefined;
    if (isStep && test) sessionId = (await listSteps(test.id).catch(() => [])).find((s) => s.step === agent)?.session_id ?? undefined;
    else sessionId = localStorage.getItem(sessionKey(agent, threadTest)) ?? undefined;
    if (isStep && test) {
      const st = (await listSteps(test.id).catch(() => [])).find((s) => s.step === agent);
      if (!st || st.status === 'sin_empezar') await saveStep(test.id, agent, { status: 'trabajando' }).catch(() => {});
    }

    const ctx = { agent, test, onStepSaved: () => optsRef.current.onStepSaved?.() };
    let acc = '';
    let finished = false;
    const finish = async (ok: boolean, newSession?: string, errMsg?: string) => {
      if (finished) return;
      finished = true;
      off();
      reqId.current = null;
      setBusy(false);
      setActivity(null);
      if (newSession) {
        if (isStep && test) await saveStep(test.id, agent, { session_id: newSession }).catch(() => {});
        else localStorage.setItem(sessionKey(agent, threadTest), newSession);
      }
      const content = acc.trim() || (ok ? '' : errMsg ?? 'No se pudo completar el pedido.');
      if (content) {
        const saved = ok ? await addMessage(threadTest, agent, 'assistant', content).catch(() => null) : null;
        setLines((l) => l.map((x) => (x.id === 'live' ? { id: saved?.id ?? `a${Date.now()}`, role: 'assistant', content } : x)));
      } else setLines((l) => l.filter((x) => x.id !== 'live'));
      if (!ok && errMsg) setError(errMsg);
      optsRef.current.onStepSaved?.();
    };

    const off = ia.onEvent((e: IaEvent) => {
      if (!reqId.current || e.requestId !== reqId.current) return;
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
    });

    try {
      const { requestId } = await ia.run({
        agent: 'tb',
        instructions: systemFor(agent),
        web: AGENT[agent].web,
        prompt,
        sessionId,
        context: { alumno: optsRef.current.context ?? {}, test: test ? { nombre: test.name, producto: test.product, nicho: test.niche, paso_actual: test.current_step } : null, pantalla: `Test Builder · ${AGENT[agent].name}` },
        actions: actionsFor(agent).map((a) => ({ name: a.name, description: a.description })),
      });
      reqId.current = requestId;
    } catch (e) {
      void finish(false, undefined, e instanceof Error ? e.message : 'No se pudo hablar con la app de escritorio.');
    }
  }, [agent, busy, isStep, test, testId]);

  const cancel = useCallback(() => {
    if (reqId.current) desktop()?.cancel(reqId.current);
  }, []);

  return { lines, loading, busy, activity, error, send, cancel, available: Boolean(desktop()) };
}
