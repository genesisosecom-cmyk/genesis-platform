// Datos del negocio (mentoría + low ticket) para el admin. Los arma la base en las funciones negocio_*,
// que exigen ser del equipo. Acá solo se leen, se filtran y se les pone nombre.
import { supabase, unwrap } from '../../lib/supabase';
import { fmtDate } from '../../lib/format';
import type { OrigenVenta } from './origen';

export type Conexion = 'conectado' | 'pendiente' | 'error' | null;
export type ConexionId = 'claude' | 'shopify' | 'meta' | 'fabrica' | 'marca' | 'fiscal';
export type AlertaTipo = 'contracargo' | 'rechazado' | 'sin_activar' | 'reembolso' | 'baja' | 'cuota_vencida' | 'sin_descargar' | 'sin_usar' | 'inactivo';
export interface Ltv { moneda: string; cobrado: number; devuelto: number; ltv: number; low_ticket: number; mentoria: number; pagos: number }

export interface Persona {
  clave: string;
  profile_id: string | null;
  client_id: string | null;
  nombre: string | null;
  email: string | null;
  tel: string | null;
  equipo: boolean;
  cuenta: 'sin_cuenta' | 'sin_acceso' | 'clave_temporal' | 'activa';
  cuenta_desde: string | null;
  low: {
    estado: 'pagado' | 'activado' | 'baja' | null; plan: 'base' | 'pro' | null; primera: string | null; ultima: string | null; pagado: string | null; activado: string | null;
    compras: number; cuota: number | null; moneda: string | null; membresia: string | null; cancela: boolean; baja_at: string | null;
    renueva: string | null; renueva_estimada: boolean; devuelto: number | null; reembolso_at: string | null; disputa_at: string | null;
  } | null;
  mentoria: { estado: string; programa: string | null; desde: string | null; vencidas: number; vencida_desde: string | null; proxima: string | null } | null;
  ltv: Ltv[];
  pagos: number;
  primer_pago: string | null;
  ultimo_pago: string | null;
  rechazos: number;
  rechazo_at: string | null;
  origen: { landing: string | null; titular: string | null; lanzamiento: string | null; fuente: string | null; /** La primera compra del low ticket. */ venta?: OrigenVenta };
  conexiones: Record<ConexionId, Conexion>;
  app: { pedidas: number; bajadas: number; bajada_at: string | null; os: string | null; version: string | null; version_bajada: string | null; canal: string | null; abierta_at: string | null; ultima: string | null };
  avance: { hechas: number; total: number };
  uso: { tests: number; paso: string | null; pasos_listos: number; mensajes: number; busquedas: number; primero: string | null };
  onboarding: 'completo' | 'en_curso' | null;
  ultima_actividad: string | null;
  alertas: { tipo: AlertaTipo; at: string | null }[];
}

/** Qué se puede medir hoy: lo que está en false se muestra como «Sin datos», nunca como cero. */
export interface Fuentes {
  reembolsos: boolean; contracargos: boolean; rechazos: boolean; renovacion: boolean; fecha_baja: boolean;
  primera_visita: string | null; primera_venta: string | null; app_abierta: string | null;
}

export interface Ingreso {
  moneda: string; origen: 'low_ticket' | 'mentoria' | 'whop_otro'; cobrado: number; devuelto: number; pagos: number; primeros: number;
  devoluciones: number; contracargos: number; comision: number | null; neto_previo: number; pagos_previo: number;
}
export interface Resumen {
  ingresos: Ingreso[];
  equipo: { pagos: number; usd: number };
  duplicados: number;
  visitas: { visitas: number; oferta: number; clics: number; visitas_previo: number };
  rechazos: number;
  dias: { dia: string; visitas: number; ventas: number; low: number; mentoria: number }[];
  /** Una fila por anuncio, landing y titular. El nombre, la campaña y la cuenta salen de Meta por el id del anuncio. */
  origenes: (OrigenVenta & { landing: string | null; titular: string | null; ad_id: string | null; ventas: number; neto: number; moneda: string })[];
  /** Lo que Meta se atribuye en los mismos días. */
  origenes_meta: { ad_id: string; anuncio: string; campana: string; cuenta: string; compras: number; valor: number }[];
}

export interface Ficha {
  persona: Persona;
  fuentes: Fuentes;
  pagos: { id: string; origen: Ingreso['origen']; at: string; monto: number; moneda: string; devuelto: number; devuelto_at: string | null; disputa: string | null; comision: number | null; medio: string | null; concepto: string; plan: string | null; motivo: string | null; duplicado: boolean }[];
  rechazos: { at: string; monto: number | null; moneda: string; plan: string | null; motivo: string | null; resuelto_at: string | null }[];
  cuotas: { n: number | null; vence: string | null; monto: number; moneda: string; client_id: string }[];
  recorrido: { at: string; evento: 'visita' | 'oferta' | 'click'; landing: string; titular: string | null; plan: string | null }[];
  conexiones: {
    verificadas: Partial<Record<ConexionId, { estado: Conexion; verificada: string | null; actualizada: string }>>;
    shopify: { estado: string; tienda: string; nombre: string | null; moneda: string | null; desde: string; actualizada: string } | null;
    meta: { estado: string; cuenta: string | null; moneda: string | null; desde: string } | null;
    app: { sistema: string; os: string | null; version: string | null; canal: string; conexiones: Record<string, string>; primera: string; ultima: string }[];
  };
  descargas: { at: string; os: string; version: string; canal: string; usada: boolean }[];
  tests: { nombre: string; producto: string; paso: string; archivado: boolean; creado: string; actualizado: string; pasos: { paso: string; estado: string; at: string }[] }[];
  modulos: { titulo: string; total: number; hechas: number }[];
}

/** De qué anuncio vino cada pago del low ticket. `id` es "w_" más el id de lp_sales; nro 1, la primera compra de esa persona. */
export const fetchOrigenes = async () => unwrap(await supabase.rpc('low_origenes')) as (OrigenVenta & { id: string; clave: string; nro: number })[];
const conVenta = (personas: Persona[], ventas: Awaited<ReturnType<typeof fetchOrigenes>>) => {
  const primera = new Map(ventas.filter((v) => v.nro === 1).map((v) => [v.clave, v]));
  return personas.map((p) => ({ ...p, origen: { ...p.origen, venta: primera.get(p.clave) } }));
};
export const fetchPersonas = async () => {
  const [r, ventas] = await Promise.all([supabase.rpc('negocio_personas'), fetchOrigenes()]);
  const d = unwrap(r) as { fuentes: Fuentes; ahora: string; personas: Persona[] };
  return { ...d, personas: conVenta(d.personas, ventas) };
};
export const fetchResumen = async (desde: Date, hasta: Date) =>
  unwrap(await supabase.rpc('negocio_resumen', { desde: desde.toISOString(), hasta: hasta.toISOString() })) as Resumen;
export const fetchFicha = async (clave: string) => {
  const [r, ventas] = await Promise.all([supabase.rpc('negocio_persona', { p_clave: clave }), fetchOrigenes()]);
  const f = unwrap(r) as Ficha | null;
  return f && { ...f, persona: conVenta([f.persona], ventas)[0] };
};

// ---------- Nombres ----------
export { NOMBRE_LANDING as LANDING } from '../landings/catalogo';
export const CONEXION: Record<ConexionId, string> = { claude: 'Claude', shopify: 'Shopify', meta: 'Meta', fabrica: 'Fábrica', marca: 'Marca', fiscal: 'Datos fiscales' };
export const CONEXIONES = Object.keys(CONEXION) as ConexionId[];
export const PASOS: Record<string, string> = {
  genesis: 'Genesis AI', configuracion: 'Configuración', buscador: 'Buscador', validador: 'Validador', investigador: 'Investigador', cotizacion: 'Cotización', fiscal: 'Fiscal',
  oferta: 'Oferta', marca: 'Marca', tienda: 'Tienda', meta: 'Meta', estratega: 'Estratega', creativos: 'Creativos', lanzador: 'Lanzador', analista: 'Analista',
};
export const pasoLabel = (p: string | null) => (p ? PASOS[p] ?? p.charAt(0).toUpperCase() + p.slice(1).replace(/-/g, ' ') : '—');

export const ALERTA: Record<AlertaTipo, { label: string; tone: 'bad' | 'warn' | 'muted'; que: string }> = {
  contracargo: { label: 'Contracargo abierto', tone: 'bad', que: 'Desconoció el pago. Whop da pocos días para responder.' },
  rechazado: { label: 'Pago rechazado', tone: 'bad', que: 'Intentó pagar y no pasó, y todavía no entró otro pago suyo.' },
  sin_activar: { label: 'Pagó y no activó', tone: 'bad', que: 'Pagó hace más de una hora y no creó su cuenta.' },
  reembolso: { label: 'Reembolso', tone: 'warn', que: 'Se le devolvió plata en los últimos 30 días.' },
  baja: { label: 'Baja', tone: 'warn', que: 'Canceló o se le venció la suscripción en los últimos 30 días.' },
  cuota_vencida: { label: 'Cuota vencida', tone: 'warn', que: 'Cliente activo de la mentoría con una cuota sin pagar.' },
  sin_descargar: { label: 'No bajó la app', tone: 'warn', que: 'Activó su cuenta hace más de 24 horas y no bajó la app.' },
  sin_usar: { label: 'Bajó y no usó', tone: 'warn', que: 'Tiene la app hace más de 48 horas y no empezó un test ni le escribió a un agente.' },
  inactivo: { label: 'Dejó de entrar', tone: 'muted', que: 'Usó la app y hace más de 10 días que no entra.' },
};
export const ALERTAS = Object.keys(ALERTA) as AlertaTipo[];

/** «22 dic 2026»: la fecha de siempre, más corta para que entre en el celular. */
export const fecha = (v: string | null | undefined) => fmtDate(v).replace(/ de /g, ' ');
const MEMBRESIA: Record<string, string> = { active: 'Activa', trialing: 'En período de prueba', past_due: 'Con un cobro pendiente', canceling: 'Se cancela al final del período', canceled: 'Cancelada', cancelled: 'Cancelada', expired: 'Vencida', completed: 'Terminada', unresolved: 'Con un cobro sin resolver' };
const DISPUTA: Record<string, string> = { won: 'ganado', lost: 'perdido', needs_response: 'hay que responder', warning_needs_response: 'hay que responder', under_review: 'en revisión', warning_under_review: 'en revisión', warning_closed: 'cerrado', prevented: 'devuelto antes de abrirse', other: 'abierto' };
export const disputaLabel = (d: string) => DISPUTA[d.toLowerCase()] ?? d;
export const membresiaLabel = (m: string | null) => (m ? MEMBRESIA[m] ?? m : null);
export const nombreDe = (p: Persona) => p.nombre || p.email || 'Sin nombre';
export const planLabel = (plan: string | null | undefined) => (plan === 'pro' ? 'Completo (USD 78)' : plan === 'base' ? 'Base (USD 49)' : 'Sin plan');
export const osLabel = (os: string | null) => (!os ? '—' : os.split(',').map((o) => (/^win/i.test(o) ? 'Windows' : /^mac/i.test(o) ? 'Mac' : o)).join(' y '));

/** Montos: siempre con su moneda, y centavos solo si los hay. */
export function plata(n: number, moneda = 'USD') {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  return `${moneda}\u00a0${v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
/** Suma por moneda, sin mezclar. */
export function porMoneda<T extends { moneda: string }>(rows: T[], f: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.moneda, (m.get(r.moneda) ?? 0) + f(r));
  return [...m.entries()].sort((a, b) => (a[0] === 'USD' ? -1 : b[0] === 'USD' ? 1 : b[1] - a[1]));
}
/** Un monto o varios unidos con +; las monedas en cero no se escriben si hay otra con plata. */
export const plataTotal = (y: [string, number][]) => {
  const x = y.some(([, n]) => n) ? y.filter(([, n]) => n) : y.slice(0, 1);
  return x.length ? x.map(([m, n]) => plata(n, m)).join(' + ') : plata(0);
};
export const ltvTexto = (p: Persona) => (p.ltv.length ? p.ltv.map((l) => plata(l.ltv, l.moneda)).join(' + ') : null);

export type Tipo = 'low' | 'mentoria' | 'sin_pago' | 'intento' | 'equipo';
export function tiposDe(p: Persona): Tipo[] {
  if (p.equipo) return ['equipo'];
  const t: Tipo[] = [];
  if (p.low) t.push('low');
  if (p.mentoria) t.push('mentoria');
  if (!t.length) t.push(p.cuenta === 'sin_cuenta' ? 'intento' : 'sin_pago');
  return t;
}
/** Low ticket con la suscripción viva: pagó y no está de baja. */
export const lowActivo = (p: Persona) => !p.equipo && !!p.low && (p.low.estado === 'activado' || p.low.estado === 'pagado');

/** CSV para Excel: separador ; con BOM, y sin fórmulas (un dato que empieza con = + - @ se escribe como texto). */
export function bajarCsv(nombre: string, filas: (string | number | null | undefined)[][]) {
  const celda = (v: string | number | null | undefined) => {
    let s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v;
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const url = URL.createObjectURL(new Blob([`\uFEFF${filas.map((f) => f.map(celda).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
