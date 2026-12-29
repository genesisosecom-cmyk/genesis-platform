/**
 * Los gráficos de barras del admin: trama de rayas finas con el borde de arriba encendido.
 * Las barras horizontales (reparto, avance, metas) llevan la misma trama por CSS, en charts.css.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bar } from '@/components/charts/bar';
import { BarChart } from '@/components/charts/bar-chart';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { useChartHover, useChartStable, useYScale } from '@/components/charts/chart-context';
import { Grid } from '@/components/charts/grid';
import { ChartTooltip } from '@/components/charts/tooltip';
import type { AuraSerie } from './aura';

/** Ancho cómodo de cada barra y separación dentro del grupo. */
const ANCHO = 34;
const JUNTA = 5;
const MARGEN = { top: 18, right: 8, bottom: 32, left: 8 };

function useAncho() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const o = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Dónde cae cada barra: la misma cuenta que hace <Bar>. */
function usePuestos(series: AuraSerie[]) {
  const { data, barScale, bandWidth, barXAccessor, innerHeight } = useChartStable();
  const y = useYScale();
  const cero = y(0) ?? innerHeight;
  if (!barScale || !bandWidth || !barXAccessor) return { cero, w: 0, puestos: [] };
  const w = (bandWidth - JUNTA * (series.length - 1)) / series.length;
  return {
    cero, w,
    puestos: data.flatMap((d, i) => series.map((s, j) => {
      const v = d[s.key];
      const top = typeof v === 'number' && v > 0 ? y(v) ?? cero : cero;
      return { i, s, x: (barScale(barXAccessor(d)) ?? 0) + j * (w + JUNTA), top, alto: cero - top };
    })),
  };
}
const useApagada = () => { const { hoveredBarIndex = null } = useChartHover(); return (i: number) => (hoveredBarIndex !== null && hoveredBarIndex !== i ? 0.25 : 1); };

/** Lo que va detrás de las barras: las tramas y el resplandor. */
function Fondo({ id, series }: { id: string; series: AuraSerie[] }) {
  const { w, puestos } = usePuestos(series);
  const op = useApagada();
  return (
    <g pointerEvents="none" aria-hidden="true">
      <defs>
        {series.map((s, j) => (
          <pattern key={s.key} id={`${id}-t${j}`} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={s.color} className="barras-t__fondo" /><rect width="2" height="6" fill={s.color} className="barras-t__raya" />
          </pattern>
        ))}
      </defs>
      <g className="aura-halo aura-halo--barras">
        {puestos.filter((p) => p.alto > 0).map((p) => (
          <g key={`${p.s.key}-${p.i}`} opacity={op(p.i)} fill={p.s.color}>
            {[[10, 0.04], [6.5, 0.05], [3, 0.07]].map(([n, o]) => { const e = Math.min(n, w * (n / 9)); return <rect key={n} x={p.x - e} y={p.top - e} width={w + e * 2} height={p.alto + e} rx={3 + e} fillOpacity={o} />; })}
          </g>
        ))}
      </g>
    </g>
  );
}

/** Lo que va arriba: el borde encendido de cada barra, que marca el valor. */
function Remate({ series }: { series: AuraSerie[] }) {
  const { cero, w, puestos } = usePuestos(series);
  const op = useApagada();
  return (
    <g pointerEvents="none" aria-hidden="true" className="aura-puntas">
      {puestos.filter((p) => p.alto > 0).map((p) => (
        <g key={`${p.s.key}-${p.i}`} opacity={op(p.i)} style={{ color: p.s.color, '--c': p.s.color } as CSSProperties}>
          <rect x={p.x + 0.5} y={p.top + 0.5} width={Math.max(0, w - 1)} height={Math.max(0, cero - p.top - 0.5)} rx={Math.min(4, w / 3)} className="barras-t__borde" />
          <rect x={p.x} y={p.top} width={w} height={Math.min(3, p.alto)} rx="1.5" className="barras-t__tapa" />
        </g>
      ))}
    </g>
  );
}

/** Barras verticales del admin. */
export function BarrasAdmin({ id, data, series, rows, height, label }: {
  id: string;
  data: Record<string, unknown>[];
  series: AuraSerie[];
  rows: (point: Record<string, unknown>) => { color: string; label: string; value: string }[];
  height: number;
  label: string;
}) {
  const [ref, w] = useAncho();
  const n = series.length;
  const util = Math.max(0, w - MARGEN.left - MARGEN.right);
  // Todas las barras del admin tienen el mismo ancho; solo se afinan cuando no entran.
  const grupo = ANCHO * n + JUNTA * (n - 1);
  let aire = 0.24;
  for (let k = 0; k < 4; k++) aire = Math.min(0.95, Math.max(0.24, 1 - grupo / (util / (data.length + aire) || 1)));
  const banda = (util / (data.length + aire)) * (1 - aire);
  const cada = Math.max(0, (banda - JUNTA * (n - 1)) / n);
  return (
    <div ref={ref} className="gchart gchart--luz" style={{ height }} role="img" aria-label={label}>
      {w > 0 && (
        <BarChart data={data} barGap={aire} xDataKey="cat" margin={MARGEN} aspectRatio="auto" className="gchart__fill">
          <Grid horizontal strokeDasharray="0" />
          <Fondo id={id} series={series} />
          {series.map((s, j) => <Bar key={s.key} dataKey={s.key} stroke={s.color} fill={`url(#${id}-t${j})`} lineCap={Math.min(4, cada / 3)} groupGap={JUNTA} fadedOpacity={0.25} />)}
          <Remate series={series} />
          <BarXAxis maxLabels={{ base: 5, sm: 12 }} />
          <ChartTooltip rows={rows} showDatePill={false} />
        </BarChart>
      )}
    </div>
  );
}
