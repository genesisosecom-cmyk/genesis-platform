import { useMemo, useState, type ReactNode } from 'react';
import InfoTip, { WithTip } from '../../components/InfoTip';
import { fmtDate } from '../../lib/format';
import { INVESTMENT_LEVELS } from '../../crm/model';
import type { AdsMetrics, Summary } from './api';
import { FUNNEL_STEPS, SUMMARY, SUMMARY_KEY, fmt, trend, type Def } from './defs';
import { TrendArrow } from './charts';
import { BarRank, BarsChart, CHART_COLORS, FunnelSteps, TimeChart } from '../charts';
import { DefCard, Details, DotSteps, Gauge, HeadlineCard, MetricCard, StackBar, scaleFor } from './viz';
import { cuentaNombre, derive, moneyFmt, type MetaState } from './meta';

/** Título de sección con su ⓘ. */
export function SectionTitle({ id, children, tip }: { id: string; children: ReactNode; tip?: string }) {
  return <h2 className="section-title mx__title" id={id}><WithTip tip={tip}>{children}</WithTip></h2>;
}

/** Tarjeta de un número con ⓘ y flecha de hoy contra ayer. */
export function Stat({ def, value, today, yesterday, sub }: { def: Def; value: unknown; today?: unknown; yesterday?: unknown; sub?: ReactNode }) {
  return (
    <div className="glass kpi mx__stat">
      <span className="eyebrow with-tip">{def.label}<InfoTip text={def.tip} /></span>
      <span className="kpi__value">{fmt(value, def.fmt)}</span>
      <span className="mx__stat-foot">
        {today !== undefined && <TrendArrow t={trend(def, today, yesterday)} />}
        {sub && <span className="muted kpi__hint">{sub}</span>}
      </span>
    </div>
  );
}

// ---------- Métricas de Meta para «Cómo viene la pauta» ----------

const META_DEFS_USD: Def[] = [
  { key: 'spend', label: 'Inversión', fmt: 'usd', tip: 'Lo gastado en Meta Ads en el período.' },
  { key: 'cpl', label: 'CPL', fmt: 'usd2', tip: 'Inversión sobre opt-ins de pauta (costo por registro).', up: false },
  { key: 'cpl_calificado', label: 'CPL calificado', fmt: 'usd2', tip: 'Inversión sobre calificados de pauta.', up: false },
  { key: 'cpm', label: 'CPM', fmt: 'usd2', tip: 'Inversión por cada 1.000 impresiones.', up: false },
  { key: 'ctr', label: 'CTR del link', fmt: 'pct', tip: 'Clics al link sobre impresiones.', up: true },
  { key: 'clic_landing', label: 'Clic → landing', fmt: 'pct', tip: 'Visitas a la landing (Meta) sobre clics al link.', up: true },
  { key: 'conversion', label: 'Conversión de la landing', fmt: 'pct', tip: 'Opt-ins de pauta sobre visitas a la landing que mide Meta.', up: true },
  { key: 'impressions', label: 'Impresiones', fmt: 'num', tip: 'Veces que se mostraron los anuncios.' },
  { key: 'reach', label: 'Alcance', fmt: 'num', tip: 'Personas distintas que vieron los anuncios.' },
  { key: 'frequency', label: 'Frecuencia', fmt: 'x', tip: 'Veces promedio que cada persona vio los anuncios.' },
  { key: 'clicks', label: 'Clics al link', fmt: 'num', tip: 'Clics en el link del anuncio.', up: true },
  { key: 'lpv', label: 'Visitas a la landing (Meta)', fmt: 'num', tip: 'Cargas de la landing que registra el píxel de Meta (landing_page_view).', up: true },
];

/** ¿Los datos de Meta son de una sola cuenta publicitaria (no de todas juntas)? */
const singleAccount = (meta: MetaState) => meta.kind === 'ok' && meta.data.cuenta !== 'todas' && (meta.data.cuentas?.length ?? 0) > 1;

/**
 * Una fila por día con todo junto: lo de la base + lo de Meta. Con una sola cuenta, los costos
 * (CPL, CPL calificado) usan los opt-ins de esa cuenta; con todas, los de pauta de la base.
 */
function dailyRows(m: AdsMetrics, meta: MetaState) {
  const md = meta.kind === 'ok' ? new Map(meta.data.por_dia.map((d) => [d.dia, d])) : null;
  const own = singleAccount(meta);
  return m.por_dia.map((d) => {
    const x = md?.get(d.dia);
    const der = x
      ? derive({ ...x, optins: own ? x.optins ?? 0 : d.optins_pauta ?? 0, calificados: own ? x.calificados ?? 0 : d.calificados_pauta ?? 0 })
      : null;
    const { optins: _o, calificados: _c, ...metaDay } = x ?? {};
    // Conversión sobre las visitas que mide Meta (la de la landing queda como «conversion_propia»).
    const calif = own ? x?.calificados ?? 0 : d.calificados_pauta ?? 0;
    const conv = x && x.lpv > 0 && der ? { conversion_landing: der.conversion, calificados_por_visita: (calif / x.lpv) * 100 } : {};
    return { ...d, conversion_propia: d.conversion_landing, ...metaDay, ...(der ?? {}), ...conv } as Record<string, unknown> & { dia: string };
  });
}

export function PautaSection({ m, meta }: { m: AdsMetrics; meta: MetaState }) {
  const rows = useMemo(() => dailyRows(m, meta), [m, meta]);
  const today = rows.find((r) => r.dia === m.hoy);
  const yest = rows.find((r) => r.dia === shift(m.hoy, -1));
  const defs = SUMMARY.filter((d) => SUMMARY_KEY.includes(d.key));
  const rest = SUMMARY.filter((d) => !SUMMARY_KEY.includes(d.key));
  const metaOk = meta.kind === 'ok' ? meta.data : null;
  const own = singleAccount(meta);
  const metaTotal = metaOk
    ? { ...metaOk.total, ...derive({ ...metaOk.total, optins: own ? metaOk.total.optins : m.resumen.optins_pauta ?? 0, calificados: own ? metaOk.total.calificados : m.resumen.calificados_pauta ?? 0 }) }
    : null;
  // Importes de Meta en la moneda de los datos (una cuenta en pesos se ve en pesos).
  const money = moneyFmt(metaOk);
  const META_DEFS = META_DEFS_USD.map((d) => ({ ...d, fmt: money(d.fmt) }));
  const chartDefs = [...SUMMARY, ...(metaOk ? META_DEFS : [])];
  const [metric, setMetric] = useState('optins_pauta');
  const chartDef = chartDefs.find((d) => d.key === metric) ?? SUMMARY[1];
  const cols = [...SUMMARY, ...(metaOk ? META_DEFS.filter((d) => ['spend', 'cpl', 'cpl_calificado', 'cpm', 'ctr', 'clicks', 'lpv'].includes(d.key)) : [])];

  // Conversión sobre las visitas que mide Meta; la de las visitas propias queda aparte.
  const lpvOk = metaTotal && metaOk && metaOk.total.lpv > 0;
  const resumen: Record<string, unknown> = {
    ...m.resumen,
    conversion_propia: m.resumen.conversion_landing,
    ...(lpvOk ? {
      conversion_landing: metaTotal.conversion,
      calificados_por_visita: ((own ? metaOk.total.calificados : m.resumen.calificados_pauta ?? 0) / metaOk.total.lpv) * 100,
    } : {}),
  };
  const val = (d: Def) => resumen[d.key];
  const metaVal = (d: Def) => (metaTotal as Record<string, unknown> | null)?.[d.key];
  const serie = (key: string) => rows.map((r) => (r[key] === null || r[key] === undefined ? null : Number(r[key])));
  const sumOf = (key: string) => serie(key).reduce<number>((s, v) => s + (v ?? 0), 0);
  // Tasas en medidores; cantidades en tarjetas con su serie diaria.
  const pcts = rest.filter((d) => d.fmt === 'pct');
  const counts = rest.filter((d) => d.fmt !== 'pct');
  const [compare, setCompare] = useState('');
  const cmpDef = chartDefs.find((d) => d.key === compare && d.key !== metric && d.fmt === chartDef.fmt) ?? null;
  const chartSeries = [
    { name: chartDef.label, values: serie(chartDef.key), color: CHART_COLORS[0] },
    ...(cmpDef ? [{ name: cmpDef.label, values: serie(cmpDef.key), color: CHART_COLORS[1] }] : []),
  ];
  const headValue = (d: Def) => (['num', 'usd', 'ars'].includes(d.fmt) ? fmt(sumOf(d.key), d.fmt) : fmt(val(d) ?? metaVal(d), d.fmt));

  return (
    <>
      <div className="mx__group">
        <span className="eyebrow mx__group-title">Resultados</span>
        <div className="vz-grid vz-grid--3">
          {defs.map((d, i) => (
            <DefCard key={d.key} def={d} value={val(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} series={serie(d.key)} color={CHART_COLORS[i % 3]} />
          ))}
        </div>
      </div>

      <HeadlineCard title="Día por día" tip={chartDef.tip}
        summary={`${chartDef.label}${cmpDef ? ` contra ${cmpDef.label}` : ''}, del ${fmtDate(m.desde)} al ${fmtDate(m.hasta)}.`}
        figures={[
          { label: chartDef.label, value: headValue(chartDef), color: CHART_COLORS[0], delta: pctChangeOf(today?.[chartDef.key], yest?.[chartDef.key]), up: chartDef.up },
          ...(cmpDef ? [{ label: cmpDef.label, value: headValue(cmpDef), color: CHART_COLORS[1], delta: pctChangeOf(today?.[cmpDef.key], yest?.[cmpDef.key]), up: cmpDef.up }] : []),
        ]}
        actions={(
          <>
            <select className="field field--select mx__select" value={metric} onChange={(e) => setMetric(e.target.value)} aria-label="Métrica del gráfico">
              {chartDefs.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
            <select className="field field--select mx__select" value={cmpDef ? compare : ''} onChange={(e) => setCompare(e.target.value)} aria-label="Comparar con">
              <option value="">Comparar con…</option>
              {chartDefs.filter((d) => d.key !== metric && d.fmt === chartDef.fmt).map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </>
        )}>
        <TimeChart keys={rows.map((r) => r.dia)} label={`${chartDef.label} por día`} area={!cmpDef} height={280} series={chartSeries} format={(v) => fmt(v, chartDef.fmt)} />
        <Details><DayTable rows={rows} cols={cols} /></Details>
      </HeadlineCard>

      {metaTotal && metaOk && (
        <div className="mx__group">
          <span className="eyebrow mx__group-title">Inversión en Meta</span>
          {own && <p className="muted mx__note">Cuenta {cuentaNombre(metaOk, metaOk.cuenta)}, en {metaOk.moneda}: gasto, CPL y CPL calificado con los opt-ins que vinieron de sus anuncios ({fmt(metaOk.total.optins, 'num')}). Los resultados de arriba son de todo el ciclo.</p>}
          <div className="vz-grid vz-grid--3">
            {META_DEFS.slice(0, 3).map((d, i) => (
              <DefCard key={d.key} def={d} value={metaVal(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} series={serie(d.key)} color={CHART_COLORS[(i + 1) % 3]} />
            ))}
          </div>
          <div className="vz-split">
            <section className="glass panel">
              <h3 className="panel__title">Cómo rinde el anuncio</h3>
              <div className="vz-gauges">
                {META_DEFS.filter((d) => d.fmt === 'pct').map((d, i) => <Gauge key={d.key} value={metaVal(d) as number | null} label={d.label} tip={d.tip} color={CHART_COLORS[i % 3]} max={d.key === 'clic_landing' ? 100 : scaleFor([metaVal(d) as number | null])} />)}
              </div>
            </section>
            <section className="glass panel">
              <h3 className="panel__title">Estado de los anuncios</h3>
              <StackBar rows={[
                { label: 'Activos', value: metaOk.estados.activos, color: 'var(--chart-3)' },
                { label: 'En revisión', value: metaOk.estados.en_revision, color: 'var(--chart-4)' },
                { label: 'Rechazados', value: metaOk.estados.rechazados, color: 'var(--p-critical-fill, #e5484d)' },
                { label: 'Con problemas', value: metaOk.estados.con_problemas, color: 'var(--chart-5)' },
              ]} />
            </section>
          </div>
          <div className="vz-grid vz-grid--sm">
            {META_DEFS.slice(3).filter((d) => d.fmt !== 'pct').map((d, i) => (
              <DefCard key={d.key} def={d} size="sm" value={metaVal(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} series={serie(d.key)} color={CHART_COLORS[i % 3]} />
            ))}
          </div>
        </div>
      )}

      <div className="mx__group">
        <span className="eyebrow mx__group-title">Tasas del período</span>
        <section className="glass panel" style={{ marginBottom: 16 }}>
          <div className="vz-gauges">
            {pcts.map((d, i) => <Gauge key={d.key} value={val(d) as number | null} label={d.label} tip={d.tip} color={CHART_COLORS[i % 3]} max={['conversion_landing', 'calificados_por_visita', 'conversion_propia'].includes(d.key) ? scaleFor([val(d) as number | null]) : 100} />)}
          </div>
        </section>
        <span className="eyebrow mx__group-title">Volumen</span>
        <div className="vz-grid vz-grid--sm">
          {counts.map((d, i) => (
            <DefCard key={d.key} def={d} size="sm" value={val(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} series={serie(d.key)} color={CHART_COLORS[i % 3]} />
          ))}
        </div>
      </div>
    </>
  );
}

const pctChangeOf = (a: unknown, b: unknown) => {
  const x = Number(a);
  const y = Number(b);
  return a === null || a === undefined || b === null || b === undefined || !Number.isFinite(x) || !Number.isFinite(y) || y === 0 ? null : ((x - y) / Math.abs(y)) * 100;
};

function DayTable({ rows, cols }: { rows: (Record<string, unknown> & { dia: string })[]; cols: Def[] }) {
  return (
    <div className="table-wrap mx__daytable">
      <table className="table table--num">
        <thead>
          <tr>
            <th>Día</th>
            {cols.map((c) => <th key={c.key}><WithTip tip={c.tip}>{c.label}</WithTip></th>)}
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.dia}>
              <td className="mx__day">{shortDate(r.dia)}</td>
              {cols.map((c) => <td key={c.key}>{fmt(r[c.key], c.fmt)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const shortDate = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  return `${WEEKDAY[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
};

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

// ---------- De dónde vienen ----------

export function SourcesSection({ m }: { m: AdsMetrics }) {
  const tips = {
    visitas: 'Visitas a la landing de esta fuente.',
    optins: 'Registros de esta fuente.',
    conv: 'Opt-ins sobre visitas de esta fuente.',
    cal: 'Registros de esta fuente que invierten 100 dólares por día o más.',
    grupo: 'Registros de esta fuente que entraron al grupo de WhatsApp.',
  };
  if (!m.fuentes.length) return <div className="state muted">Sin datos en el rango.</div>;
  const f = [...m.fuentes].sort((a, b) => b.visitas - a.visitas);
  return (
    <>
    <div className="vz-split">
      <section className="glass panel">
        <h3 className="panel__title"><WithTip tip={tips.visitas}>Visitas por fuente</WithTip></h3>
        <StackBar rows={f.map((x) => ({ label: x.fuente, value: x.visitas }))} />
        <h3 className="panel__title" style={{ marginTop: 20 }}><WithTip tip={tips.optins}>Opt-ins por fuente</WithTip></h3>
        <StackBar rows={f.map((x) => ({ label: x.fuente, value: x.optins }))} />
      </section>
      <section className="glass panel">
        <h3 className="panel__title"><WithTip tip={tips.conv}>Conversión por fuente</WithTip></h3>
        <div className="vz-gauges">
          {f.slice(0, 6).map((x, i, all) => <Gauge max={scaleFor(all.map((y) => (y.visitas ? (y.optins / y.visitas) * 100 : null)))} key={x.fuente} value={x.visitas ? (x.optins / x.visitas) * 100 : null} label={x.fuente} sub={`${x.optins} de ${x.visitas}`} color={CHART_COLORS[i % CHART_COLORS.length]} />)}
        </div>
      </section>
    </div>
    <section className="glass panel" style={{ marginBottom: 16 }}>
      <h3 className="panel__title">Opt-ins, calificados y grupo por fuente</h3>
      <BarsChart categories={f.map((x) => x.fuente)} series={[
        { name: 'Opt-ins', values: f.map((x) => x.optins) },
        { name: 'Calificados', values: f.map((x) => x.calificados) },
        { name: 'Entraron al grupo', values: f.map((x) => x.grupo) },
      ]} format={(v) => fmt(v, 'num')} label="Opt-ins, calificados y entradas al grupo por fuente" />
    </section>
    <Details>
    <div className="glass table-wrap">
      <table className="table table--num">
        <thead>
          <tr>
            <th>Fuente</th>
            <th><WithTip tip={tips.visitas}>Visitas</WithTip></th>
            <th><WithTip tip={tips.optins}>Opt-ins</WithTip></th>
            <th><WithTip tip={tips.conv}>Conversión</WithTip></th>
            <th><WithTip tip={tips.cal}>Calificados</WithTip></th>
            <th><WithTip tip={tips.grupo}>Entraron al grupo</WithTip></th>
          </tr>
        </thead>
        <tbody>
          {m.fuentes.map((f) => (
            <tr key={f.fuente}>
              <td>{f.fuente}</td>
              <td>{fmt(f.visitas, 'num')}</td>
              <td>{fmt(f.optins, 'num')}</td>
              <td>{fmt(f.visitas ? (f.optins / f.visitas) * 100 : null, 'pct')}</td>
              <td>{fmt(f.calificados, 'num')}</td>
              <td>{fmt(f.grupo, 'num')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </Details>
    </>
  );
}

// ---------- Qué respondieron ----------

export function AnswersSection({ m }: { m: AdsMetrics }) {
  const inv = [...m.respuestas_pauta.inversion].sort((a, b) => rank(a.opcion) - rank(b.opcion));
  const sub = (c: number) => <span className="muted"> · {c} califican</span>;
  const ahorro = [...(m.respuestas_pauta.ahorro ?? [])].sort((a, b) => rankAhorro(a.opcion) - rankAhorro(b.opcion));
  // Con avatar Lite no hay pregunta de inversión: se muestra solo el ahorro (y al revés en OS).
  const showInv = m.avatar !== 'lite' && inv.some((r) => r.opcion !== 'Sin dato');
  return (
    <div className="two-col two-col--top">
      {(showInv || !ahorro.length) && (
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Lo que respondieron los registros de pauta sobre su inversión diaria en Meta (landing OS). Califican: 100 dólares por día o más.">Inversión diaria en Meta</WithTip></h3>
          <BarRank rows={inv.filter((r) => !ahorro.length || r.opcion !== 'Sin dato').map((r) => ({ label: r.opcion, value: r.leads, sub: sub(r.califican) }))} />
        </section>
      )}
      {ahorro.length > 0 && (
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Lo que respondieron los registros de pauta de la landing Lite: cuánto tienen ahorrado para arrancar. Califican: USD 1.000 o más.">Ahorro para arrancar (Lite)</WithTip></h3>
          <BarRank rows={ahorro.map((r) => ({ label: r.opcion, value: r.leads, sub: sub(r.califican) }))} />
        </section>
      )}
      <section className="glass panel">
        <h3 className="panel__title"><WithTip tip="País según el prefijo del teléfono de los registros de pauta.">País</WithTip></h3>
        <BarRank rows={m.respuestas_pauta.paises.map((r) => ({ label: r.pais, value: r.leads, sub: sub(r.califican) }))} />
      </section>
    </div>
  );
}
const AHORRO_LEVELS = ['Más de USD 3.000', 'Entre USD 1.000 y 3.000', 'Entre USD 500 y 1.000', 'Menos de USD 500', 'No tengo ahorros'];
const rankAhorro = (o: string) => {
  const i = AHORRO_LEVELS.indexOf(o);
  return i === -1 ? 99 : i;
};
const rank = (o: string) => {
  const i = INVESTMENT_LEVELS.indexOf(o);
  return i === -1 ? 99 : i;
};

// ---------- Después del registro ----------

export function AfterSection({ m, team }: { m: AdsMetrics; team: ReactNode }) {
  const e = m.embudo;
  return (
    <>
      <HeadlineCard title="Conversión del equipo" tip="De los opt-ins del período, qué % llega a cada paso."
        figures={[{ label: 'Opt-ins → ventas', value: fmt(e.pasos?.optins ? ((e.pasos.ventas ?? 0) / e.pasos.optins) * 100 : null, 'pct') }]}>
        <DotSteps steps={FUNNEL_STEPS.map((d) => ({ label: d.label, tip: d.tip, value: e.pasos?.[d.key as keyof typeof e.pasos] ?? 0 }))} />
      </HeadlineCard>
      <div className="glass panel">
        <h3 className="panel__title"><WithTip tip="De los registros del período, cuántos avanzaron en cada paso del equipo de ventas.">Embudo del equipo</WithTip></h3>
        <FunnelSteps steps={FUNNEL_STEPS.map((d) => ({ key: d.key, name: d.label, value: e.pasos?.[d.key as keyof typeof e.pasos] ?? 0, label: <WithTip tip={d.tip}>{d.label}</WithTip> }))} />
      </div>
      <div className="two-col two-col--top">
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Dónde está cada lead según el tracker de la SDR (incluye los «No cuentan»).">Estado en el tracker</WithTip></h3>
          <BarRank rows={e.estados.map((r) => ({ label: r.estado, value: r.leads }))} />
          <p className="muted mx__note">
            <WithTip tip="Etapa del lead en la base (Nuevo o Próximo ciclo si la aplicación no pasó el filtro).">Stage</WithTip>:{' '}
            {e.stages.map((s) => `${s.stage} ${s.leads}`).join(' · ') || '—'}
          </p>
        </section>
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Cuántos intentos de contacto (dials) tiene cada lead.">Intentos de contacto</WithTip></h3>
          <BarRank rows={['0', '1', '2', '3', '4+'].map((k) => ({ label: k === '4+' ? '4 o más' : k, value: e.intentos.find((x) => x.intentos === k)?.leads ?? 0 }))} />
        </section>
      </div>
      <h3 className="section-title section-title--sm"><WithTip tip="Métricas de cada SDR y closer (mismo tablero que ven ellos).">Equipo de ventas</WithTip></h3>
      {team}
    </>
  );
}

// ---------- Ventas ----------

export function SalesSection({ m }: { m: AdsMetrics }) {
  const v = m.ventas;
  const P = v.por_programa;
  const vendido = P.reduce((a, p) => a + Number(p.vendido), 0);
  const cobrado = P.reduce((a, p) => a + Number(p.cobrado), 0);
  const ventas = P.reduce((a, p) => a + Number(p.ventas), 0);
  return (
    <>
      <div className="vz-grid">
        <MetricCard label="Ventas" tip="Ventas cerradas en el período." value={fmt(ventas, 'num')} caption={`${P.length} programa${P.length === 1 ? '' : 's'}`} />
        <MetricCard label="Vendido" tip="Monto total vendido (aunque se pague en cuotas)." value={fmt(vendido, 'usd')} caption={ventas ? `ticket ${fmt(vendido / ventas, 'usd')}` : undefined} />
        <MetricCard label="Cobrado" tip="Lo que ya se cobró de esas ventas." value={fmt(cobrado, 'usd')} caption={`falta cobrar ${fmt(Math.max(0, vendido - cobrado), 'usd')}`} />
        <MetricCard label="Cuotas vencidas" tip="Cuotas de ventas del lanzamiento que ya vencieron y no se cobraron." value={fmt(v.vencidas.monto, 'usd')} caption={`${v.vencidas.cuotas} cuota${v.vencidas.cuotas === 1 ? '' : 's'} · ${v.proximas_7_dias.cuotas} vencen en 7 días`} />
      </div>
      {P.length > 0 && (
        <div className="vz-split">
          <section className="glass panel">
            <h3 className="panel__title">Vendido y cobrado por programa</h3>
            <BarsChart categories={P.map((p) => p.programa)} series={[{ name: 'Vendido', values: P.map((p) => Number(p.vendido)) }, { name: 'Cobrado', values: P.map((p) => Number(p.cobrado)) }]} format={(x) => fmt(x, 'usd')} label="Vendido y cobrado por programa" />
          </section>
          <section className="glass panel">
            <h3 className="panel__title">Ventas por programa</h3>
            <StackBar rows={P.map((p) => ({ label: p.programa, value: Number(p.ventas) }))} />
            <div className="vz-gauges" style={{ marginTop: 16 }}>
              <Gauge value={vendido ? (cobrado / vendido) * 100 : null} label="Cobrado de lo vendido" sub={`${fmt(cobrado, 'usd')} de ${fmt(vendido, 'usd')}`} color="var(--chart-3)" />
            </div>
          </section>
        </div>
      )}
      <div className="glass table-wrap">
        <table className="table table--num">
          <thead>
            <tr>
              <th><WithTip tip="Programa u oferta que se vendió en la call.">Programa</WithTip></th>
              <th><WithTip tip="Ventas cerradas en el período.">Ventas</WithTip></th>
              <th><WithTip tip="Monto total vendido (aunque se pague en cuotas).">Vendido</WithTip></th>
              <th><WithTip tip="Lo que ya se cobró de esas ventas.">Cobrado</WithTip></th>
            </tr>
          </thead>
          <tbody>
            {v.por_programa.length === 0 && <tr><td colSpan={4} className="muted">Sin ventas en el período.</td></tr>}
            {v.por_programa.map((p) => (
              <tr key={p.programa}><td>{p.programa}</td><td>{fmt(p.ventas, 'num')}</td><td>{fmt(p.vendido, 'usd')}</td><td>{fmt(p.cobrado, 'usd')}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="two-col two-col--top">
        <Quotas title="Cuotas vencidas" tip="Cuotas de ventas del lanzamiento que ya vencieron y no se cobraron (a hoy, sin importar el rango)." q={v.vencidas} warn />
        <Quotas title="Vencen en los próximos 7 días" tip="Cuotas sin cobrar que vencen desde hoy hasta dentro de 7 días." q={v.proximas_7_dias} />
      </div>
    </>
  );
}

function Quotas({ title, tip, q, warn }: { title: string; tip: string; q: AdsMetrics['ventas']['vencidas']; warn?: boolean }) {
  return (
    <section className="glass panel">
      <div className="panel__head">
        <h3 className="panel__title"><WithTip tip={tip}>{title}</WithTip></h3>
        <span className={warn && q.cuotas ? 'text-warn' : 'muted'}>{q.cuotas} · {fmt(q.monto, 'usd')}</span>
      </div>
      {q.detalle.length > 0 && (
        <ul className="mini-list">
          {q.detalle.map((d, i) => (
            <li key={i}><div className="mini-list__item"><span>{d.nombre || '—'} <span className="muted">· {d.programa ?? '—'}</span></span><span>{fmt(d.monto, 'usd')} · {fmtDate(d.vence)}</span></div></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type { Summary };
