// Lo que está haciendo cada agente ahora, fuera de los componentes: así el trabajo sigue y se
// ve aunque el alumno cambie de agente, de pestaña o de sección del campus y vuelva.
import { useEffect, useState } from 'react';
import type { AgentId } from './agents';

export type RunLine = { id: string | number; role: 'user' | 'assistant'; content: string; images?: string[]; capturas?: number; actividad?: Actividad };

/** La actividad de cada respuesta se guarda en esta compu (no en la base), por id de mensaje. */
const ACT_KEY = (id: string | number) => `genesis-actividad:${id}`;
export function guardarActividad(id: string | number, a: Actividad) {
  try { localStorage.setItem(ACT_KEY(id), JSON.stringify({ ms: a.ms, steps: a.steps.slice(-30), ...(a.fuentes?.length ? { fuentes: a.fuentes.slice(0, 30) } : {}) })); } catch { /* sin lugar: no pasa nada */ }
}
export function leerActividad(id: string | number): Actividad | undefined {
  try {
    const raw = localStorage.getItem(ACT_KEY(id));
    const a = raw ? (JSON.parse(raw) as Actividad) : null;
    return a && Array.isArray(a.steps) && a.steps.length ? a : undefined;
  } catch { return undefined; }
}
/** Un paso de lo que hace el agente: qué tipo de cosa es, cuándo empezó y terminó y un dato corto (por ejemplo, "6 resultados"). */
export type StepKind = 'think' | 'search' | 'read' | 'save' | 'calc' | 'tool';
export type RunStep = { id?: number; label: string; at: number; done: boolean; kind?: StepKind; meta?: string; end?: number };
/** Lo que hizo el agente para una respuesta: queda plegado arriba de esa respuesta. */
export type Actividad = { ms: number; steps: { label: string; kind?: StepKind; meta?: string }[]; fuentes?: Fuente[] };
/** Lo que consultó para responder, dicho de forma genérica (sin nombres de documentos, llamadas ni personas). */
export type Fuente = { tipo: string; detalle?: string; n?: number };

export type Run = {
  key: string;
  agent: AgentId;
  testId: string | null;
  /** Sube en cada pedido nuevo y cuando termina, para que el chat sume sus mensajes. */
  seq: number;
  busy: boolean;
  startedAt: number;
  /** Lo que el agente va escribiendo. */
  live: string;
  activity: string | null;
  steps: RunStep[];
  /** Lo que fue consultando (genérico). */
  fuentes?: Fuente[];
  /** El mensaje del alumno de este pedido y la respuesta ya guardada (para sumarlas al chat). */
  userLine: RunLine | null;
  savedLine: RunLine | null;
  /** Una respuesta que no se guardó (error o cancelado): se muestra hasta el próximo pedido. */
  tail: RunLine | null;
  error: string | null;
  /** El id del pedido en la app de escritorio (para frenarlo). */
  requestId: string | null;
  /** Si la respuesta se fue viendo mientras llegaba (entonces no se anima de nuevo al guardarse). */
  streamed: boolean;
  /** El alumno tocó Detener antes de que el pedido arrancara en la app. */
  cancelPedido: boolean;
};

const runs = new Map<string, Run>();
const listeners = new Set<() => void>();
const emit = () => { for (const fn of listeners) fn(); };

/** `agent` puede ser también una conversación de Genesis AI ("genesis-…"). */
export const runKey = (agent: AgentId | string, testId: string | null) => `${agent}:${testId ?? 'general'}`;

export function getRun(key: string) {
  return runs.get(key);
}

export function patchRun(key: string, base: Pick<Run, 'agent' | 'testId'>, patch: Partial<Run> | ((r: Run) => Partial<Run>)) {
  const prev: Run = runs.get(key) ?? { key, ...base, seq: 0, busy: false, startedAt: 0, live: '', activity: null, steps: [], userLine: null, savedLine: null, tail: null, error: null, requestId: null, streamed: false, cancelPedido: false };
  const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
  runs.set(key, next);
  emit();
  return next;
}

function useStore<T>(read: () => T) {
  const [v, set] = useState(read);
  useEffect(() => {
    const fn = () => set(read);
    listeners.add(fn);
    fn();
    return () => { listeners.delete(fn); };
  }, [read]);
  return v;
}

/** El estado del pedido de un chat (o undefined si nunca corrió en esta sesión del campus). */
export function useRun(key: string) {
  const [v, set] = useState(() => runs.get(key));
  useEffect(() => {
    const fn = () => set(runs.get(key));
    listeners.add(fn);
    fn();
    return () => { listeners.delete(fn); };
  }, [key]);
  return v;
}

const anyBusy = () => [...runs.values()].some((r) => r.busy);
/** True mientras algún agente está trabajando. */
export function useAnyChatBusy() {
  return useStore(anyBusy);
}

/** Los agentes que están trabajando ahora en un test (o en cualquiera, con '*'), con lo que están haciendo. */
export function useWorking(testId: string | null) {
  const [v, set] = useState<Record<string, string>>({});
  useEffect(() => {
    const fn = () => {
      const out: Record<string, string> = {};
      for (const r of runs.values()) if (r.busy && (testId === '*' || r.testId === testId || r.agent === 'genesis')) out[r.agent] = r.activity ?? 'Escribiendo';
      set((old) => (JSON.stringify(old) === JSON.stringify(out) ? old : out));
    };
    listeners.add(fn);
    fn();
    return () => { listeners.delete(fn); };
  }, [testId]);
  return v;
}

/** Avisa a quien esté mirando que un paso se guardó (aunque el chat que lo pidió ya no esté en pantalla). */
export const STEP_SAVED = 'genesis-tb-step-saved';
export function stepSaved() {
  window.dispatchEvent(new Event(STEP_SAVED));
}
