// Acciones del campus que los agentes le piden a la ventana con la herramienta "campus"
// de la app de escritorio. Corren acá, con la sesión del alumno (RLS de Supabase), así
// que un agente solo ve y toca lo del alumno que lo está usando.
import { hookd } from '../ads/api';
import { supabase } from '../lib/supabase';
import { AGENT, type AgentId } from './agents';
import { breakEvenUsd, getCost, kbRead, kbSearch, listConnections, listSteps, listTrackerDays, listTrackerSets, saveStep, upsertTrackerDays, upsertTrackerSet, type StepStatus, type TbTest } from './api';
import { metaOverview, syncMetaToTracker } from './meta';
import { desktopFabrica } from './desktop';
import { judgeAll, KPI, kpiFlags, mergeDayRows, parseName, VERDICT, type Metrics } from './tracker';
import { calcularOferta } from './calc';
import { SHOPIFY_FN } from '../lib/functions';

export type ActionCtx = {
  agent: AgentId;
  test: TbTest | null;
  onStepSaved?: () => void;
  /** Lo que leyó del método en este pedido: el control de salida lo usa para no dejar copiar documentos enteros. */
  leidos?: string[];
};

// Tope por pedido, aparte del cupo diario de la base: una respuesta no necesita leer medio cerebro.
const MAX_LECTURAS_POR_PEDIDO = 12;
const MAX_BUSQUEDAS_POR_PEDIDO = 25;
const usos = new WeakMap<ActionCtx, { leer: number; buscar: number }>();
const uso = (ctx: ActionCtx) => { let u = usos.get(ctx); if (!u) { u = { leer: 0, buscar: 0 }; usos.set(ctx, u); } return u; };
type Args = Record<string, unknown>;
type Action = { name: string; description: string; run: (args: Args, ctx: ActionCtx) => Promise<unknown> };

const MAX_TEXT = 90_000;
const s = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const needTest = (ctx: ActionCtx) => {
  if (!ctx.test) throw new Error('No hay un test abierto. Pedile al alumno que cree o elija un test en el Test Builder.');
  return ctx.test;
};

// Las llamadas grupales enteras (con alumnos, marcas y números de cada uno) son solo del equipo: la base ya no se
// las da a un alumno, y si alguna llega igual, acá no pasa al agente. Lo que sirve de ellas entra como criterios
// del método (kind 'aprendizaje'), sin datos de nadie.
const PRIVADO = new Set(['llamada']);
const tipoDe = (kind: string) => (kind === 'aprendizaje' ? 'criterio actualizado (manda sobre clases y fichas)' : kind);

/** El slug como lo escribió el agente, sin comillas, barras de más, la carpeta del repo ni la extensión. */
const limpiarSlug = (x: string) =>
  x.trim().replace(/^[`'"“”]+|[`'"“”]+$/g, '').replace(/^\/+/, '').replace(/^cerebro-campus\//, '').replace(/\.md$/i, '').replace(/\/+$/, '').trim();

/** Un documento base del agente que coincide con lo pedido (mismo final o el nombre contenido). */
function parecidoBase(pedido: string, base: string[]): string | null {
  const p = pedido.toLowerCase();
  const fin = p.split('/').filter(Boolean).pop() ?? '';
  return base.find((b) => b.toLowerCase() === p)
    ?? base.find((b) => b.toLowerCase().endsWith(`/${p}`))
    ?? (fin.length >= 4 ? base.find((b) => b.toLowerCase().split('/').includes(fin)) ?? base.find((b) => b.toLowerCase().includes(fin)) : undefined)
    ?? null;
}

const COMMON: Action[] = [
  {
    name: 'test_leer',
    description: 'El test abierto: producto, en qué paso está, el estado y resumen de cada paso, y el costo por unidad del producto si ya está cargado. Sin argumentos.',
    async run(_a, ctx) {
      if (!ctx.test) return { test: null, aviso: 'El alumno no tiene un test abierto.' };
      const [steps, cost] = await Promise.all([listSteps(ctx.test.id), getCost(ctx.test.id)]);
      // El costo lo carga el alumno en el paso de Cotización; si alguien lo cargó desde el admin, también vale.
      const cot = (steps.find((st) => st.step === 'cotizacion')?.output?.datos ?? {}) as Record<string, unknown>;
      const costoAlumno = Number(cot.costo_por_unidad);
      return {
        test: { nombre: ctx.test.name, producto: ctx.test.product, nicho: ctx.test.niche, paso_actual: ctx.test.current_step },
        pasos: steps.map((st) => ({ paso: st.step, agente: AGENT[st.step as AgentId]?.name ?? st.step, estado: st.status, esperando: st.waiting_for || undefined, resumen: st.summary || undefined, datos: st.output?.datos ?? undefined })),
        costo_por_unidad: Number.isFinite(costoAlumno) && costoAlumno > 0
          ? { monto: costoAlumno, moneda: typeof cot.moneda === 'string' ? cot.moneda : 'ARS', cantidad_minima: cot.cantidad_minima ?? undefined, incluye: cot.incluye ?? undefined }
          : cost ? { monto: Number(cost.unit_cost), moneda: cost.currency, nota: cost.units_note || undefined } : null,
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
      const estado = (['trabajando', 'esperando', 'listo'] as StepStatus[]).includes(a.estado as StepStatus) ? (a.estado as StepStatus) : 'trabajando';
      const esperando = s(a.esperando, 300);
      const prev = (await listSteps(test.id)).find((x) => x.step === ctx.agent);
      const output = { ...(prev?.output ?? {}) } as Record<string, unknown>;
      if (typeof a.entrega === 'string') output.entrega = a.entrega.slice(0, 150_000);
      // Los datos se suman a los anteriores: guardar de nuevo sin un dato no lo borra (por ejemplo, el CPA de equilibrio).
      if (a.datos && typeof a.datos === 'object' && !Array.isArray(a.datos)) output.datos = { ...((prev?.output?.datos as Record<string, unknown>) ?? {}), ...(a.datos as Record<string, unknown>) };
      await saveStep(test.id, ctx.agent, { status: estado, waiting_for: estado === 'esperando' ? esperando : '', summary: s(a.resumen, 600), output });
      ctx.onStepSaved?.();
      return { ok: true, estado };
    },
  },
  {
    name: 'conocimiento_buscar',
    description: 'Busca en el cerebro de Genesis (clases, skills, SOPs, fichas, reglas y criterios actualizados del método). Args: { q: palabras clave en español }. Devuelve los documentos que mejor responden con un fragmento. El slug y el título son de uso interno: no se le muestran al alumno.',
    async run(a, ctx) {
      const q = s(a.q, 300);
      if (!q) throw new Error('Falta q.');
      if (++uso(ctx).buscar > MAX_BUSQUEDAS_POR_PEDIDO) return { aviso: 'Ya buscaste mucho en este pedido. Respondé con lo que encontraste.' };
      const todos = await kbSearch(q, ctx.agent === 'genesis' ? null : ctx.agent, 8);
      if (todos.some((h) => h.kind === 'cupo')) return { aviso: 'Por hoy se alcanzó el límite de búsquedas en el método. Seguí con lo que ya sabés del método. Al alumno no le hablás de límites.' };
      const hits = todos.filter((h) => !PRIVADO.has(h.kind)).slice(0, 6);
      return hits.length ? hits.map((h) => ({ slug: h.slug, tipo: tipoDe(h.kind), titulo: h.title, fragmento: h.snippet.replace(/<\/?b>/g, '') })) : { aviso: 'No encontré nada con esas palabras. Probá con otras.' };
    },
  },
  {
    name: 'conocimiento_leer',
    description: 'Lee un documento entero del cerebro de Genesis. Args: { slug }. El slug y el título son de uso interno: no se le muestran al alumno.',
    async run(a, ctx) {
      if (++uso(ctx).leer > MAX_LECTURAS_POR_PEDIDO) return { aviso: 'Ya leíste muchos documentos en este pedido. Respondé con lo que leíste.' };
      const pedido = limpiarSlug(s(a.slug, 200));
      if (!pedido) return { aviso: 'Falta el slug del documento.' };
      let doc = await kbRead(pedido, ctx.agent);
      // Si el slug vino con otra forma (sin la carpeta, con .md, con el título), se busca entre los documentos base.
      if (!doc) {
        const base = parecidoBase(pedido, AGENT[ctx.agent].base);
        if (base && base !== pedido) doc = await kbRead(base, ctx.agent);
      }
      if (doc?.kind === 'cupo') return { aviso: 'Por hoy se alcanzó el límite de lecturas del método. Seguí con lo que ya sabés del método. Al alumno no le hablás de límites.' };
      if (!doc || PRIVADO.has(doc.kind)) {
        const tema = pedido.split('/').pop()!.replace(/[-_]+/g, ' ');
        const hits = (await kbSearch(tema, ctx.agent === 'genesis' ? null : ctx.agent, 5).catch(() => [])).filter((h) => h.slug && !PRIVADO.has(h.kind) && h.kind !== 'cupo');
        return hits.length
          ? { aviso: 'Con ese slug no hay documento. Estos son los más parecidos: leé el que corresponda con su slug.', parecidos: hits.map((h) => ({ slug: h.slug, titulo: h.title })) }
          : { aviso: 'Con ese slug no hay documento. Buscá el tema con conocimiento_buscar y seguí con el método. Esto no se lo contás al alumno.' };
      }
      ctx.leidos?.push(doc.body.slice(0, MAX_TEXT));
      const cut = doc.body.length > MAX_TEXT;
      return { slug: doc.slug, titulo: doc.title, tipo: tipoDe(doc.kind), texto: cut ? `${doc.body.slice(0, MAX_TEXT)}\n[…recortado]` : doc.body };
    },
  },
];

const hookdResult = (r: Awaited<ReturnType<typeof hookd>>) => (r.error ? { ok: false, error: r.error } : r.data);
/** Quién pide los anuncios: el servidor se los da al Test Builder del plan de USD 49 solo con el agente y el test abierto. */
const deQuien = (ctx: ActionCtx) => ({ agente: ctx.agent, test_id: ctx.test?.id });

const SPECIFIC: Action[] = [
  {
    name: 'conexiones_estado',
    description: 'Qué tiene conectado el alumno (Claude, Meta, Shopify, Fábrica, marca, fiscal). Sin argumentos.',
    async run() {
      const list = await listConnections();
      return list.length ? list.map((c) => ({ conexion: c.provider, estado: c.status, verificada: c.verified_at })) : { aviso: 'Todavía no conectó nada.' };
    },
  },
  {
    name: 'gethookd_anuncios',
    description:
      'Busca anuncios activos en GetHookd (pocos resultados por búsqueda: usalo con criterio). Args: { query?, filters?: { geo?, language?, ad_format?, static_format?, video_format?, awareness?, angle?, offer_type?, performance_scores?, run_time? (días), launched_days?, sort?: "days_active" | "performance_score" | "start_date" | "used_count" }, page? }.',
    async run(a, ctx) {
      return hookdResult(await hookd({ ...deQuien(ctx), action: 'search', query: s(a.query, 200), filters: (a.filters && typeof a.filters === 'object' ? a.filters : {}), page: Number(a.page) || 1 }));
    },
  },
  {
    name: 'gethookd_marcas',
    description: 'Busca marcas en GetHookd por nombre o tema. Args: { query }.',
    async run(a, ctx) {
      return hookdResult(await hookd({ ...deQuien(ctx), action: 'brands', query: s(a.query, 200) }));
    },
  },
  {
    name: 'gethookd_marca',
    description: 'Reporte de una marca en GetHookd: anuncios activos, formatos, ofertas, ángulos, personas, hooks y landings. Args: { brand_id }.',
    async run(a, ctx) {
      return hookdResult(await hookd({ ...deQuien(ctx), action: 'brand', brand_id: Number(a.brand_id) }));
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
      const { data, error } = await supabase.functions.invoke(SHOPIFY_FN, { body: { action: 'status' } });
      if (error) return { ok: false, error: 'No se pudo consultar la conexión con Shopify.' };
      return data;
    },
  },
  {
    name: 'shopify_armar',
    description: 'Arma la tienda Shopify del alumno. Args: { op, input }. Operaciones: theme_list {}; theme_duplicate { theme_id, name? } (copia sin publicar del tema); theme_files_read { theme_id, files: ["templates/product.json"] }; theme_files_write { theme_id, files: [{ filename, content }] } (nunca en el tema publicado); product_set { product: ProductSetInput de Shopify (title, descriptionHtml, productOptions, variants con price, files con originalSource) } (lo nuevo queda en borrador); page_upsert { id?, title, body (HTML), handle? }; policy_update { type: REFUND_POLICY | PRIVACY_POLICY | TERMS_OF_SERVICE | SHIPPING_POLICY | CONTACT_INFORMATION, body }. Publicar el tema lo hace el alumno; activar productos, con shopify_activar_productos.',
    async run(a) {
      const op = s(a.op, 40);
      if (!op) throw new Error('Falta op.');
      // Activar y poner a la venta pasa siempre por la confirmación del alumno (shopify_activar_productos).
      if (op === 'product_go_live') return { ok: false, error: 'Para activar productos usá shopify_activar_productos: la app le pide la confirmación al alumno.' };
      const input = a.input && typeof a.input === 'object' && !Array.isArray(a.input) ? a.input : {};
      const { data, error } = await supabase.functions.invoke(SHOPIFY_FN, { body: { action: 'build', op, input } });
      if (error) return { ok: false, error: 'No se pudo hablar con Shopify desde el campus. Probá de nuevo en un rato.' };
      return data;
    },
  },
  {
    name: 'shopify_activar_productos',
    description: 'Pasa productos de borrador a activos y los pone a la venta en la Tienda online. La app le pide la confirmación al alumno en una ventana antes de hacerlo; si no confirma, no se toca nada. Args: { ids: [ids de producto que devolvió product_set], canal_de_venta?: boolean (por defecto true) }.',
    async run(a) {
      const ids = (Array.isArray(a.ids) ? a.ids : []).map((v) => s(v, 80)).filter(Boolean).slice(0, 20);
      if (!ids.length) return { ok: false, error: 'Faltan los ids de los productos.' };
      const canal = a.canal_de_venta !== false;
      const cuantos = ids.length === 1 ? 'el producto' : `los ${ids.length} productos`;
      const ok = window.confirm(`Shopify: ¿Activar ${cuantos}${canal ? ' y ponerlos a la venta en la Tienda online' : ''}?\n\nVan a quedar visibles para tus clientes.`);
      if (!ok) return { ok: false, aviso: 'El alumno no confirmó. No se activó nada.' };
      const { data, error } = await supabase.functions.invoke(SHOPIFY_FN, { body: { action: 'build', op: 'product_go_live', input: { ids, canal } } });
      if (error) return { ok: false, error: 'No se pudo hablar con Shopify desde el campus. Probá de nuevo en un rato.' };
      return data;
    },
  },
];


const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
const today = () => new Date().toISOString().slice(0, 10);
const isoDay = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const pct = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 10);
const usd = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
const brief = (m: Metrics) => ({
  gasto_usd: usd(m.spend), ventas: m.sales, cpa_usd: usd(m.cpa), roas: m.roas == null ? null : Math.round(m.roas * 100) / 100,
  frecuencia: m.frequency == null ? null : Math.round(m.frequency * 100) / 100, hook_pct: pct(m.hook), hold_pct: pct(m.hold), ctr_pct: pct(m.ctr),
  cpc_usd: usd(m.cpc), costo_por_visita_usd: usd(m.costPerVisit), trafico_efectivo_pct: pct(m.effectiveTraffic),
  carrito_pct: pct(m.cartRate), inicio_pago_pct: pct(m.checkoutRate), compra_pct: pct(m.purchaseRate),
  fuera_de_referencia: kpiFlags(m).map((f) => KPI[f.key].label),
});

const TRACKER: Action[] = [
  {
    name: 'tracker_leer',
    description: 'El tracker del test: cada conjunto con sus números, el veredicto con las reglas de Genesis (1 CPA de equilibrio por día durante 4 días), alertas y los anuncios. Args: { dias?: 7 | 14 | 30 | 60 (sin dias, todo) }.',
    async run(a, ctx) {
      const test = needTest(ctx);
      const be = await breakEvenUsd(test.id);
      if (!be) return { aviso: 'Falta el CPA de equilibrio en dólares: lo guarda la Oferta (datos.cpa_equilibrio_usd). Sin eso no se puede dar veredicto.' };
      const d = [7, 14, 30, 60].includes(Number(a.dias)) ? Number(a.dias) : null;
      const from = d ? new Date(Date.now() - (d - 1) * 86_400_000).toISOString().slice(0, 10) : undefined;
      const [sets, rows] = await Promise.all([listTrackerSets(test.id), listTrackerDays(test.id)]);
      if (!sets.length) return { cpa_equilibrio_usd: be, aviso: 'Todavía no hay conjuntos en el tracker.' };
      // El veredicto se decide con toda la vida de cada conjunto; la ventana solo recorta los números que se muestran.
      const { results, summary } = judgeAll(sets, rows, be, today(), from);
      return {
        cpa_equilibrio_usd: be, ventana: d ? `últimos ${d} días` : 'todo', resumen: summary,
        conjuntos: results.map((r) => ({
          codigo: r.set.code, concepto: r.set.concept || undefined, prendido: r.set.active, dia: r.day,
          veredicto: VERDICT[r.verdict].label, motivo: r.reason, confirmado_por_el_alumno: r.set.confirmed ?? undefined,
          alertas: r.alerts.length ? r.alerts : undefined, numeros_de_la_ventana: brief(r.metrics), numeros_totales: d ? brief(r.total) : undefined, ultima_semana: { gasto_usd: usd(r.last7.spend), ventas: r.last7.sales, cpa_usd: usd(r.last7.cpa) },
          anuncios: r.ads.map((x) => ({ codigo: x.code, nombre: x.name, ganador_de_anuncio: x.winner || undefined, que_iterar: x.hint ?? undefined, ...brief(x.metrics) })),
        })),
      };
    },
  },
  {
    name: 'tracker_conjunto',
    description: 'Crea o actualiza un conjunto del tracker. Args: { nombre: nombre en Meta con la nomenclatura de Genesis ("CJ01 | P1A1O1 | 17/12"), codigo?: si el nombre no lo trae, fecha_inicio?: AAAA-MM-DD, prendido?: boolean, presupuesto_diario_usd?, notas? }. No confirma veredictos: eso lo hace el alumno.',
    async run(a, ctx) {
      const test = needTest(ctx);
      const name = s(a.nombre, 200);
      const parsed = parseName(name);
      const code = (parsed.set ?? s(a.codigo, 20)).toUpperCase();
      if (!/^[A-Z0-9-]{2,20}$/.test(code)) throw new Error('Falta el código del conjunto (CJ01, CJ02…).');
      const fields: Record<string, unknown> = { code, name };
      if (parsed.concept) fields.concept = parsed.concept;
      if (isoDay(a.fecha_inicio)) fields.launched_on = a.fecha_inicio;
      if (typeof a.prendido === 'boolean') fields.active = a.prendido;
      if (a.presupuesto_diario_usd != null) fields.daily_budget_usd = n(a.presupuesto_diario_usd);
      if (typeof a.notas === 'string') fields.notes = s(a.notas, 4000);
      await upsertTrackerSet(test.id, fields as never);
      ctx.onStepSaved?.();
      return { ok: true, codigo: code, concepto: parsed.concept };
    },
  },
  {
    name: 'tracker_cargar',
    description: 'Carga o corrige números del tracker, una fila por día (del conjunto o de cada anuncio). Usalo con lo que el alumno pega del administrador de anuncios. Args: { filas: [{ fecha: AAAA-MM-DD, conjunto: "CJ01", anuncio?: "AD03", nombre_anuncio?, gasto_usd, ventas, ingreso?, impresiones?, alcance?, clics?, reproducciones_3s?, thruplays?, visitas?, carritos?, pagos_iniciados?, anuncio_prendido? }] }. Si hay filas por anuncio, el conjunto se suma de ellas. Nunca inventes números: lo que no está, no se manda.',
    async run(a, ctx) {
      const test = needTest(ctx);
      const filas = Array.isArray(a.filas) ? (a.filas as Args[]).slice(0, 2000) : [];
      if (!filas.length) throw new Error('No hay filas para cargar.');
      const sets = new Set((await listTrackerSets(test.id)).map((x) => x.code));
      const rows = [];
      for (const f of filas) {
        const day = isoDay(f.fecha);
        const set = s(f.conjunto, 20).toUpperCase();
        if (!day || !set) throw new Error('Cada fila necesita fecha (AAAA-MM-DD) y conjunto.');
        if (!sets.has(set)) { await upsertTrackerSet(test.id, { code: set }); sets.add(set); }
        rows.push({
          set_code: set, ad_code: s(f.anuncio, 20).toUpperCase(), ad_name: s(f.nombre_anuncio, 200), day,
          spend_usd: n(f.gasto_usd), sales: Math.round(n(f.ventas)), revenue: n(f.ingreso), impressions: Math.round(n(f.impresiones)),
          reach: Math.round(n(f.alcance)), link_clicks: Math.round(n(f.clics)), views_3s: Math.round(n(f.reproducciones_3s)),
          thruplays: Math.round(n(f.thruplays)), visits: Math.round(n(f.visitas)), carts: Math.round(n(f.carritos)),
          checkouts: Math.round(n(f.pagos_iniciados)), ad_active: typeof f.anuncio_prendido === 'boolean' ? f.anuncio_prendido : null,
        });
      }
      const merged = mergeDayRows(rows);
      await upsertTrackerDays(test.id, merged);
      ctx.onStepSaved?.();
      return { ok: true, filas: merged.length, sumadas: rows.length - merged.length || undefined };
    },
  },
];

const META: Action[] = [
  {
    name: 'meta_estado',
    description: 'La cuenta de Meta del alumno, leída con su token (guardado cifrado en el campus; vos nunca lo ves): si está conectada, la cuenta publicitaria (moneda, si está activa), los píxeles con su último evento y las páginas que puede promocionar. Sin argumentos. Solo lectura.',
    async run() {
      return metaOverview();
    },
  },
  {
    name: 'meta_sincronizar',
    description: 'Trae de Meta los números por anuncio y por día de los conjuntos con nombre de Genesis (CJ01 | P1A1O1 | fecha) y los guarda en el tracker, en dólares. Args: { dias?: 1 a 90, por defecto 30 }. Solo lectura en Meta.',
    async run(a, ctx) {
      const test = needTest(ctx);
      const r = await syncMetaToTracker(test, Number(a.dias) || 30);
      ctx.onStepSaved?.();
      return { ok: true, ...r, aviso: [r.sin_nombre_genesis ? `${r.sin_nombre_genesis} filas eran de conjuntos sin el nombre de Genesis o de antes de este test, y no se cargaron.` : '', r.conjuntos_con_nombre_repetido ? `${r.conjuntos_con_nombre_repetido} filas eran de otro conjunto con el mismo código: hay dos conjuntos con el mismo nombre en la cuenta.` : ''].filter(Boolean).join(' ') || undefined };
    },
  },
];

// La Fábrica Genesis de la compu del alumno. Acá solo hay lecturas y cargar la marca (archivos locales, con
// respaldo). Aprobar, gastar y subir a Meta son botones de la pestaña Fábrica: ninguna acción los hace.
const needFabrica = () => {
  const f = desktopFabrica();
  if (!f) throw new Error('La Fábrica se maneja desde la app de escritorio de Genesis (versión con Fábrica).');
  return f;
};
const FABRICA: Action[] = [
  {
    name: 'fabrica_estado',
    description: 'La Fábrica Genesis de la compu del alumno: si está instalada y prendida, la versión, qué claves tiene cargadas (solo sí o no) y las marcas. Sin argumentos.',
    async run() {
      return needFabrica().status();
    },
  },
  {
    name: 'fabrica_plantillas',
    description: 'Las plantillas de la Fábrica (archivo de marca y de estrategia, con su explicación), para armar la marca con los campos correctos. Sin argumentos.',
    async run() {
      return needFabrica().plantillas();
    },
  },
  {
    name: 'fabrica_guardar_marca',
    description: 'Carga la marca del test en la Fábrica: escribe cerebro/<id>.json, <id>-estrategia.json y <id>-fundacional.md (con respaldo del anterior; la voz, el estilo y los recursos que el alumno ya cargó se conservan). Args: { id: minúsculas y guiones, marca: objeto con los campos de la plantilla, estrategia?: objeto, fundacional?: markdown }.',
    async run(a) {
      const id = s(a.id, 40);
      if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new Error('El id de la marca va en minúsculas, números y guiones (por ejemplo "luma").');
      const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
      const marca = obj(a.marca);
      if (!marca) throw new Error('Falta el archivo de marca (un objeto).');
      return needFabrica().guardarMarca({ id, marca, estrategia: obj(a.estrategia), fundacional: typeof a.fundacional === 'string' ? a.fundacional.slice(0, 400_000) : undefined });
    },
  },
];

const ALL = new Map([...COMMON, ...SPECIFIC, ...TRACKER, ...META, ...FABRICA].map((a) => [a.name, a]));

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
