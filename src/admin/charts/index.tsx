/**
 * Gráficos del panel admin, armados con bklit (src/components/charts: d3 + Motion).
 * Envuelven la API de bklit con la forma de datos del panel y los textos en español.
 * Los colores salen de las variables de src/admin/charts.css (modo claro y oscuro).
 */
import '../charts.css';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { curveMonotoneX } from 'd3-shape';
import { AreaChart } from '@/components/charts/area-chart';
import { Area } from '@/components/charts/area';
import { BarChart } from '@/components/charts/bar-chart';
import { Bar } from '@/components/charts/bar';
import { useChart } from '@/components/charts/chart-context';
import { Legend, LegendItem, LegendProgress, useLegendItem } from '@/components/charts/legend';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { FunnelChart as BkFunnel } from '@/components/charts/funnel-chart';
import { Grid } from '@/components/charts/grid';
import { Line } from '@/components/charts/line';
import { LineChart } from '@/components/charts/line-chart';
import { RingChart } from '@/components/charts/ring-chart';
import { Ring } from '@/components/charts/ring';
import { RingCenter } from '@/components/charts/ring-center';
import { ChartTooltip } from '@/components/charts/tooltip';
import { XAxis } from '@/components/charts/x-axis';
import { AuraBarras, AuraDefs, AuraEmbudo, AuraLineas, AuraPuntas, conAura, Sparkline, useAngosto } from './aura';

export { Sparkline };

/** El gráfico ocupa todo el alto del contenedor (que fija `height`). */
const FILL = { width: '100%', height: '100%' } as const;

/** Paleta de series: naranja Genesis, hueso (tinta en modo claro), violeta, celeste y dorado. Una sola serie va siempre en naranja. */
export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "2026-12-05" → Date local (sin corrimiento por zona horaria). */
const toDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const dayLabel = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
};
export const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
};

export interface TimeSeries {
  name: string;
  values: (number | null)[];
  color?: string;
}

/** Marca vertical en una posición del eje X (cambios en la página, eventos…). */
export interface ChartMarker {
  i: number;
  label: string;
}

/** Líneas verticales punteadas con un rombo arriba, dibujadas dentro del gráfico de bklit. */
function Markers({ markers }: { markers: ChartMarker[] }) {
  const { data, xScale, xAccessor, innerHeight } = useChart();
  return (
    <g className="gchart__markers" aria-hidden="true">
      {markers.map((m) => {
        const row = data[m.i];
        if (!row) return null;
        const x = xScale(xAccessor(row));
        return (
          <g key={`${m.i}-${m.label}`}>
            <line x1={x} x2={x} y1={0} y2={innerHeight} />
            <path d={`M${x} -1 l4 4 l-4 4 l-4 -4 z`} />
            <title>{m.label}</title>
          </g>
        );
      })}
    </g>
  );
}

/**
 * Líneas (o áreas) a lo largo del tiempo, con crosshair, tooltip animado y entrada animada.
 * `keys` son fechas "YYYY-MM-DD" o meses "YYYY-MM". Con `byIndex`, cualquier clave (horas,
 * % del video…): los puntos quedan equiespaciados y `keyLabel` dice cómo se escriben.
 */
export function TimeChart({ keys, series, format, height = 240, area = false, label, keyLabel, byIndex = false, markers = [] }: {
  keys: string[];
  series: TimeSeries[];
  format: (v: number | null) => string;
  height?: number;
  /** Rellena debajo de la línea (una sola serie se lee mejor como área). */
  area?: boolean;
  /** Descripción para lectores de pantalla. */
  label: string;
  /** Cómo se escribe cada clave en el eje y el tooltip. */
  keyLabel?: (k: string) => string;
  /** Las claves no son fechas: se ubican por posición. */
  byIndex?: boolean;
  /** Marcas verticales; el tooltip del punto las lista. */
  markers?: ChartMarker[];
}) {
  const fmtKey = keyLabel ?? (keys[0]?.length === 7 ? monthLabel : dayLabel);
  const data = keys.map((k, i) => {
    const row: Record<string, unknown> = { date: byIndex ? new Date(2000, 0, 1 + i) : toDate(k.length === 7 ? `${k}-01` : k) };
    series.forEach((s, j) => { row[`s${j}`] = s.values[i]; });
    return row;
  });
  const labels = keys.map(fmtKey);
  const colorOf = (s: TimeSeries, j: number) => s.color ?? CHART_COLORS[j % CHART_COLORS.length];
  const rows = (point: Record<string, unknown>) => {
    const i = data.indexOf(point);
    const events = markers.filter((m) => m.i === i).flatMap((m) => m.label.split('\n'))
      .map((t) => ({ color: 'var(--chart-5)', label: `◆ ${t}`, value: '' }));
    return [
      ...series.map((s, j) => ({ color: colorOf(s, j), label: s.name, value: format((point[`s${j}`] as number | null) ?? null) })),
      ...events,
    ];
  };
  const Chart = area ? AreaChart : LineChart;
  const aura = conAura();
  const luces = series.map((s, j) => ({ key: `s${j}`, color: colorOf(s, j) }));

  if (!keys.length) return <p className="muted">Sin datos para graficar.</p>;
  return (
    <div className="gchart__wrap">
      {series.length > 1 && (
        <ul className="gchart__keys">
          {series.map((s, j) => <li key={s.name}><i style={{ background: colorOf(s, j) }} />{s.name}</li>)}
        </ul>
      )}
      <div className="gchart gchart--luz" style={{ height }} role="img" aria-label={label}>
        <Chart data={data} margin={{ top: 16, right: 16, bottom: 32, left: 16 }} animationDuration={900} aspectRatio="auto" style={FILL}>
          <Grid horizontal strokeDasharray={aura ? '0' : undefined} />
          {aura && <AuraLineas series={luces} />}
          {series.map((s, j) =>
            area ? (
              <Area key={s.name} dataKey={`s${j}`} stroke={colorOf(s, j)} fill={colorOf(s, j)} fillOpacity={aura ? 0.42 : 0.28} strokeWidth={2} curve={curveMonotoneX} />
            ) : (
              <Line key={s.name} dataKey={`s${j}`} stroke={colorOf(s, j)} strokeWidth={2} curve={curveMonotoneX} fadeEdges={!aura} />
            ),
          )}
          {markers.length > 0 && <Markers markers={markers} />}
          {aura && <AuraPuntas series={luces} />}
          <XAxis labels={labels} numTicks={Math.min(6, keys.length)} />
          <ChartTooltip rows={rows} dateLabels={labels} titleFromLabels={aura} showDatePill={!aura} />
        </Chart>
      </div>
    </div>
  );
}

/** Barras agrupadas por categoría (por ejemplo, mes). */
export function BarsChart({ categories, series, format, height = 240, label }: {
  categories: string[];
  series: TimeSeries[];
  format: (v: number | null) => string;
  height?: number;
  label: string;
}) {
  const data = categories.map((c, i) => {
    const row: Record<string, unknown> = { cat: c };
    series.forEach((s, j) => { row[`s${j}`] = s.values[i] ?? 0; });
    return row;
  });
  const rows = (point: Record<string, unknown>) =>
    series.map((s, j) => ({ color: s.color ?? CHART_COLORS[j % CHART_COLORS.length], label: s.name, value: format((point[`s${j}`] as number) ?? 0) }));
  const id = useId().replace(/:/g, '');
  if (!categories.length) return <p className="muted">Sin datos para graficar.</p>;
  const aura = conAura();
  const luces = series.map((s, j) => ({ key: `s${j}`, color: s.color ?? CHART_COLORS[j % CHART_COLORS.length] }));
  // Con pocas categorías las barras quedan finas y con aire, en vez de llenar todo el ancho.
  const base = categories.length <= 2 ? 0.72 : categories.length <= 4 ? 0.56 : categories.length <= 7 ? 0.4 : 0.24;
  const aire = aura ? Math.max(0.24, base - (series.length - 1) * 0.09) : 0.2;
  return (
    <div className="gchart__wrap">
    {series.length > 1 && (
      <ul className="gchart__keys">
        {series.map((s, j) => <li key={s.name}><i style={{ background: s.color ?? CHART_COLORS[j % CHART_COLORS.length] }} />{s.name}</li>)}
      </ul>
    )}
    {aura && <AuraDefs id={id} colors={luces.map((s) => s.color)} />}
    <div className="gchart gchart--luz" style={{ height }} role="img" aria-label={label}>
      <BarChart data={data} barGap={aire} xDataKey="cat" margin={{ top: 16, right: 8, bottom: 32, left: 8 }} aspectRatio="auto" className="gchart__fill">
        <Grid horizontal strokeDasharray={aura ? '0' : undefined} />
        {aura && <AuraBarras series={luces} />}
        {series.map((s, j) => (
          <Bar key={s.name} dataKey={`s${j}`} fill={aura ? `url(#${id}-${j})` : luces[j].color} lineCap="round" />
        ))}
        <BarXAxis maxLabels={{ base: 5, sm: 12 }} />
        <ChartTooltip rows={rows} showDatePill={false} />
      </BarChart>
    </div>
    </div>
  );
}

/** Embudo animado: cada etapa con su valor y el % sobre la primera. */
export function FunnelGraph({ steps, format = (v) => v.toLocaleString('es-AR'), height = 200 }: {
  steps: { label: string; value: number }[];
  format?: (v: number) => string;
  height?: number;
}) {
  const id = useId().replace(/:/g, '');
  const angosto = useAngosto();
  if (!steps.length || !steps[0].value) return null;
  const aura = conAura();
  // En el celular, con muchos pasos los nombres se pisan: el embudo baja en vez de ir de costado.
  const baja = aura && angosto && steps.length > 4;
  return (
    <div className={`gchart gchart--funnel${baja ? ' gchart--baja' : ''}`} style={{ height: baja ? steps.length * 58 : height }}>
      {aura && <AuraEmbudo id={id} n={steps.length} baja={baja} />}
      <BkFunnel
        data={steps.map((s, i) => ({ label: s.label, value: s.value, displayValue: format(s.value), color: aura ? `url(#${id}-${i})` : undefined }))}
        color="var(--chart-1)"
        orientation={baja ? 'vertical' : 'horizontal'}
        layers={aura ? 4 : 3}
        formatValue={format}
        formatPercentage={(p) => `${p.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`}
        showPercentage
        showValues
        showLabels
        edges="curved"
        style={{ height: '100%', width: '100%' }}
      />
    </div>
  );
}

/** Anillos de progreso: cada uno, su valor sobre un máximo. Con el total en el centro. */
export function Rings({ items, centerLabel, size = 200 }: {
  items: { label: string; value: number; max: number; color?: string }[];
  centerLabel: string;
  size?: number;
}) {
  const id = useId().replace(/:/g, '');
  if (!items.length) return null;
  const aura = conAura();
  const data = items.map((it, i) => ({ label: it.label, value: it.value, maxValue: Math.max(1, it.max), color: it.color ?? CHART_COLORS[i % CHART_COLORS.length] }));
  return (
    <div className="gchart gchart--ring">
      {aura && <AuraDefs id={id} colors={data.map((d) => d.color)} anillo />}
      <RingChart data={data} size={size} strokeWidth={12} ringGap={6}>
        {data.map((d, i) => <Ring key={d.label} index={i} color={aura ? `url(#${id}-${i})` : undefined} />)}
        <RingCenter defaultLabel={centerLabel} locales="es-AR" />
      </RingChart>
      <ul className="gchart__legend">
        {data.map((d) => (
          <li key={d.label}>
            <i style={{ background: d.color, color: d.color }} />
            <span>{d.label}</span>
            <strong>{d.value.toLocaleString('es-AR')}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Reparto de una cantidad (inversión, país, estado…): barras de progreso animadas, ordenadas como vienen. */
export function BarRank({ rows, total, max: tope, color = 'var(--chart-1)' }: {
  rows: { label: string; value: number; sub?: ReactNode }[];
  total?: number;
  /** Con cuánto se llena la barra. Sin esto, con la fila más grande. */
  max?: number;
  color?: string;
}) {
  if (!rows.length) return <p className="muted">Sin datos en el rango.</p>;
  const max = Math.max(1, tope ?? 0, ...rows.map((r) => r.value));
  const sum = total ?? rows.reduce((a, r) => a + r.value, 0);
  const items = rows.map((r) => ({ label: r.label, value: r.value, maxValue: max, color }));
  const subs = rows.map((r) => r.sub);
  return (
    <div style={{ '--c': color } as CSSProperties}>
    <Legend items={items} className="gchart__rank">
      <LegendItem className="gchart__rank-item">
        <RankRow subs={subs} sum={sum} />
        <LegendProgress height="h-2" />
      </LegendItem>
    </Legend>
    </div>
  );
}

function RankRow({ subs, sum }: { subs: ReactNode[]; sum: number }) {
  const { item, index } = useLegendItem();
  return (
    <div className="gchart__rank-row">
      <span className="gchart__rank-label">{item.label}</span>
      <span className="gchart__rank-value">
        <strong>{item.value.toLocaleString('es-AR')}</strong>
        {sum > 0 && <span className="muted"> · {Math.round((item.value / sum) * 100)}%</span>}
        {subs[index]}
      </span>
    </div>
  );
}

/**
 * Embudo completo: el gráfico de bklit (cada etapa sobre la primera) y, abajo, cuánto
 * pasa de un paso al otro. `of` compara contra otro paso en vez del anterior.
 */
export function FunnelSteps({ steps }: {
  steps: { key: string; name: string; label?: ReactNode; value: number | null; of?: string; ofLabel?: string }[];
}) {
  return (
    <>
      <FunnelGraph steps={steps.filter((s) => s.value !== null).map((s) => ({ label: s.name, value: s.value as number }))} />
      <ol className="gfunnel__steps">
        {steps.map((s, i) => {
          const base = s.of ? steps.find((x) => x.key === s.of) : i > 0 ? steps[i - 1] : null;
          const prev = base ? base.value : null;
          const pct = s.value !== null && prev ? Math.round((s.value / prev) * 1000) / 10 : null;
          return (
            <li key={s.key}>
              <span className="gfunnel__label">{s.label ?? s.name}</span>
              <strong>{s.value === null ? '—' : s.value.toLocaleString('es-AR')}</strong>
              {i > 0 && <span className="muted">{pct === null ? '—' : `${pct.toLocaleString('es-AR')}%`} {s.of ? `de ${s.ofLabel ?? s.of}` : 'del paso anterior'}</span>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Mini gráfico de tendencia para las tarjetas de KPI. */
export function Spark({ values, height = 40 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  return <div className="gchart gchart--spark"><Sparkline values={values} height={height} /></div>;
}
