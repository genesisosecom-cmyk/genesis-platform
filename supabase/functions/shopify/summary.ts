// Resumen de los pedidos exportados de Shopify (JSONL de una bulk operation).
// Sin dependencias de Deno ni de red: se puede probar suelto.

export const WINDOW_DAYS = 60;

export const dayIn = (tz: string) => (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso));
export const addDays = (d: string, n: number) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
};

interface DayRow { d: string; ventas: number; reembolsos: number; pedidos: number; unidades: number; cancelados: number }
interface ProductRow { id: string; titulo: string; dias: [number, number, number][] } // [índice del día, unidades, ingresos]
export interface Dashboard {
  desde: string;
  hasta: string;
  moneda: string;
  dias: DayRow[];
  productos: ProductRow[];
  recientes: { nombre: string; fecha: string; total: number; pago: string; envio: string; cancelado: boolean }[];
  activos: number | null;
  stock_bajo: { titulo: string; stock: number }[] | null;
  pedidos_totales: number;
  /** La tienda no tiene pedidos reales en el período: se muestran los de prueba (tiendas en prueba gratis). */
  solo_prueba?: boolean;
}

const money = (o: unknown) => Number((o as { shopMoney?: { amount?: string } } | null)?.shopMoney?.amount ?? 0) || 0;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Resume el JSONL de la exportación en ventas por día, productos y últimos pedidos. */
export function summarize(jsonl: string, tz: string, hasta: string, moneda: string): Omit<Dashboard, 'activos' | 'stock_bajo'> {
  const desde = addDays(hasta, -(WINDOW_DAYS - 1));
  const toDay = dayIn(tz);
  const days: DayRow[] = [];
  const idx = new Map<string, number>();
  for (let d = desde; d <= hasta; d = addDays(d, 1)) {
    idx.set(d, days.length);
    days.push({ d, ventas: 0, reembolsos: 0, pedidos: 0, unidades: 0, cancelados: 0 });
  }

  type Order = { id: string; name: string; createdAt: string; cancelledAt: string | null; test: boolean; displayFinancialStatus: string; displayFulfillmentStatus: string; totalPriceSet: unknown; totalRefundedSet: unknown };
  type Line = { title: string; quantity: number; discountedTotalSet: unknown; product: { id: string } | null; __parentId: string };
  const real = new Map<string, { o: Order; day: number }>();
  const test = new Map<string, { o: Order; day: number }>();
  const lines: Line[] = [];
  for (const raw of jsonl.split('\n')) {
    if (!raw.trim()) continue;
    const r = JSON.parse(raw);
    if (r.__parentId) lines.push(r as Line);
    else if (String(r.id).includes('/Order/')) {
      const o = r as Order;
      const day = idx.get(toDay(o.createdAt));
      if (day === undefined) continue;
      (o.test ? test : real).set(o.id, { o, day });
    }
  }
  // Las tiendas en prueba gratis solo pueden tener pedidos de prueba: si no hay ninguno real, se usan esos.
  const soloPrueba = real.size === 0 && test.size > 0;
  const orders = soloPrueba ? test : real;

  for (const { o, day } of orders.values()) {
    const row = days[day];
    if (o.cancelledAt) { row.cancelados += 1; continue; }
    row.pedidos += 1;
    row.ventas += money(o.totalPriceSet);
    row.reembolsos += money(o.totalRefundedSet);
  }

  const products = new Map<string, { titulo: string; dias: Map<number, [number, number]> }>();
  for (const l of lines) {
    const parent = orders.get(l.__parentId);
    if (!parent || parent.o.cancelledAt) continue;
    const q = Number(l.quantity) || 0;
    days[parent.day].unidades += q;
    const k = l.product?.id ?? `titulo:${l.title}`;
    const p = products.get(k) ?? { titulo: l.title, dias: new Map() };
    const cur = p.dias.get(parent.day) ?? [0, 0];
    cur[0] += q;
    cur[1] += money(l.discountedTotalSet);
    p.dias.set(parent.day, cur);
    products.set(k, p);
  }

  const recientes = [...orders.values()]
    .map(({ o }) => o)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10)
    .map((o) => ({
      nombre: o.name,
      fecha: o.createdAt,
      total: round2(money(o.totalPriceSet)),
      pago: o.displayFinancialStatus,
      envio: o.displayFulfillmentStatus,
      cancelado: Boolean(o.cancelledAt),
    }));

  for (const r of days) { r.ventas = round2(r.ventas); r.reembolsos = round2(r.reembolsos); }
  return {
    desde,
    hasta,
    moneda,
    dias: days,
    productos: [...products.entries()].map(([id, p]) => ({
      id,
      titulo: p.titulo,
      dias: [...p.dias.entries()].map(([i, [q, v]]) => [i, q, round2(v)] as [number, number, number]),
    })),
    recientes,
    pedidos_totales: orders.size,
    ...(soloPrueba ? { solo_prueba: true } : {}),
  };
}

