// Quién puede usar la biblioteca de anuncios y con qué alcance. Sin dependencias, para poder probarlo solo.
//
//   Equipo, alumnos de la mentoría (sin plan) y plan de USD 78 ('pro') → todo, como siempre.
//   Plan de USD 49 ('base')                                            → solo lo que piden los agentes del Test Builder.
//
// Al plan base se le responde con los datos que lee un agente (textos, números y links), sin imágenes ni videos:
// la página de Anuncios es del plan completo.

export type Cuenta = { role: string | null; plan: string | null; active: boolean | null };
export type Pedido = { action: string; agente: string; testId: string };
export type Acceso = { ok: true; soloDatos: boolean } | { ok: false; status: number; error: string; locked?: true };

/** Los agentes del Test Builder que buscan anuncios (los que tienen acciones gethookd_* en src/testbuilder/agents.ts). */
export const AGENTES_CON_ANUNCIOS = ['buscador', 'validador', 'investigador'];
/** Lo que esos agentes saben pedir. 'peek' y 'funnel_ads' son solo de la página de Anuncios. */
const ACCIONES_DE_AGENTE = ['search', 'brands', 'brand'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const CANDADO: Acceso = { ok: false, status: 403, error: 'Los anuncios y el Brand Scraper son parte del Plan completo.', locked: true };

/** `testPropio` confirma en la base que el test es de esa cuenta. Solo se consulta para el plan base. */
export async function acceso(cuenta: Cuenta | null, pedido: Pedido, testPropio: (id: string) => Promise<boolean>): Promise<Acceso> {
  if (!cuenta || !cuenta.active) return { ok: false, status: 403, error: 'Tu acceso al campus no está activo.' };
  if (cuenta.role === 'superadmin' || cuenta.plan !== 'base') return { ok: true, soloDatos: false };
  if (!ACCIONES_DE_AGENTE.includes(pedido.action) || !AGENTES_CON_ANUNCIOS.includes(pedido.agente)) return CANDADO;
  if (!UUID.test(pedido.testId) || !(await testPropio(pedido.testId))) return CANDADO;
  return { ok: true, soloDatos: true };
}

const VISUALES = new Set(['thumb', 'video', 'logo', 'preview']);
/** La misma respuesta sin imágenes ni videos (en los anuncios, las marcas y los funnels). */
export function sinVisuales<T>(v: T): T {
  if (Array.isArray(v)) return v.map(sinVisuales) as T;
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !VISUALES.has(k)).map(([k, x]) => [k, sinVisuales(x)])) as T;
}
