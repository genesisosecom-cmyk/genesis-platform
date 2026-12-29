/**
 * Los gráficos de barras del admin, en tres estilos: bloques, trama y brasas.
 * El que se usa es ESTILO_BARRAS; el contexto permite mostrar los tres lado a lado para elegir.
 * Las barras horizontales (reparto, avance, metas) siguen el mismo estilo por CSS: [data-barras] en charts.css.
 */
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bar } from '@/components/charts/bar';
import { BarChart } from '@/components/charts/bar-chart';
import { BarLollipop } from '@/components/charts/bar-lollipop';
import { BarXAxis } from '@/components/charts/bar-x-axis';
import { useChartHover, useChartStable, useYScale } from '@/components/charts/chart-context';
import { Grid } from '@/components/charts/grid';
import { ChartTooltip } from '@/components/charts/tooltip';
import type { AuraSerie } from './aura';

export type EstiloBarras = 'bloques' | 'trama' | 'brasas';
export const ESTILO_BARRAS: EstiloBarras = 'bloques';
export const EstiloBarrasCtx = createContext<EstiloBarras>(ESTILO_BARRAS);

/** Ancho cómodo de cada barra y separación dentro del grupo, por estilo. */
const MEDIDA: Record<EstiloBarras, { ancho: number; junta: number }> = {
  bloques: { ancho: 30, junta: 5 },
  trama: { ancho: 34, junta: 5 },
  brasas: { ancho: 26, junta: 2 },
};
const MARGEN = { top: 18, right: 8, bottom: 32, left: 8 };
/** Alto de cada bloque y del hueco que lo separa. */
const BLOQUE = 5.5;
const HUECO = 2.5;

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
function usePuestos(series: AuraSerie[], junta: number) {
  const { data, barScale, bandWidth, barXAccessor, innerHeight } = useChartStable();
  const y = useYScale();
  const cero = y(0) ?? innerHeight;
  if (!barScale || !bandWidth || !barXAccessor) return { cero, w: 0, puestos: [] };
  const w = (bandWidth - junta * (series.length - 1)) / series.length;
  return {
    cero, w,
    puestos: data.flatMap((d, i) => series.map((s, j) => {
      const v = d[s.key];
      const top = typeof v === 'number' && v > 0 ? y(v) ?? cero : cero;
      return { i, s, x: (barScale(barXAccessor(d)) ?? 0) + j * (w + junta), top, alto: cero - top };
    })),
  };
}
const useApagada = () => { const { hoveredBarIndex = null } = useChartHover(); return (i: number) => (hoveredBarIndex !== null && hoveredBarIndex !== i ? 0.25 : 1); };

/** Lo que va detrás de las barras: degradados, tramas, columnas apagadas y resplandor. */
function Fondo({ id, series, estilo, junta }: { id: string; series: AuraSerie[]; estilo: EstiloBarras; junta: number }) {
  const { cero, w, puestos } = usePuestos(series, junta);
  const op = useApagada();
  const paso = BLOQUE + HUECO;
  return (
    <g pointerEvents="none" aria-hidden="true">
      <defs>
        {series.map((s, j) => (
          <linearGradient key={s.key} id={`${id}-b${j}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={cero} style={{ '--c': s.color } as CSSProperties}>
            <stop offset="0" className="aura-luz" /><stop offset="0.4" className="aura-color" /><stop offset="1" className="barras-pie" />
          </linearGradient>
        ))}
        {estilo === 'bloques' && (
          <>
            <pattern id={`${id}-p`} patternUnits="userSpaceOnUse" x="0" y={cero - paso} width="4000" height={paso}><rect y={HUECO} width="4000" height={BLOQUE} fill="#fff" /></pattern>
            <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="-20" width="4000" height="2000"><rect y="-20" width="4000" height="2000" fill={`url(#${id}-p)`} /></mask>
          </>
        )}
        {estilo === 'trama' && series.map((s, j) => (
          <pattern key={s.key} id={`${id}-t${j}`} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={s.color} className="barras-t__fondo" /><rect width="2" height="6" fill={s.color} className="barras-t__raya" />
          </pattern>
        ))}
      </defs>
      {estilo === 'bloques' && (
        <g mask={`url(#${id}-m)`} className="barras-pista">{puestos.map((p) => <rect key={`${p.s.key}-${p.i}`} x={p.x} y={0} width={w} height={cero} />)}</g>
      )}
      <g className="aura-halo aura-halo--barras">
        {estilo !== 'brasas' && puestos.filter((p) => p.alto > 0).map((p) => (
          <g key={`${p.s.key}-${p.i}`} opacity={op(p.i)} fill={p.s.color}>
            {[[10, 0.04], [6.5, 0.05], [3, 0.07]].map(([n, o]) => { const e = Math.min(n, w * (n / 9)); return <rect key={n} x={p.x - e} y={p.top - e} width={w + e * 2} height={p.alto + e} rx={3 + e} fillOpacity={o} />; })}
          </g>
        ))}
      </g>
    </g>
  );
}

/** Lo que va arriba: el borde encendido de cada barra, que marca el valor. */
function Remate({ series, estilo, junta, radio }: { series: AuraSerie[]; estilo: EstiloBarras; junta: number; radio: number }) {
  const { cero, w, puestos } = usePuestos(series, junta);
  const op = useApagada();
  if (estilo === 'bloques') return null;
  return (
    <g pointerEvents="none" aria-hidden="true" className="aura-puntas">
      {puestos.filter((p) => p.alto > 0).map((p) => (
        <g key={`${p.s.key}-${p.i}`} opacity={op(p.i)} style={{ color: p.s.color, '--c': p.s.color } as CSSProperties}>
          {estilo === 'trama' ? (
            <>
              <rect x={p.x + 0.5} y={p.top + 0.5} width={Math.max(0, w - 1)} height={Math.max(0, cero - p.top - 0.5)} rx={Math.min(4, w / 3)} className="barras-t__borde" />
              <rect x={p.x} y={p.top} width={w} height={Math.min(3, p.alto)} rx="1.5" className="barras-t__tapa" />
            </>
          ) : (
            <>
              <circle cx={p.x + w / 2} cy={p.top} r={radio * 2.4} className="aura-puntas__halo" />
              <circle cx={p.x + w / 2} cy={p.top} r={radio * 1.6} className="aura-puntas__halo" />
              <circle cx={p.x + w / 2} cy={p.top} r={radio * 0.42} className="barras-b__centro" />
            </>
          )}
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
  const estilo = useContext(EstiloBarrasCtx);
  const [ref, w] = useAncho();
  const { ancho, junta } = MEDIDA[estilo];
  const n = series.length;
  const util = Math.max(0, w - MARGEN.left - MARGEN.right);
  // Todas las barras del admin tienen el mismo ancho; solo se afinan cuando no entran.
  const grupo = ancho * n + junta * (n - 1);
  let aire = 0.24;
  for (let k = 0; k < 4; k++) aire = Math.min(0.95, Math.max(0.24, 1 - grupo / (util / (data.length + aire) || 1)));
  const banda = (util / (data.length + aire)) * (1 - aire);
  const cada = Math.max(0, (banda - junta * (n - 1)) / n);
  const radio = Math.min(5.5, Math.max(2.4, cada / 2));
  return (
    <div ref={ref} className={`gchart gchart--luz gchart--${estilo}`} style={{ height, '--m': `url(#${id}-m)` } as CSSProperties} role="img" aria-label={label}>
      {w > 0 && (
        <BarChart data={data} barGap={aire} xDataKey="cat" margin={MARGEN} aspectRatio="auto" className="gchart__fill">
          <Grid horizontal strokeDasharray="0" />
          <Fondo id={id} series={series} estilo={estilo} junta={junta} />
          {series.map((s, j) => (estilo === 'brasas'
            ? <BarLollipop key={s.key} dataKey={s.key} fill={s.color} stemStroke={s.color} stemWidth={Math.min(2.5, radio * 0.6)} stemDasharray="" stemOpacity={0.5} stemGap={0} radius={radio} groupGap={junta} fadedOpacity={0.25} showHighlight={false} showHalo={false} showBaseline={false} />
            : <Bar key={s.key} dataKey={s.key} stroke={s.color} fill={`url(#${id}-${estilo === 'trama' ? 't' : 'b'}${j})`} lineCap={estilo === 'trama' ? Math.min(4, cada / 3) : 0} groupGap={junta} fadedOpacity={0.25} />))}
          <Remate series={series} estilo={estilo} junta={junta} radio={radio} />
          <BarXAxis maxLabels={{ base: 5, sm: 12 }} />
          <ChartTooltip rows={rows} showDatePill={false} />
        </BarChart>
      )}
    </div>
  );
}
