// Lo que está haciendo cada agente ahora, fuera de los componentes: así el trabajo sigue y se
// ve aunque el alumno cambie de agente, de pestaña o de sección del campus y vuelva.
import { useEffect, useState } from 'react';
import type { AgentId } from './agents';

export type RunLine = { id: string | number; role: 'user' | 'assistant'; content: string; images?: string[]; capturas?: number };
export type RunStep = { label: string; at: number; done: boolean };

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

export const runKey = (agent: AgentId, testId: string | null) => `${agent}:${testId ?? 'general'}`;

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
