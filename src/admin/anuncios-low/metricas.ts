/**
 * Todas las métricas de la pantalla, en un solo lugar: qué mide cada una, de dónde sale y cómo se calcula.
 * Cada una es una función de un Total, así la misma cuenta sirve para el período, el anterior, cada día, una campaña o un anuncio.
 */
import type { Datos, Periodo, Total } from './api';
import { REF } from './lectura';

const num = (n: number) => Math.round(n).toLocaleString('es-AR');
const conDecimales = (n: number, d: number) => n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
/** El signo va adelante: "-USD 12,50". */
const usd = (n: number, d = 2) => `${n < 0 && Number(n.toFixed(d)) !== 0 ? '-' : ''}USD ${conDecimales(Math.abs(n), d)}`;
const pct = (n: number, d = 1) => `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: d })}%`;
const x = (n: number) => `${conDecimales(n, 2)}x`;
const o = <A extends unknown[]>(f: (n: number, ...a: A) => string) => (n: number | null | undefined, ...a: A) => (n === null || n === undefined ? '—' : f(n, ...a));
export const fmt = { num: o(num), usd: o(usd), pct: o(pct), x: o(x) };

export type Tono = 'ok' | 'bad' | null;
export type Unidad = 'n' | 'usd' | 'pct' | 'x';
export type Fuente = 'Meta' | 'Whop' | 'Página' | 'Whop y Meta';
export interface Metrica {
  label: string;
  /** El nombre en la tabla de campañas, donde el lugar es poco. */
  corto?: string;
  fuente: Fuente;
  unidad: Unidad;
  f: (t: Total, d: Datos) => number | null;
  /** Qué es, en palabras simples. */
  tip: string;
  /** Hacia dónde mejora. Sin esto, la variación va en gris: subir no es bueno ni malo. */
  mejor?: 'sube' | 'baja';
  /** Se acumula durante el día: el de hoy no se compara contra un día entero. */
  suma?: boolean;
  ref?: string | ((d: Datos) => string | null);
  bien?: (v: number, d: Datos) => boolean;
  decimales?: number;
  /** No cambia con el día: va sin tendencia ni comparación. */
  fija?: boolean;
}

const div = (a: number | null, b: number) => (a === null || !b ? null : a / b);
const eq = (d: Datos) => d.equilibrio.cpa;
/** La campaña que más gastó: alcance y frecuencia no se pueden sumar entre campañas. */
export function campanaLider(d: Datos) {
  const g = new Map<string, number>();
  d.anuncios.forEach((a) => g.set(a.campaign_id, (g.get(a.campaign_id) ?? 0) + a.meta.gasto));
  const top = [...g.entries()].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] > 0 ? top[0] : null;
}

export const METRICAS = {
  // Todo el low ticket
  cobrado: { label: 'Cobrado', fuente: 'Whop', unidad: 'usd', f: (t) => t.todas_cobrado, mejor: 'sube', suma: true, tip: 'Todo lo que se cobró del low ticket, vengan o no de un anuncio, menos lo devuelto. Primera compra de cada persona, sin las del equipo.' },
  gasto: { label: 'Gasto en anuncios', corto: 'Gasto', fuente: 'Meta', unidad: 'usd', f: (t) => t.gasto, suma: true, tip: 'Lo que gastaron en Meta las campañas que tienen "low ticket" en el nombre. Las cuentas en pesos se pasan a dólares con el USDC.' },
  ganancia: { label: 'Ganancia', fuente: 'Whop y Meta', unidad: 'usd', f: (t) => t.todas_neto - t.gasto, mejor: 'sube', suma: true, bien: (v) => v >= 0, tip: 'Lo cobrado, menos la comisión de Whop y menos el gasto en anuncios.' },
  roasReal: { label: 'ROAS real', fuente: 'Whop y Meta', unidad: 'x', f: (t) => div(t.ads_neto, t.gasto), mejor: 'sube', bien: (v) => v >= 1, ref: 'desde 1,00x ganás', tip: 'Lo que dejaron las ventas que vinieron de anuncios, ya sin la comisión de Whop, dividido el gasto. Con 1,00x salís hecho.' },
  // Rentabilidad
  adsVentas: { label: 'Ventas de anuncios', corto: 'Ventas', fuente: 'Whop', unidad: 'n', f: (t) => t.ads_ventas, mejor: 'sube', suma: true, tip: 'Ventas cobradas en Whop que vinieron de un anuncio de Meta.' },
  cpa: { label: 'Costo por venta', fuente: 'Whop y Meta', unidad: 'usd', f: (t) => div(t.gasto, t.ads_ventas), mejor: 'baja', bien: (v, d) => eq(d) === null || v <= (eq(d) as number), ref: (d) => (eq(d) === null ? null : `hasta ${usd(eq(d) as number)}`), tip: 'Gasto dividido las ventas de anuncios. El máximo es lo que deja una venta después de la comisión de Whop, en promedio de los últimos 30 días.' },
  adsGanancia: { label: 'Ganancia de los anuncios', corto: 'Ganancia', fuente: 'Whop y Meta', unidad: 'usd', f: (t) => t.ads_neto - t.gasto, mejor: 'sube', suma: true, bien: (v) => v >= 0, tip: 'Lo que dejaron las ventas de anuncios, menos el gasto. No suma las ventas que llegaron por otro lado.' },
  porVenta: { label: 'Ganancia por venta', fuente: 'Whop y Meta', unidad: 'usd', f: (t) => div(t.ads_neto - t.gasto, t.ads_ventas), mejor: 'sube', bien: (v) => v >= 0, tip: 'Cuánto queda de cada venta de anuncios después de la comisión y del gasto.' },
  margen: { label: 'Margen', fuente: 'Whop y Meta', unidad: 'pct', f: (t) => div(t.todas_neto - t.gasto, t.todas_cobrado), mejor: 'sube', bien: (v) => v >= 0, tip: 'De cada 100 dólares cobrados en todo el low ticket, cuántos quedan como ganancia.' },
  roasMeta: { label: 'ROAS de Meta', fuente: 'Meta', unidad: 'x', f: (t) => div(t.valor, t.gasto), mejor: 'sube', tip: 'El que muestra Meta: las ventas que se asigna, sin descontar la comisión de Whop.' },
  roasEq: { label: 'ROAS de equilibrio', fuente: 'Whop', unidad: 'x', f: (t) => div(t.todas_cobrado, t.todas_neto), mejor: 'baja', tip: 'El ROAS de Meta que necesitás para no perder plata, contando la comisión de Whop.' },
  mer: { label: 'ROAS total (MER)', fuente: 'Whop y Meta', unidad: 'x', f: (t) => div(t.todas_cobrado, t.gasto), mejor: 'sube', tip: 'Todo lo cobrado dividido todo el gasto, vengan o no de anuncios las ventas. Muestra si la publicidad funciona en conjunto.' },
  // Meta
  hook: { label: 'Hook rate', fuente: 'Meta', unidad: 'pct', f: (t) => div(t.v3s, t.impresiones), mejor: 'sube', ref: 'más de 30%', bien: (v) => v >= REF.hook, tip: 'De cada 100 veces que se mostró el anuncio, cuántas llegaron a los 3 segundos.' },
  hold: { label: 'Hold rate', fuente: 'Meta', unidad: 'pct', f: (t) => div(t.thruplays, t.impresiones), mejor: 'sube', tip: 'De cada 100 veces que se mostró, cuántas vieron 15 segundos o el video entero.' },
  ctr: { label: 'CTR', fuente: 'Meta', unidad: 'pct', decimales: 2, f: (t) => div(t.clicks, t.impresiones), mejor: 'sube', ref: 'más de 1%', bien: (v) => v >= REF.ctr, tip: 'De cada 100 veces que se mostró, cuántas terminaron en un click al link. No cuenta likes ni clicks en el perfil.' },
  cpc: { label: 'Costo por click', fuente: 'Meta', unidad: 'usd', f: (t) => div(t.gasto, t.clicks), mejor: 'baja', ref: 'hasta USD 0,50', bien: (v) => v <= REF.cpc, tip: 'Gasto dividido los clicks en el link.' },
  cpm: { label: 'CPM', fuente: 'Meta', unidad: 'usd', f: (t) => (t.impresiones ? (t.gasto / t.impresiones) * 1000 : null), mejor: 'baja', ref: 'USD 5 a 12', bien: (v) => v <= REF.cpm[1], tip: 'Cuánto cuesta mostrar el anuncio mil veces.' },
  impresiones: { label: 'Impresiones', fuente: 'Meta', unidad: 'n', f: (t) => t.impresiones, suma: true, tip: 'Cuántas veces se mostraron los anuncios.' },
  clicks: { label: 'Clicks en el link', corto: 'Clicks', fuente: 'Meta', unidad: 'n', f: (t) => t.clicks, mejor: 'sube', suma: true, tip: 'Clicks que llevan a la página.' },
  llegan: { label: 'Clicks que llegan a la página', fuente: 'Meta', unidad: 'pct', f: (t) => div(t.visitas, t.clicks), mejor: 'sube', ref: 'más de 80%', bien: (v) => v >= REF.llegan, tip: 'De cada 100 clicks en el link, cuántos esperan a que cargue la página.' },
  frecuencia: { label: 'Frecuencia', fuente: 'Meta', unidad: 'n', decimales: 2, fija: true, f: (_, d) => { const id = campanaLider(d); return id ? d.alcance[id]?.frecuencia ?? null : null; }, tip: 'Cuántas veces vio los anuncios cada persona, en promedio, en la campaña que más gastó. Mientras se testea no se usa para decidir.' },
  compras: { label: 'Compras según Meta', fuente: 'Meta', unidad: 'n', f: (t) => t.compras, mejor: 'sube', suma: true, tip: 'Las que Meta se asigna, hasta 7 días después del click o 1 después de ver el anuncio. Para decidir, mirá las de Whop.' },
  // La página
  visitas: { label: 'Visitas de anuncios', corto: 'Visitas', fuente: 'Meta', unidad: 'n', f: (t) => t.visitas, mejor: 'sube', suma: true, tip: 'Las que terminaron de cargar la página después del click, según Meta. La página registra más, porque cuenta cada navegador que la abre.' },
  porVisita: { label: 'Costo por visita', fuente: 'Meta', unidad: 'usd', f: (t) => div(t.gasto, t.visitas), mejor: 'baja', ref: 'hasta USD 0,70', bien: (v) => v <= REF.porVisita, tip: 'Gasto dividido las visitas que cargaron la página.' },
  planes: { label: 'Vieron los planes', fuente: 'Página', unidad: 'pct', f: (t) => div(t.web_planes, t.web_visitas), mejor: 'sube', tip: 'De cada 100 visitas de anuncios que registró la página, cuántas bajaron hasta los planes.' },
  pagos: { label: 'Pagos iniciados', fuente: 'Meta', unidad: 'n', f: (t) => t.pagos_iniciados, mejor: 'sube', suma: true, tip: 'Cuántas personas abrieron el pago, según Meta.' },
  porPago: { label: 'Costo por pago iniciado', fuente: 'Meta', unidad: 'usd', f: (t) => div(t.gasto, t.pagos_iniciados), mejor: 'baja', tip: 'Gasto dividido los pagos iniciados.' },
  inician: { label: 'Visitas que inician el pago', fuente: 'Meta', unidad: 'pct', f: (t) => div(t.pagos_iniciados, t.visitas), mejor: 'sube', ref: 'más de 10%', bien: (v) => v >= REF.inician, tip: 'De cada 100 visitas, cuántas abren el pago.' },
  compran: { label: 'Pagos iniciados que compran', fuente: 'Whop y Meta', unidad: 'pct', f: (t) => div(t.ads_ventas, t.pagos_iniciados), mejor: 'sube', ref: 'más de 30%', bien: (v) => v >= REF.compran, tip: 'De cada 100 pagos iniciados, cuántos terminan en una venta cobrada en Whop.' },
  conversion: { label: 'Conversión de la página', fuente: 'Página', unidad: 'pct', decimales: 2, f: (t) => div(t.todas_ventas, t.todas_visitas), mejor: 'sube', tip: 'De cada 100 visitas de cualquier origen que registró la página, cuántas compran.' },
  // Ventas
  ventas: { label: 'Ventas', fuente: 'Whop', unidad: 'n', f: (t) => t.todas_ventas, mejor: 'sube', suma: true, tip: 'Todas las del low ticket, vengan o no de un anuncio.' },
  neto: { label: 'Cobrado neto', fuente: 'Whop', unidad: 'usd', f: (t) => t.todas_neto, mejor: 'sube', suma: true, tip: 'Lo cobrado menos la comisión de Whop.' },
  ticket: { label: 'Ticket promedio', fuente: 'Whop', unidad: 'usd', f: (t) => div(t.todas_cobrado, t.todas_ventas), mejor: 'sube', tip: 'Cuánto paga cada persona en su primera compra.' },
  ticketNeto: { label: 'Ticket neto', fuente: 'Whop', unidad: 'usd', f: (t) => div(t.todas_neto, t.todas_ventas), mejor: 'sube', tip: 'Lo que queda de cada venta después de la comisión de Whop. Es lo máximo que podés pagar por una venta.' },
  comision: { label: 'Comisión de Whop', fuente: 'Whop', unidad: 'usd', f: (t) => t.todas_comision, suma: true, tip: 'Lo que se queda Whop por procesar los pagos.' },
  devuelto: { label: 'Devoluciones', fuente: 'Whop', unidad: 'usd', f: (t) => t.todas_devuelto, mejor: 'baja', suma: true, tip: 'Reembolsos y contracargos perdidos de las ventas de este período.' },
  rechazados: { label: 'Pagos rechazados', fuente: 'Whop', unidad: 'n', fija: true, f: (_, d) => d.rechazados.n, tip: 'Pagos que Whop no pudo cobrar en el período, de cualquier origen.' },
  porCliente: { label: 'Valor por cliente (LTV)', fuente: 'Whop', unidad: 'usd', fija: true, f: (_, d) => div(d.clientes.neto, d.clientes.personas), tip: 'Lo que dejó cada cliente desde que compró, con renovaciones y sin la comisión de Whop. Es de siempre, no del período. Hasta que lleguen las primeras renovaciones es igual al ticket neto.' },
} satisfies Record<string, Metrica>;
export type Clave = keyof typeof METRICAS;
export const metrica = (k: Clave): Metrica => METRICAS[k];

/** Los grupos de la vista Resumen. Los primeros cuatro de cada uno son los que se ven en el celular sin abrir nada. */
export const GRUPOS: { id: string; titulo: string; claves: Clave[] }[] = [
  { id: 'principal', titulo: 'Lo principal', claves: ['cobrado', 'gasto', 'ganancia', 'roasReal'] },
  { id: 'rentabilidad', titulo: 'Rentabilidad', claves: ['cpa', 'adsGanancia', 'roasMeta', 'mer', 'adsVentas', 'porVenta', 'margen', 'roasEq'] },
  { id: 'meta', titulo: 'Anuncios', claves: ['hook', 'cpc', 'ctr', 'cpm', 'hold', 'clicks', 'llegan', 'impresiones', 'frecuencia', 'compras'] },
  { id: 'pagina', titulo: 'Página y pago', claves: ['visitas', 'porVisita', 'pagos', 'porPago', 'planes', 'inician', 'compran', 'conversion'] },
  { id: 'ventas', titulo: 'Ventas en Whop', claves: ['ventas', 'neto', 'ticket', 'ticketNeto', 'comision', 'devuelto', 'rechazados', 'porCliente'] },
];

/** Las columnas de la tabla de campañas: a la izquierda lo que cuenta Meta, a la derecha lo que quedó de verdad. */
export const COLUMNAS: { meta: Clave[]; real: Clave[] } = {
  meta: ['gasto', 'hook', 'cpc', 'pagos', 'roasMeta', 'hold', 'ctr', 'cpm', 'impresiones', 'clicks', 'llegan', 'visitas', 'porVisita', 'planes', 'porPago', 'inician', 'compras'],
  real: ['adsVentas', 'cpa', 'roasReal', 'adsGanancia', 'compran', 'porVenta'],
};
export const COLUMNAS_INICIALES: Clave[] = ['gasto', 'hook', 'cpc', 'pagos', 'roasMeta', 'adsVentas', 'cpa', 'roasReal', 'adsGanancia'];

export const escribir = (k: Clave, v: number | null) => {
  const m = metrica(k);
  return m.unidad === 'usd' ? fmt.usd(v) : m.unidad === 'pct' ? fmt.pct(v, m.decimales ?? 1) : m.unidad === 'x' ? fmt.x(v) : m.decimales && v !== null ? conDecimales(v, m.decimales) : fmt.num(v);
};
export const valor = (k: Clave, t: Total, d: Datos) => metrica(k).f(t, d);
export function tono(k: Clave, v: number | null, d: Datos): Tono {
  const m = metrica(k);
  return v === null || !m.bien ? null : m.bien(v, d) ? 'ok' : 'bad';
}
export const referencia = (k: Clave, d: Datos) => { const r = metrica(k).ref; return typeof r === 'function' ? r(d) : r ?? null; };

export interface Cambio { texto: string; tono: Tono }
/**
 * La variación contra el período anterior. Solo si ese período tuvo anuncios completos.
 * En "Hoy", lo que se acumula muestra cuánto fue ayer en vez de un porcentaje: el día no terminó.
 */
export function cambio(k: Clave, d: Datos, periodo: Periodo): Cambio | null {
  if (!sePuedeComparar(d)) return null;
  const m = metrica(k);
  if (m.fija) return null;
  const ahora = m.f(d.actual, d), antes = m.f(d.previo, d);
  if (antes === null) return null;
  if (periodo === 'hoy' && m.suma) return { texto: `Ayer ${escribir(k, antes)}`, tono: null };
  if (ahora === null || antes === 0 || Math.sign(ahora) * Math.sign(antes) < 0) return null;
  const v = (ahora - antes) / Math.abs(antes);
  const redondo = Math.round(v * 1000) / 10;
  return { texto: `${redondo > 0 ? '+' : ''}${redondo.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`, tono: !m.mejor || redondo === 0 ? null : (redondo > 0) === (m.mejor === 'sube') ? 'ok' : 'bad' };
}
export function sePuedeComparar(d: Datos) {
  if (!d.primer_dia) return false;
  const dias = Math.round((Date.parse(d.hasta) - Date.parse(d.desde)) / 86400e3) + 1;
  return new Date(Date.parse(d.desde) - dias * 86400e3).toISOString().slice(0, 10) >= d.primer_dia;
}

/** Del anuncio a la compra, en orden: se empieza por el primero que está por debajo de la referencia. */
export const TRAMOS: { clave: Clave; tramo: string; que: string; ref: number }[] = [
  { clave: 'hook', tramo: 'el gancho', que: 'de los que ven el anuncio se quedan 3 segundos', ref: REF.hook },
  { clave: 'ctr', tramo: 'el click', que: 'de las impresiones termina en click', ref: REF.ctr },
  { clave: 'llegan', tramo: 'la llegada a la página', que: 'de los clicks llega a cargar la página', ref: REF.llegan },
  { clave: 'inician', tramo: 'la página', que: 'de las visitas inicia el pago', ref: REF.inician },
  { clave: 'compran', tramo: 'el pago', que: 'de los pagos iniciados termina en compra', ref: REF.compran },
];
