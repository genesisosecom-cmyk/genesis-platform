/**
 * A qué anuncio va cada venta y qué hacer con cada conjunto. Las métricas están en metricas.ts.
 * Valores de referencia y reglas del cerebro de Genesis (cerebro-campus/fichas):
 *   metricas-duras-y-blandas              qué métrica decide y cuál diagnostica, y los valores para Argentina (clase del 4/12)
 *   patron-de-tres-dias                   los primeros tres días no se toca nada
 *   decidir-por-conjunto-no-por-anuncio   se decide por conjunto; un anuncio solo, si se lleva más del 80 % del gasto y pierde
 *   umbral-de-gasto-de-un-ganador         ganador: desde USD 200 de gasto y rentable
 *   diagnostico-de-caida-de-arriba-abajo  se mira de arriba hacia abajo y se arregla el primer tramo que falla
 * Las referencias son de e-commerce: el cerebro no tiene unas propias del low ticket.
 */
import type { Anuncio, Datos, Total } from './api';

export const REF = { hook: 0.3, cpc: 0.5, porVisita: 0.7, llegan: 0.8, inician: 0.1, compran: 0.3, cpm: [5, 12], ctr: 0.01, frecuencia: 2 } as const;
const DIAS_APRENDIENDO = 3;
const GASTO_GANADOR = 200;
const VENTAS_GANADOR = 5;
const DOMINA = 0.8;

/** `asignadas`: ventas que llegaron sin anuncio y Meta le asigna a este. */
export type Fila = Anuncio & { asignadas: number; vidaVentas: number; cuenta: string };

/** Reparte las ventas de Meta que perdieron el anuncio en el link: van a donde Meta cuenta más compras que Whop. Nunca más que las que hay. */
function repartir<T>(filas: T[], bolsa: number, falta: (f: T) => number) {
  let quedan = bolsa;
  return filas.map((f) => { const n = Math.min(quedan, Math.max(0, falta(f))); quedan -= n; return n; });
}

/** Los anuncios con sus ventas: las que Whop trae con el anuncio, más las que Meta ayuda a ubicar. */
export function filas(d: Datos): Fila[] {
  const orden = [...d.anuncios].sort((a, b) => b.meta.gasto - a.meta.gasto || b.vida.gasto - a.vida.gasto);
  const sueltas = d.origenes.filter((o) => o.origen === 'meta').reduce((s, o) => ({ n: s.n + o.ventas, cobrado: s.cobrado + o.cobrado, neto: s.neto + o.neto }), { n: 0, cobrado: 0, neto: 0 });
  const ahora = repartir(orden, sueltas.n, (a) => a.meta.compras - a.ventas.n);
  const parte = (total: number, n: number) => (n ? (total / sueltas.n) * n : 0);
  const vida = repartir(orden, d.sin_anuncio.n, (a) => a.vida.compras_meta - a.vida.ventas);
  return orden.map((a, i) => ({
    ...a, cuenta: d.cuentas.find((c) => c.id === a.account_id)?.nombre ?? '', asignadas: ahora[i], vidaVentas: a.vida.ventas + vida[i],
    ventas: { n: a.ventas.n + ahora[i], cobrado: a.ventas.cobrado + parte(sueltas.cobrado, ahora[i]), neto: a.ventas.neto + parte(sueltas.neto, ahora[i]) },
  }));
}

/** Un grupo de anuncios con la misma forma que el total del período, para usar las mismas métricas en las filas y en las tarjetas. */
export function sumar(l: Fila[]): Total {
  const t = (f: (a: Fila) => number) => l.reduce((s, a) => s + f(a), 0);
  const v = (k: 'v3s' | 'thruplays' | 'p25' | 'p50' | 'p75' | 'p100') => (l.some((a) => a.meta[k] !== null) ? t((a) => a.meta[k] ?? 0) : null);
  const n = t((a) => a.ventas.n), cobrado = t((a) => a.ventas.cobrado), neto = t((a) => a.ventas.neto);
  return {
    gasto: t((a) => a.meta.gasto), impresiones: t((a) => a.meta.impresiones), clicks: t((a) => a.meta.clicks), visitas: t((a) => a.meta.visitas),
    pagos_iniciados: t((a) => a.meta.pagos_iniciados), compras: t((a) => a.meta.compras), valor: t((a) => a.meta.valor),
    v3s: v('v3s'), thruplays: v('thruplays'), p25: v('p25'), p50: v('p50'), p75: v('p75'), p100: v('p100'),
    web_visitas: t((a) => a.web.visitas), web_planes: t((a) => a.web.planes), web_pagos: t((a) => a.web.pagos_iniciados),
    todas_visitas: t((a) => a.web.visitas), todas_pagos: t((a) => a.web.pagos_iniciados),
    ads_ventas: n, ads_cobrado: cobrado, ads_neto: neto,
    todas_ventas: n, todas_bruto: cobrado, todas_cobrado: cobrado, todas_neto: neto, todas_comision: cobrado - neto, todas_devuelto: 0,
  };
}

export interface Conjunto { id: string; nombre: string; campana: string; cuenta: string; cuentaId: string; campanaId: string; estado: string; activo: boolean; presupuesto: number | null; ads: Fila[]; suma: Total }
export function conjuntos(l: Fila[]): Conjunto[] {
  const m = new Map<string, Fila[]>();
  l.forEach((a) => m.set(a.adset_id, [...(m.get(a.adset_id) ?? []), a]));
  return [...m.entries()].map(([id, ads]) => ({
    id, ads, cuenta: ads[0].cuenta, cuentaId: ads[0].account_id, campanaId: ads[0].campaign_id, nombre: ads[0].adset, campana: ads[0].campana, estado: ads[0].adset_estado, presupuesto: ads[0].adset_presupuesto,
    activo: ads[0].adset_estado === 'ACTIVE' && ads[0].campana_estado === 'ACTIVE', suma: sumar(ads),
  })).sort((a, b) => Number(b.activo) - Number(a.activo) || b.suma.gasto - a.suma.gasto);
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

/** Cuánta gente sigue mirando un anuncio, desde que Meta lo muestra. [] si no es un video o Meta no lo informó. */
export function curvaAnuncio(t: Total) {
  if (!t.impresiones || t.v3s === null || t.p25 === null) return [];
  return ([['Se mostró', t.impresiones], ['3 s', t.v3s], ['25%', t.p25], ['50%', t.p50], ['75%', t.p75], ['Final', t.p100]] as [string, number | null][])
    .map(([paso, n]) => ({ paso, siguen: (n ?? 0) / t.impresiones }));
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
