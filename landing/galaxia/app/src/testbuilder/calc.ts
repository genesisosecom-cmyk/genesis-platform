// Calculadora de CPA de equilibrio de Genesis: las mismas fórmulas que la clase
// (planillas de monotributo y de RI / SAS / SRL). La usa el agente de Oferta.

export type Regimen = 'monotributo' | 'ri' | 'sociedad';

export type OfertaInput = {
  /** Precio de venta con IVA del pack. */
  precio: number;
  unidades: number;
  /** Costo por unidad con IVA. */
  costo_unidad: number;
  envio: number;
  logistica?: number;
  /** Porcentajes sin IVA. */
  cuotas_pct?: number;
  pasarela_pct?: number;
  plataforma_pct?: number;
  iibb_pct?: number;
  regimen?: Regimen;
  /** RI o sociedad: divisor del puente fiscal de IVA (1 = paga 100 %, 2 = año 1). */
  puente?: number;
  ganancias_pct?: number;
  iva_producto_pct?: number;
  iva_envio_pct?: number;
  iva_logistica_pct?: number;
  dolar: number;
  /** Límite de gasto diario de la cuenta de Meta, en dólares (opcional). */
  limite_diario_usd?: number;
};

const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const r0 = (v: number) => Math.round(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

export function calcularOferta(raw: Partial<OfertaInput>) {
  const P = n(raw.precio), u = n(raw.unidades, 1), c = n(raw.costo_unidad), env = n(raw.envio), log = n(raw.logistica);
  const dolar = n(raw.dolar);
  if (P <= 0 || u <= 0 || c <= 0 || dolar <= 0) {
    return { ok: false as const, error: 'Faltan datos: precio, unidades, costo por unidad y dólar tienen que ser mayores a 0.' };
  }
  const regimen: Regimen = raw.regimen === 'ri' || raw.regimen === 'sociedad' ? raw.regimen : 'monotributo';
  const mono = regimen === 'monotributo';
  const cuotas = n(raw.cuotas_pct), pasarela = n(raw.pasarela_pct), plataforma = n(raw.plataforma_pct), iibbPct = n(raw.iibb_pct);

  const prod = u * c;
  const fijos = prod + env + log;
  const pctSin = (cuotas + pasarela + plataforma) / 100;
  const cuo = P * (cuotas / 100) * 1.21;
  const pas = P * (pasarela / 100) * 1.21;
  const pla = P * (plataforma / 100) * 1.21;
  const iibb = P * (iibbPct / 100);
  const MB = P - cuo - pas - pla - iibb - fijos;

  const div = mono ? 1 : Math.max(1, n(raw.puente, 1));
  const g = mono ? 0 : Math.min(0.99, Math.max(0, n(raw.ganancias_pct, 35) / 100));
  const cr = (v: number, t: number) => (v * t) / (100 + t);
  let iva = 0;
  if (!mono) {
    const debito = P - P / 1.21;
    const credito = cr(prod, n(raw.iva_producto_pct, 21)) + cr(env, n(raw.iva_envio_pct, 21)) + cr(log, n(raw.iva_logistica_pct, 21)) + P * pctSin * 0.21;
    iva = Math.max(0, debito - credito) / div;
  }
  const be = mono ? MB : MB - iva / (1 - g);
  const cpaMax = (x: number) => {
    const v = mono ? MB - x * P : MB - (iva + x * P) / (1 - g);
    return v > 0 ? r0(v) : null;
  };
  const beUsd = be / dolar;
  const limite = n(raw.limite_diario_usd);

  return {
    ok: true as const,
    regimen,
    margen_bruto_ars: r0(MB),
    iva_a_pagar_ars: r0(iva),
    cpa_equilibrio_ars: be > 0 ? r0(be) : 0,
    cpa_equilibrio_usd: be > 0 ? r2(beUsd) : 0,
    roas_equilibrio: be > 0 ? r2(P / be) : null,
    presupuesto_diario_por_conjunto_usd: be > 0 ? r2(beUsd) : 0,
    cpa_maximo_ars: { margen_10: cpaMax(0.1), margen_20: cpaMax(0.2), margen_30: cpaMax(0.3) },
    markup: r2(P / prod),
    escalon_minimo_por_unidad_extra_ars: r0(c / 0.87),
    conceptos_por_dia: be > 0 && limite > 0 ? Math.floor(limite / beUsd) : null,
    desglose_ars: { producto: r0(prod), envio_y_logistica: r0(env + log), comisiones_con_iva: r0(cuo + pas + pla), iibb: r0(iibb) },
    aviso: be <= 0
      ? 'No queda margen para pagar publicidad: los costos y las comisiones se comen todo el precio. Subí el precio, sumá unidades al ticket o bajá costos antes de pautar.'
      : mono ? 'En monotributo el CPA de equilibrio es el margen bruto.' : 'Ya descuenta el IVA (con el puente) y Ganancias.',
  };
}
