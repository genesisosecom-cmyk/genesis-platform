/**
 * Gráficos del admin. En el admin los dibuja src/admin/graficos (brasa adentro de vidrio).
 * La app del alumno usa TimeChart y BarRank de acá sin ese estilo: ahí los dibuja bklit
 * (src/components/charts: d3 + Motion). Los colores salen de las variables de src/admin/charts.css.
 */
import '../charts.css';
import type { CSSProperties, ReactNode } from 'react';
import { curveMonotoneX } from 'd3-shape';
import { AreaChart } from '@/components/charts/area-chart';
import { Area } from '@/components/charts/area';
import { useChart } from '@/components/charts/chart-context';
import { Legend, LegendItem, LegendProgress, useLegendItem } from '@/components/charts/legend';
import { Grid } from '@/components/charts/grid';
import { Line } from '@/components/charts/line';
import { LineChart } from '@/components/charts/line-chart';
import { ChartTooltip } from '@/components/charts/tooltip';
import { XAxis } from '@/components/charts/x-axis';
import { anillos, barras, embudo, tiempo } from '../graficos/dibujos';
import { Lienzo } from '../graficos/Lienzo';
import { conAura, Sparkline } from './aura';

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

const colorDe = (s: TimeSeries, j: number) => s.color ?? CHART_COLORS[j % CHART_COLORS.length];
/** Las series como las espera src/admin/graficos: con su color y los números de verdad (la base a veces los manda como texto). */
const paraDibujar = (series: TimeSeries[]) => series.map((s, j) => ({
  name: s.name,
  c: colorDe(s, j),
  values: s.values.map((v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))),
}));

/** Referencias de color, cuando hay más de una serie. */
function Referencias({ series }: { series: TimeSeries[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="gchart__keys">
      {series.map((s, j) => <li key={s.name}><i style={{ background: colorDe(s, j) }} />{s.name}</li>)}
    </ul>
  );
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
  const rows = (point: Record<string, unknown>) => {
    const i = data.indexOf(point);
    const events = markers.filter((m) => m.i === i).flatMap((m) => m.label.split('\n'))
      .map((t) => ({ color: 'var(--chart-5)', label: `◆ ${t}`, value: '' }));
    return [
      ...series.map((s, j) => ({ color: colorDe(s, j), label: s.name, value: format((point[`s${j}`] as number | null) ?? null) })),
      ...events,
    ];
  };
  const Chart = area ? AreaChart : LineChart;

  if (!keys.length) return <p className="muted">Sin datos para graficar.</p>;
  return (
    <div className="gchart__wrap">
      <Referencias series={series} />
      {conAura() ? (
        <Lienzo className="gchart" style={{ minHeight: height }} dibujar={tiempo} datos={{ rotulos: labels, series: paraDibujar(series), format, alto: height, label, marcas: markers }} />
      ) : (
        <div className="gchart" style={{ height }} role="img" aria-label={label}>
          <Chart data={data} margin={{ top: 16, right: 16, bottom: 32, left: 16 }} animationDuration={900} aspectRatio="auto" style={FILL}>
            <Grid horizontal />
            {series.map((s, j) =>
              area ? (
                <Area key={s.name} dataKey={`s${j}`} stroke={colorDe(s, j)} fill={colorDe(s, j)} fillOpacity={0.28} strokeWidth={2} curve={curveMonotoneX} />
              ) : (
                <Line key={s.name} dataKey={`s${j}`} stroke={colorDe(s, j)} strokeWidth={2} curve={curveMonotoneX} fadeEdges />
              ),
            )}
            {markers.length > 0 && <Markers markers={markers} />}
            <XAxis labels={labels} numTicks={Math.min(6, keys.length)} />
            <ChartTooltip rows={rows} dateLabels={labels} showDatePill />
          </Chart>
        </div>
      )}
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
  if (!categories.length) return <p className="muted">Sin datos para graficar.</p>;
  return (
    <div className="gchart__wrap">
      <Referencias series={series} />
      <Lienzo className="gchart" style={{ minHeight: height }} dibujar={barras} datos={{ categorias: categories, series: paraDibujar(series), format, alto: height, label }} />
    </div>
  );
}

/** Embudo: cien hilos, cada uno el 1% de la primera etapa. En el celular, con más de 3 etapas, baja en vez de ir de costado. */
export function FunnelGraph({ steps, format = (v) => v.toLocaleString('es-AR') }: {
  steps: { label: string; value: number }[];
  format?: (v: number) => string;
}) {
  if (!steps.length || !steps[0].value) return null;
  return <Lienzo className="gchart" dibujar={embudo} datos={{ pasos: steps.map((s) => ({ label: s.label, value: Number(s.value) })), format: (v: number | null) => format(v ?? 0) }} />;
}

/** Anillos de progreso: cada uno, su valor sobre un máximo. Con el total en el centro. */
export function Rings({ items, centerLabel, size = 200 }: {
  items: { label: string; value: number; max: number; color?: string }[];
  centerLabel: string;
  size?: number;
}) {
  if (!items.length) return null;
  const data = items.map((it, i) => ({ label: it.label, value: Number(it.value), max: Math.max(1, it.max), c: it.color ?? CHART_COLORS[i % CHART_COLORS.length] }));
  return (
    <div className="gchart gchart--ring">
      <Lienzo style={{ width: size, height: size, flex: 'none' }} dibujar={anillos} datos={{ items: data, centro: centerLabel, lado: size }} />
      <ul className="gchart__legend">
        {data.map((d) => (
          <li key={d.label}>
            <i style={{ background: d.c, color: d.c }} />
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
 * Embudo completo: el gráfico (cada etapa sobre la primera) y, abajo, cuánto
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
