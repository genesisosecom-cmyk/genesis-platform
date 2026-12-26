// Solo para /demo/ia (rama de prueba): una conversación de ejemplo y un pedido simulado para ver el diseño
// y la transición sin la app de escritorio. Nada de esto corre en el campus real.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Fuente, RunStep } from '../testbuilder/runs';
import type { ChatLine, useAgentChat } from '../testbuilder/useAgentChat';
import type { Conversacion } from './conversaciones';

type Chat = ReturnType<typeof useAgentChat>;

const RESP_1 = 'Todavía no. Con USD 230 pasaste el umbral de USD 200, pero **en equilibrio no hay ganancia para escalar**.\n\n### Qué haría\n\n1. Bajá el CPA primero: probá 2 o 3 hooks nuevos sobre el mismo ángulo.\n2. Escalá cuando el CPA quede al menos 20 % abajo del equilibrio durante 3 días.\n3. Subí el presupuesto de a 20 % cada 48 horas, no de golpe.\n\n| Señal | Referencia | Qué mirar |\n|---|---|---|\n| Hook rate | 30 % o más | Los primeros 3 segundos del video |\n| CPC saliente | USD 0,50 o menos | Si el anuncio genera curiosidad |\n| Costo por visita a la página | menos de USD 0,70 | Velocidad y primera pantalla |\n| CPA de equilibrio | según tu margen | Precio menos costo por unidad y envío |\n\n> El método no escala en equilibrio: primero se gana margen, después se mete presupuesto.\n\n¿Querés que revisemos juntos los números de tus conjuntos?';
const RESP_2 = 'Entonces el problema está después del clic. Revisá la página antes de tocar el anuncio:\n\n- **Velocidad**: que cargue en menos de 3 segundos en el celular.\n- **Primera pantalla**: el beneficio principal y el precio por unidad a la vista.\n- **Prueba**: reseñas reales cerca del botón de compra.\n\nSi querés, pegame el link de tu landing y la revisamos.';

const ACT_1 = { ms: 21_000, steps: [
  { label: 'Pensando', kind: 'think' as const },
  { label: 'Buscando "escalar conjunto margen" en el método de Genesis', kind: 'search' as const, meta: '6 resultados' },
  { label: 'Leyendo el método', kind: 'read' as const },
  { label: 'Leyendo el método', kind: 'read' as const },
], fuentes: [{ tipo: 'metodo:clase', n: 2 }, { tipo: 'metodo:conocimiento', n: 3 }, { tipo: 'metodo:criterio', n: 1 }] as Fuente[] };

const BASE: ChatLine[] = [
  { id: 'q1', role: 'user', content: 'Gasté USD 230 en un conjunto y el costo por compra me da justo con mi margen. ¿Lo escalo?' },
  { id: 'a1', role: 'assistant', actividad: ACT_1, content: RESP_1 },
  { id: 'q2', role: 'user', content: '¿Y si el hook ya está arriba de 30 %?' },
  { id: 'a2', role: 'assistant', actividad: { ms: 8_000, steps: [{ label: 'Pensando', kind: 'think' }] }, content: RESP_2 },
];

export const DEMO_HISTORIAL: Conversacion[] = (() => {
  const d = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
  return [
    { id: 'genesis-demo', titulo: 'Gasté USD 230 en un conjunto y el costo por compra me da justo…', ultima: d(0), mensajes: 2 },
    { id: 'genesis-d2', titulo: 'Estrategia de suscripciones para colágeno', ultima: d(0.2), mensajes: 4 },
    { id: 'genesis-d3', titulo: 'Revisión de campañas de diciembre', ultima: d(1), mensajes: 6 },
    { id: 'genesis-d4', titulo: 'Ideas de creativos para canela de Ceilán', ultima: d(1.2), mensajes: 3 },
    { id: 'genesis-d5', titulo: 'Investigación de mercado: suplementos', ultima: d(12), mensajes: 9 },
  ];
})();

/** El pedido simulado: piensa, usa herramientas, escribe y termina (con tiempos parecidos a los reales). */
export function useDemoChat(params: URLSearchParams, real: Chat, conBase: boolean): Chat {
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<RunStep[]>([]);
  const [activity, setActivity] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [fuentes, setFuentes] = useState<Fuente[]>([]);
  const [live, setLive] = useState('');
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Estados fijos para capturas: ?estado=pensando | herramienta | escribiendo | error
  const fijo = params.get('estado');
  useEffect(() => {
    if (!fijo || !['pensando', 'herramienta', 'escribiendo'].includes(fijo)) return;
    const now = Date.now();
    setBusy(true);
    setStartedAt(now - 9000);
    const st: RunStep[] = [
      { id: 1, label: 'Pensando', kind: 'think', at: now - 9000, done: true },
      { id: 2, label: 'Buscando "suscripción retención" en el método de Genesis', kind: 'search', at: now - 6000, done: fijo !== 'herramienta', meta: '6 resultados' },
    ];
    if (fijo !== 'herramienta') st.push({ id: 3, label: 'Leyendo el método', kind: 'read', at: now - 3000, done: fijo === 'escribiendo' });
    setSteps(fijo === 'pensando' ? [{ id: 1, label: 'Pensando', kind: 'think', at: now, done: false }] : st);
    setActivity(fijo === 'escribiendo' ? null : fijo === 'pensando' ? 'Pensando' : st.at(-1)!.label);
    setLive(fijo === 'escribiendo' ? 'Para retener una suscripción, el método pone el foco en **los primeros 30 días**:\n\n1. Que el segundo envío llegue antes de que se termine el primero.\n2. ' : '');
    setLines([{ id: 'qf', role: 'user', content: '¿Cómo armo una oferta de suscripción que retenga?' }]);
  }, [fijo]);

  const send = useCallback(async (text: string) => {
    const t0 = Date.now();
    const at = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
    setLines((l) => [...l, { id: `u${t0}`, role: 'user', content: text, fresh: true }]);
    setBusy(true); setStartedAt(t0); setActivity('Pensando'); setFuentes([]); setLive('');
    setSteps([{ id: 1, label: 'Pensando', kind: 'think', at: t0, done: false }]);
    at(1600, () => { setSteps((s) => [...s.map((x) => ({ ...x, done: true })), { id: 2, label: 'Buscando "oferta suscripción" en el método de Genesis', kind: 'search', at: Date.now(), done: false }]); setActivity('Buscando "oferta suscripción" en el método de Genesis'); });
    at(3000, () => { setSteps((s) => [...s.map((x) => (x.id === 2 ? { ...x, meta: '6 resultados' } : x)).map((x) => ({ ...x, done: true })), { id: 3, label: 'Leyendo el método', kind: 'read', at: Date.now(), done: false }]); setActivity('Leyendo el método'); setFuentes([{ tipo: 'metodo:clase', n: 1 }]); });
    at(4300, () => { setSteps((s) => [...s.map((x) => ({ ...x, done: true })), { id: 4, label: 'Leyendo el método', kind: 'read', at: Date.now(), done: false }]); setFuentes([{ tipo: 'metodo:clase', n: 1 }, { tipo: 'metodo:conocimiento', n: 1 }]); });
    const full = RESP_2;
    for (let i = 1; i <= 10; i++) at(5200 + i * 260, () => { setActivity(null); setLive(full.slice(0, Math.round((full.length * i) / 10))); });
    at(8200, () => {
      const ms = Date.now() - t0;
      setLines((l) => [...l, { id: `a${t0}`, role: 'assistant', content: full, actividad: { ms, steps: [{ label: 'Pensando', kind: 'think' }, { label: 'Buscando "oferta suscripción" en el método de Genesis', kind: 'search', meta: '6 resultados' }, { label: 'Leyendo el método', kind: 'read' }], fuentes: [{ tipo: 'metodo:clase', n: 1 }, { tipo: 'metodo:conocimiento', n: 1 }] } }]);
      setBusy(false); setSteps([]); setActivity(null); setLive('');
    });
  }, []);

  const base = conBase && !fijo ? BASE : [];
  const all = [...base, ...lines];
  if (busy) all.push({ id: 'live', role: 'assistant', content: live, streaming: true });
  return {
    ...real,
    lines: all,
    loading: false,
    busy,
    activity: busy ? activity : null,
    steps: busy ? steps : [],
    startedAt,
    fuentes,
    error: fijo === 'error' ? 'No se pudo completar el pedido. Probá de nuevo.' : null,
    send,
    cancel: () => { timers.current.forEach((t) => window.clearTimeout(t)); setBusy(false); },
    available: true,
  };
}
