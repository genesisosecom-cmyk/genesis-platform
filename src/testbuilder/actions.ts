// Acciones del campus que los agentes le piden a la ventana con la herramienta "campus"
// de la app de escritorio. Corren acá, con la sesión del alumno (RLS de Supabase), así
// que un agente solo ve y toca lo del alumno que lo está usando.
import { hookd } from '../ads/api';
import { supabase } from '../lib/supabase';
import { AGENT, type AgentId } from './agents';
import { getCost, kbRead, kbSearch, listApprovals, listConnections, listSteps, saveStep, type StepStatus, type TbTest } from './api';
import { calcularOferta } from './calc';

export type ActionCtx = { agent: AgentId; test: TbTest | null; onStepSaved?: () => void };
type Args = Record<string, unknown>;
type Action = { name: string; description: string; run: (args: Args, ctx: ActionCtx) => Promise<unknown> };

const MAX_TEXT = 90_000;
const s = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const needTest = (ctx: ActionCtx) => {
  if (!ctx.test) throw new Error('No hay un test abierto. Pedile al alumno que cree o elija un test en el Test Builder.');
  return ctx.test;
};

const COMMON: Action[] = [
  {
    name: 'test_leer',
    description: 'El test abierto: producto, en qué paso está, el estado y resumen de cada paso, el costo por unidad si el equipo Genesis ya lo cargó y los vistos buenos del equipo. Sin argumentos.',
    async run(_a, ctx) {
      if (!ctx.test) return { test: null, aviso: 'El alumno no tiene un test abierto.' };
      const [steps, cost, approvals] = await Promise.all([listSteps(ctx.test.id), getCost(ctx.test.id), listApprovals(ctx.test.id)]);
      return {
        test: { nombre: ctx.test.name, producto: ctx.test.product, nicho: ctx.test.niche, paso_actual: ctx.test.current_step },
        pasos: steps.map((st) => ({ paso: st.step, agente: AGENT[st.step as AgentId]?.name ?? st.step, estado: st.status, esperando: st.waiting_for || undefined, resumen: st.summary || undefined, datos: st.output?.datos ?? undefined })),
        costo_por_unidad: cost ? { monto: Number(cost.unit_cost), moneda: cost.currency, nota: cost.units_note || undefined } : null,
        vistos_buenos_del_equipo: approvals.map((a) => ({ paso: a.step, nota: a.note || undefined, fecha: a.approved_at })),
      };
    },
  },
  {
    name: 'paso_leer',
    description: 'La entrega completa de un paso del test. Args: { paso: id del agente, por ejemplo "investigador" }.',
    async run(a, ctx) {
      const test = needTest(ctx);
      const id = s(a.paso, 40);
      const st = (await listSteps(test.id)).find((x) => x.step === id);
      if (!st) return { paso: id, estado: 'sin_empezar' };
      const entrega = typeof st.output?.entrega === 'string' ? st.output.entrega : '';
      return { paso: id, estado: st.status, resumen: st.summary, entrega: entrega.slice(0, MAX_TEXT), datos: st.output?.datos ?? null };
    },
  },
  {
    name: 'paso_guardar',
    description:
      'Guarda tu avance en este paso (lo leen los otros agentes). Args: { estado: "trabajando" | "esperando" | "listo", esperando?: qué necesitás del alumno (una línea), resumen: una o dos líneas, entrega?: el entregable completo en markdown, datos?: objeto con los datos clave }.',
    async run(a, ctx) {
      const test = needTest(ctx);
      if (ctx.agent === 'genesis' || ctx.agent === 'configuracion') throw new Error('Este agente no tiene un paso para guardar.');
      let estado = (['trabajando', 'esperando', 'listo'] as StepStatus[]).includes(a.estado as StepStatus) ? (a.estado as StepStatus) : 'trabajando';
      let aviso: string | undefined;
      let esperando = s(a.esperando, 300);
      // Puertas que dependen del equipo Genesis: el agente no puede darlas por cumplidas.
      if (estado === 'listo' && ctx.agent === 'validador' && !(await listApprovals(test.id)).some((x) => x.step === 'validador')) {
        estado = 'esperando';
        esperando = 'El visto bueno de Manu y José en el canal privado';
        aviso = 'Quedó en esperando: el paso se cierra cuando el equipo Genesis da el visto bueno en el campus.';
      }
      if (estado === 'listo' && ctx.agent === 'cotizacion' && !(await getCost(test.id))) {
        estado = 'esperando';
        esperando = 'La cotización del equipo Genesis';
        aviso = 'Quedó en esperando: el equipo Genesis todavía no cargó el costo por unidad.';
      }
      const prev = (await listSteps(test.id)).find((x) => x.step === ctx.agent);
      const output = { ...(prev?.output ?? {}) } as Record<string, unknown>;
      if (typeof a.entrega === 'string') output.entrega = a.entrega.slice(0, 150_000);
      if (a.datos && typeof a.datos === 'object') output.datos = a.datos;
      await saveStep(test.id, ctx.agent, { status: estado, waiting_for: estado === 'esperando' ? esperando : '', summary: s(a.resumen, 600), output });
      ctx.onStepSaved?.();
      return { ok: true, estado, aviso };
    },
  },
  {
    name: 'conocimiento_buscar',
    description: 'Busca en el cerebro de Genesis (clases, skills, SOPs, fichas y reglas). Args: { q: palabras clave en español }. Devuelve los documentos que mejor responden con un fragmento.',
    async run(a, ctx) {
      const q = s(a.q, 300);
      if (!q) throw new Error('Falta q.');
      const hits = await kbSearch(q, ctx.agent === 'genesis' ? null : ctx.agent, 6);
      return hits.length ? hits.map((h) => ({ slug: h.slug, tipo: h.kind, titulo: h.title, fragmento: h.snippet.replace(/<\/?b>/g, '') })) : { aviso: 'No encontré nada con esas palabras. Probá con otras.' };
    },
  },
  {
    name: 'conocimiento_leer',
    description: 'Lee un documento entero del cerebro de Genesis. Args: { slug }.',
    async run(a) {
      const doc = await kbRead(s(a.slug, 160));
      if (!doc) return { aviso: 'Ese documento no está en el cerebro.' };
      const cut = doc.body.length > MAX_TEXT;
      return { slug: doc.slug, titulo: doc.title, tipo: doc.kind, texto: cut ? `${doc.body.slice(0, MAX_TEXT)}\n[…recortado]` : doc.body };
    },
  },
  {
    name: 'conexiones_estado',
    description: 'Qué tiene conectado el alumno (Claude, Meta, Shopify, Fábrica, marca, fiscal). Sin argumentos.',
    async run() {
      const list = await listConnections();
      return list.length ? list.map((c) => ({ conexion: c.provider, estado: c.status, verificada: c.verified_at })) : { aviso: 'Todavía no conectó nada.' };
    },
  },
];

const hookdResult = (r: Awaited<ReturnType<typeof hookd>>) => (r.error ? { ok: false, error: r.error } : r.data);

const SPECIFIC: Action[] = [
  {
    name: 'gethookd_anuncios',
    description:
      'Busca anuncios activos en GetHookd (cada resultado gasta créditos de Genesis: usalo con criterio). Args: { query?, filters?: { geo?, language?, ad_format?, static_format?, video_format?, awareness?, angle?, offer_type?, performance_scores?, run_time? (días), launched_days?, sort?: "days_active" | "performance_score" | "start_date" | "used_count" }, page? }.',
    async run(a) {
      return hookdResult(await hookd({ action: 'search', query: s(a.query, 200), filters: (a.filters && typeof a.filters === 'object' ? a.filters : {}), page: Number(a.page) || 1 }));
    },
  },
  {
    name: 'gethookd_marcas',
    description: 'Busca marcas en GetHookd por nombre o tema. Args: { query }.',
    async run(a) {
      return hookdResult(await hookd({ action: 'brands', query: s(a.query, 200) }));
    },
  },
  {
    name: 'gethookd_marca',
    description: 'Reporte de una marca en GetHookd: anuncios activos, formatos, ofertas, ángulos, personas, hooks y landings. Args: { brand_id }.',
    async run(a) {
      return hookdResult(await hookd({ action: 'brand', brand_id: Number(a.brand_id) }));
    },
  },
  {
    name: 'oferta_calcular',
    description:
      'Calculadora de CPA de equilibrio de la clase. Args: { precio (con IVA), unidades, costo_unidad (con IVA), envio, logistica?, cuotas_pct?, pasarela_pct?, plataforma_pct?, iibb_pct?, regimen?: "monotributo" | "ri" | "sociedad", puente?, ganancias_pct?, dolar, limite_diario_usd? }. Llamala una vez por pack.',
    async run(a) {
      return calcularOferta(a as never);
    },
  },
  {
    name: 'shopify_estado',
    description: 'Si el alumno tiene su tienda Shopify conectada al campus. Sin argumentos.',
    async run() {
      const { data, error } = await supabase.functions.invoke('shopify', { body: { action: 'status' } });
      if (error) return { ok: false, error: 'No se pudo consultar la conexión con Shopify.' };
      return data;
    },
  },
];

const ALL = new Map([...COMMON, ...SPECIFIC].map((a) => [a.name, a]));

/** Las acciones que puede pedir un agente (las comunes más las suyas que ya existen). */
export function actionsFor(agent: AgentId) {
  const names = [...COMMON.map((a) => a.name), ...AGENT[agent].actions.filter((n) => ALL.has(n))];
  return names.map((n) => ALL.get(n)!);
}

export async function runAction(name: string, args: Args, ctx: ActionCtx) {
  const action = actionsFor(ctx.agent).find((a) => a.name === name);
  if (!action) return { ok: false, error: `La acción "${name}" no está disponible para este agente.` };
  try {
    return await action.run(args ?? {}, ctx);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
