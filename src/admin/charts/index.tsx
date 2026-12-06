/**
 * Gráficos del panel admin, armados con bklit (src/components/charts: d3 + Motion).
 * Envuelven la API de bklit con la forma de datos del panel y los textos en español.
 * Los colores salen de las variables de src/admin/charts.css (modo claro y oscuro).
 */
import '../charts.css';
import { curveMonotoneX } from 'd3-shape';
import { AreaChart } from '@/components/charts/area-chart';
import { Area } from '@/components/charts/area';
import { BarChart } from '@/components/charts/bar-chart';
import { Bar } from '@/components/charts/bar';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { FunnelChart as BkFunnel } from '@/components/charts/funnel-chart';
import { Grid } from '@/components/charts/grid';
import { Line } from '@/components/charts/line';
import { LineChart } from '@/components/charts/line-chart';
import { RingChart } from '@/components/charts/ring-chart';
import { Ring } from '@/components/charts/ring';
import { RingCenter } from '@/components/charts/ring-center';
import { AreaSparkline } from '@/components/charts/sparkline';
import { ChartTooltip } from '@/components/charts/tooltip';
import { XAxis } from '@/components/charts/x-axis';

/** El gráfico ocupa todo el alto del contenedor (que fija `height`). */
const FILL = { width: '100%', height: '100%' } as const;

/** Paleta de series: naranja Genesis, azul, verde agua, amarillo y violeta. */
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

/**
 * Líneas (o áreas) a lo largo del tiempo, con crosshair, tooltip animado y entrada animada.
 * `keys` son fechas "YYYY-MM-DD" o meses "YYYY-MM".
 */
export function TimeChart({ keys, series, format, height = 240, area = false, label, keyLabel }: {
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
}) {
  const fmtKey = keyLabel ?? (keys[0]?.length === 7 ? monthLabel : dayLabel);
  const data = keys.map((k, i) => {
    const row: Record<string, unknown> = { date: toDate(k.length === 7 ? `${k}-01` : k) };
    series.forEach((s, j) => { row[`s${j}`] = s.values[i]; });
    return row;
  });
  const labels = keys.map(fmtKey);
  const rows = (point: Record<string, unknown>) =>
    series.map((s, j) => ({ color: s.color ?? CHART_COLORS[j % CHART_COLORS.length], label: s.name, value: format((point[`s${j}`] as number | null) ?? null) }));
  const Chart = area ? AreaChart : LineChart;

  if (!keys.length) return <p className="muted">Sin datos para graficar.</p>;
  return (
    <div className="gchart" style={{ height }} role="img" aria-label={label}>
      <Chart data={data} margin={{ top: 16, right: 16, bottom: 32, left: 16 }} animationDuration={900} aspectRatio="auto" style={FILL}>
        <Grid horizontal />
        {series.map((s, j) =>
          area ? (
            <Area key={s.name} dataKey={`s${j}`} stroke={s.color ?? CHART_COLORS[j % CHART_COLORS.length]} fill={s.color ?? CHART_COLORS[j % CHART_COLORS.length]} fillOpacity={0.28} strokeWidth={2} curve={curveMonotoneX} />
          ) : (
            <Line key={s.name} dataKey={`s${j}`} stroke={s.color ?? CHART_COLORS[j % CHART_COLORS.length]} strokeWidth={2} curve={curveMonotoneX} />
          ),
        )}
        <XAxis labels={labels} numTicks={Math.min(6, keys.length)} />
        <ChartTooltip rows={rows} dateLabels={labels} />
      </Chart>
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
  if (!categories.length) return <p className="muted">Sin datos para graficar.</p>;
  return (
    <div className="gchart" style={{ height }} role="img" aria-label={label}>
      <BarChart data={data} xDataKey="cat" margin={{ top: 16, right: 8, bottom: 32, left: 8 }} aspectRatio="auto" className="gchart__fill">
        <Grid horizontal />
        {series.map((s, j) => (
          <Bar key={s.name} dataKey={`s${j}`} fill={s.color ?? CHART_COLORS[j % CHART_COLORS.length]} lineCap="round" />
        ))}
        <BarXAxis />
        <ChartTooltip rows={rows} showDatePill={false} />
      </BarChart>
    </div>
  );
}

/** Embudo animado: cada etapa con su valor y el % sobre la primera. */
export function FunnelGraph({ steps, format = (v) => v.toLocaleString('es-AR'), height = 200 }: {
  steps: { label: string; value: number }[];
  format?: (v: number) => string;
  height?: number;
}) {
  if (!steps.length || !steps[0].value) return null;
  return (
    <div className="gchart gchart--funnel" style={{ height }}>
      <BkFunnel
        data={steps.map((s) => ({ label: s.label, value: s.value, displayValue: format(s.value) }))}
        color="var(--chart-1)"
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
  if (!items.length) return null;
  const data = items.map((it, i) => ({ label: it.label, value: it.value, maxValue: Math.max(1, it.max), color: it.color ?? CHART_COLORS[i % CHART_COLORS.length] }));
  return (
    <div className="gchart gchart--ring">
      <RingChart data={data} size={size} strokeWidth={12} ringGap={6}>
        {data.map((d, i) => <Ring key={d.label} index={i} />)}
        <RingCenter defaultLabel={centerLabel} />
      </RingChart>
      <ul className="gchart__legend">
        {data.map((d) => (
          <li key={d.label}>
            <i style={{ background: d.color }} />
            <span>{d.label}</span>
            <strong>{d.value.toLocaleString('es-AR')}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mini gráfico de tendencia para las tarjetas de KPI. */
export function Spark({ values, color = 'var(--chart-1)', height = 36 }: { values: number[]; color?: string; height?: number }) {
  if (values.length < 2) return null;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <div className="gchart gchart--spark">
      <AreaSparkline data={data} dataKey="v" height={height} color={color} />
    </div>
  );
}
