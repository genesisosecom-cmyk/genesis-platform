/**
 * Los cálculos de la pantalla. Fórmulas, valores de referencia y reglas del cerebro de Genesis (cerebro-campus/fichas):
 *   metricas-duras-y-blandas              qué métrica decide y cuál diagnostica, y los valores para Argentina (clase del 4/12)
 *   patron-de-tres-dias                   los primeros tres días no se toca nada
 *   decidir-por-conjunto-no-por-anuncio   se decide por conjunto; un anuncio solo, si se lleva más del 80 % del gasto y pierde
 *   umbral-de-gasto-de-un-ganador         ganador: desde USD 200 de gasto y rentable
 *   diagnostico-de-caida-de-arriba-abajo  se mira de arriba hacia abajo y se arregla el primer tramo que falla
 * Las referencias son de e-commerce: el cerebro no tiene unas propias del low ticket.
 */
import type { Anuncio, Datos, Meta, Ventas, Web } from './api';

export const REF = { hook: 0.3, cpc: 0.5, porVisita: 0.7, llegan: 0.8, inician: 0.1, compran: 0.3, cpm: [5, 12], ctr: 0.01, frecuencia: 2 } as const;
const DIAS_APRENDIENDO = 3;
const GASTO_GANADOR = 200;
const VENTAS_GANADOR = 5;
const DOMINA = 0.8;

const div = (a: number | null, b: number) => (a === null || !b ? null : a / b);

export interface Suma { meta: Meta; web: Web; ventas: Ventas; compras_meta: number; /** Ventas que llegaron sin anuncio y Meta le asigna a este. */ asignadas: number }
export type Fila = Anuncio & { asignadas: number; vidaVentas: number };

/** Reparte las ventas de Meta que perdieron el anuncio en el link: van a donde Meta cuenta más compras que Whop. Nunca más que las que hay. */
function repartir<T>(filas: T[], bolsa: number, falta: (f: T) => number) {
  let quedan = bolsa;
  return filas.map((f) => { const n = Math.min(quedan, Math.max(0, falta(f))); quedan -= n; return n; });
}

/** Los anuncios con sus ventas: las que Whop trae con el anuncio, más las que Meta ayuda a ubicar. */
export function filas(d: Datos): Fila[] {
  const orden = [...d.anuncios].sort((a, b) => b.meta.gasto - a.meta.gasto || b.vida.gasto - a.vida.gasto);
  const sueltas = d.origenes.filter((o) => o.origen === 'meta').reduce((s, o) => ({ n: s.n + o.ventas, cobrado: s.cobrado + o.cobrado }), { n: 0, cobrado: 0 });
  const ahora = repartir(orden, sueltas.n, (a) => a.meta.compras - a.ventas.n);
  const vida = repartir(orden, d.sin_anuncio.n, (a) => a.vida.compras_meta - a.vida.ventas);
  return orden.map((a, i) => ({
    ...a, asignadas: ahora[i], vidaVentas: a.vida.ventas + vida[i],
    ventas: { n: a.ventas.n + ahora[i], cobrado: a.ventas.cobrado + (ahora[i] ? (sueltas.cobrado / sueltas.n) * ahora[i] : 0) },
  }));
}

export function sumar(l: Fila[]): Suma {
  const t = (f: (a: Fila) => number) => l.reduce((s, a) => s + f(a), 0);
  const v = (k: 'v3s' | 'thruplays' | 'p25' | 'p50' | 'p75' | 'p100') => (l.some((a) => a.meta[k] !== null) ? t((a) => a.meta[k] ?? 0) : null);
  return {
    meta: {
      gasto: t((a) => a.meta.gasto), impresiones: t((a) => a.meta.impresiones), clicks: t((a) => a.meta.clicks), visitas: t((a) => a.meta.visitas),
      pagos_iniciados: t((a) => a.meta.pagos_iniciados), compras: t((a) => a.meta.compras), valor: t((a) => a.meta.valor),
      v3s: v('v3s'), thruplays: v('thruplays'), p25: v('p25'), p50: v('p50'), p75: v('p75'), p100: v('p100'),
    },
    web: { visitas: t((a) => a.web.visitas), planes: t((a) => a.web.planes), pagos_iniciados: t((a) => a.web.pagos_iniciados) },
    ventas: { n: t((a) => a.ventas.n), cobrado: t((a) => a.ventas.cobrado) },
    compras_meta: t((a) => a.meta.compras), asignadas: t((a) => a.asignadas),
  };
}

export type Tono = 'ok' | 'bad' | null;
export interface Metrica { valor: number | null; tono: Tono }
export type Clave = 'cpa' | 'roas' | 'cpm' | 'hook' | 'hold' | 'ctr' | 'cpc' | 'llegan' | 'porVisita' | 'inician' | 'porPago' | 'compran';

export function metricas(s: { meta: Meta; ventas: Ventas }, equilibrio: number | null): Record<Clave, Metrica> {
  const m = s.meta;
  const que = (valor: number | null, bien?: (v: number) => boolean): Metrica => ({ valor, tono: valor === null || !bien ? null : bien(valor) ? 'ok' : 'bad' });
  return {
    cpa: que(div(m.gasto, s.ventas.n), equilibrio === null ? undefined : (v) => v <= equilibrio),
    roas: que(div(s.ventas.cobrado, m.gasto)),
    cpm: que(m.impresiones ? (m.gasto / m.impresiones) * 1000 : null, (v) => v <= REF.cpm[1]),
    hook: que(div(m.v3s, m.impresiones), (v) => v >= REF.hook),
    hold: que(div(m.thruplays, m.impresiones)),
    ctr: que(div(m.clicks, m.impresiones), (v) => v >= REF.ctr),
    cpc: que(div(m.gasto, m.clicks), (v) => v <= REF.cpc),
    llegan: que(div(m.visitas, m.clicks), (v) => v >= REF.llegan),
    porVisita: que(div(m.gasto, m.visitas), (v) => v <= REF.porVisita),
    inician: que(div(m.pagos_iniciados, m.visitas), (v) => v >= REF.inician),
    porPago: que(div(m.gasto, m.pagos_iniciados)),
    compran: que(div(s.ventas.n, m.pagos_iniciados), (v) => v >= REF.compran),
  };
}

/** Del anuncio a la compra, en orden: se empieza por el primero que está por debajo de la referencia. */
export const TRAMOS: { clave: Clave; tramo: string; que: string }[] = [
  { clave: 'hook', tramo: 'el gancho', que: 'de los que ven el anuncio se quedan 3 segundos' },
  { clave: 'ctr', tramo: 'el click', que: 'de las impresiones termina en click' },
  { clave: 'llegan', tramo: 'la llegada a la página', que: 'de los clicks llega a cargar la página' },
  { clave: 'inician', tramo: 'la página', que: 'de las visitas inicia el pago' },
  { clave: 'compran', tramo: 'el pago', que: 'de los pagos iniciados termina en compra' },
];

export interface Conjunto { id: string; nombre: string; campana: string; estado: string; activo: boolean; presupuesto: number | null; ads: Fila[]; suma: Suma }
export function conjuntos(l: Fila[]): Conjunto[] {
  const m = new Map<string, Fila[]>();
  l.forEach((a) => m.set(a.adset_id, [...(m.get(a.adset_id) ?? []), a]));
  return [...m.entries()].map(([id, ads]) => ({
    id, ads, nombre: ads[0].adset, campana: ads[0].campana, estado: ads[0].adset_estado, presupuesto: ads[0].adset_presupuesto,
    activo: ads[0].adset_estado === 'ACTIVE' && ads[0].campana_estado === 'ACTIVE', suma: sumar(ads),
  })).sort((a, b) => Number(b.activo) - Number(a.activo) || b.suma.meta.gasto - a.suma.meta.gasto);
}

export interface Lectura { tono: 'ok' | 'warn' | 'bad' | 'muted'; titulo: string; texto: string }
const usd = (n: number) => `USD ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;

/** Qué hacer con un conjunto. Mira toda su vida, no el período elegido. `hoy`: día de Argentina. */
export function lectura(c: Conjunto, equilibrio: number | null, hoy: string): Lectura {
  const gasto = c.ads.reduce((s, a) => s + a.vida.gasto, 0);
  const ventas = c.ads.reduce((s, a) => s + a.vidaVentas, 0);
  const inicio = c.ads.map((a) => a.vida.primer_dia).filter((x): x is string => !!x).sort()[0];
  if (!c.activo) return { tono: 'muted', titulo: 'Pausado', texto: gasto ? `Gastó ${usd(gasto)} en total.` : 'No llegó a gastar.' };
  if (!inicio) return { tono: 'muted', titulo: 'Sin gasto todavía', texto: 'Meta todavía no lo mostró.' };
  const dia = Math.round((Date.parse(hoy) - Date.parse(inicio)) / 86400e3) + 1;
  const cpa = ventas ? gasto / ventas : null;
  const numeros = cpa === null ? `Lleva ${usd(gasto)} sin ventas.` : `Lleva ${usd(gasto)} y ${ventas} ${ventas === 1 ? 'venta' : 'ventas'}: ${usd(cpa)} cada una.`;
  if (equilibrio === null) return { tono: 'muted', titulo: `Día ${dia}`, texto: `${numeros} Falta la primera venta para saber cuánto podés pagar por cada una.` };
  const rinde = cpa !== null && cpa <= equilibrio;
  if (dia <= DIAS_APRENDIENDO) {
    if (rinde && ventas >= VENTAS_GANADOR) return { tono: 'ok', titulo: 'Ganador temprano', texto: `${numeros} Con ${VENTAS_GANADOR} ventas rentables ya se puede escalar.` };
    return { tono: 'warn', titulo: `Día ${dia} de ${DIAS_APRENDIENDO}: no se toca`, texto: `${numeros} Está aprendiendo; se decide desde el día ${DIAS_APRENDIENDO + 1}.` };
  }
  if (rinde && gasto >= GASTO_GANADOR) return { tono: 'ok', titulo: 'Ganador: subir 20%', texto: `${numeros} Está por debajo de los ${usd(equilibrio)} que deja cada venta.` };
  if (rinde) return { tono: 'ok', titulo: 'Rinde: dejarlo', texto: `${numeros} Para darlo por ganador le falta llegar a ${usd(GASTO_GANADOR)} de gasto.` };
  const lider = [...c.ads].sort((a, b) => b.vida.gasto - a.vida.gasto)[0];
  if (gasto && lider.vida.gasto / gasto > DOMINA && c.ads.filter((a) => a.vida.gasto > 0).length > 1 && (!lider.vidaVentas || lider.vida.gasto / lider.vidaVentas > equilibrio)) {
    return { tono: 'bad', titulo: `Apagar solo ${lider.nombre}`, texto: `${numeros} ${lider.nombre} se lleva ${Math.round((lider.vida.gasto / gasto) * 100)}% del gasto y pierde.` };
  }
  return { tono: 'bad', titulo: 'Apagar', texto: `${numeros} Cada venta deja ${usd(equilibrio)}: así pierde plata.` };
}

/** Curva de vTurb ([segundo, usuarios que se fueron ahí]) de varios días → % que sigue mirando, en 21 puntos. */
export function retencion(curvas: [number, number][][], dur: number) {
  const pasos = 20;
  const total = curvas.reduce((s, c) => s + c.reduce((a, [, n]) => a + n, 0), 0);
  if (!total || !dur) return [];
  return Array.from({ length: pasos + 1 }, (_, i) => {
    const seg = (dur * i) / pasos;
    const siguen = curvas.reduce((s, c) => s + c.reduce((a, [t, n]) => a + (t >= seg ? n : 0), 0), 0);
    return { seg, siguen: siguen / total };
  });
}
