import { supabase } from '../lib/supabase';
import { SHOPIFY_FN } from '../lib/functions';

/** Lo que devuelve la función `shopify` (ver supabase/functions/shopify). Nunca trae credenciales. */
export interface StoreConnection {
  conectada: boolean;
  tienda?: { dominio: string; nombre: string | null; moneda: string | null; zona: string | null };
  estado?: 'ok' | 'error';
  error?: string | null;
  permisos?: string[];
  faltan_permisos?: string[];
  conectada_el?: string;
}

export interface DayRow { d: string; ventas: number; reembolsos: number; pedidos: number; unidades: number; cancelados: number }
export interface StoreDashboard {
  desde: string;
  hasta: string;
  moneda: string;
  dias: DayRow[];
  /** dias: [índice en `dias`, unidades, ingresos] */
  productos: { id: string; titulo: string; dias: [number, number, number][] }[];
  recientes: { nombre: string; fecha: string; total: number; pago: string; envio: string; cancelado: boolean }[];
  activos: number | null;
  stock_bajo: { titulo: string; stock: number }[] | null;
  pedidos_totales: number;
  /** Sin pedidos reales en 60 días: se muestran los de prueba. */
  solo_prueba?: boolean;
}

export type StoreResponse = StoreConnection & {
  ok: boolean;
  pending?: boolean;
  dashboard?: StoreDashboard | null;
  actualizado?: string | null;
  falta?: string[];
};

/** Llama a la función. Los errores de Shopify vuelven con ok: false y un mensaje para mostrar. */
async function call(body: Record<string, unknown>): Promise<StoreResponse> {
  const { data, error } = await supabase.functions.invoke(SHOPIFY_FN, { body });
  if (error) {
    const res = (error as { context?: Response }).context;
    if (res?.status === 404) return { ok: false, conectada: false, error: 'La integración con Shopify todavía no está activada. Avisale al equipo.' };
    try {
      const b = await res?.json();
      if (b && typeof b === 'object') return { ok: false, conectada: false, ...b, error: b.error ?? error.message };
    } catch {
      /* sin cuerpo */
    }
    return { ok: false, conectada: false, error: error.message };
  }
  const r = data as StoreResponse;
  if (r.falta?.length) return { ...r, ok: false, error: 'La integración con Shopify todavía no está activada. Avisale al equipo.' };
  return r;
}

const who = (userId?: string) => (userId ? { user_id: userId } : {});

export const fetchStoreStatus = (userId?: string) => call({ action: 'status', ...who(userId) });
export const fetchStoreDashboard = (userId?: string, refresh = false) => call({ action: 'dashboard', refresh, ...who(userId) });
export const connectStore = (shop: string, clientId: string, clientSecret: string) =>
  call({ action: 'connect', shop, client_id: clientId, client_secret: clientSecret });
export const disconnectStore = (userId?: string) => call({ action: 'disconnect', ...who(userId) });

// ---------- Cuentas para el rango elegido ----------

export type Range = 7 | 30 | 60;

export interface Totals { ventas: number; reembolsos: number; pedidos: number; unidades: number; cancelados: number; ticket: number | null }

function sum(rows: DayRow[]): Totals {
  const t = rows.reduce(
    (a, r) => ({ ventas: a.ventas + r.ventas, reembolsos: a.reembolsos + r.reembolsos, pedidos: a.pedidos + r.pedidos, unidades: a.unidades + r.unidades, cancelados: a.cancelados + r.cancelados }),
    { ventas: 0, reembolsos: 0, pedidos: 0, unidades: 0, cancelados: 0 },
  );
  return { ...t, ticket: t.pedidos ? t.ventas / t.pedidos : null };
}

/** Totales del rango, del período anterior (si entra en los 60 días) y productos más vendidos. */
export function rangeView(d: StoreDashboard, range: Range) {
  const n = d.dias.length;
  const from = Math.max(0, n - range);
  const days = d.dias.slice(from);
  const prev = n - 2 * range >= 0 ? sum(d.dias.slice(n - 2 * range, from)) : null;
  const top = d.productos
    .map((p) => {
      let q = 0;
      let v = 0;
      for (const [i, uq, uv] of p.dias) if (i >= from) { q += uq; v += uv; }
      return { titulo: p.titulo, unidades: q, ingresos: Math.round(v * 100) / 100 };
    })
    .filter((p) => p.unidades > 0)
    .sort((a, b) => b.ingresos - a.ingresos || b.unidades - a.unidades)
    .slice(0, 10);
  return { days, totals: sum(days), prev, top };
}

/** Variación contra el período anterior, en %. null si no hay base. */
export const change = (now: number | null, before: number | null | undefined) =>
  now === null || before === null || before === undefined || before === 0 ? null : ((now - before) / before) * 100;

const STATUS: Record<string, string> = {
  PAID: 'Pagado', PENDING: 'Pendiente', AUTHORIZED: 'Autorizado', PARTIALLY_PAID: 'Pago parcial', PARTIALLY_REFUNDED: 'Reembolso parcial',
  REFUNDED: 'Reembolsado', VOIDED: 'Anulado', EXPIRED: 'Vencido',
  FULFILLED: 'Enviado', UNFULFILLED: 'Sin enviar', PARTIALLY_FULFILLED: 'Envío parcial', IN_PROGRESS: 'En preparación', ON_HOLD: 'En espera',
  SCHEDULED: 'Programado', OPEN: 'Abierto', RESTOCKED: 'Repuesto', PENDING_FULFILLMENT: 'Por enviar', REQUEST_DECLINED: 'Rechazado',
};
export const statusLabel = (s: string) => STATUS[s] ?? s.toLowerCase().replace(/_/g, ' ');
