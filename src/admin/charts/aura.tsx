/**
 * El aura de los gráficos del admin: la luz de la llama del logo, en todos igual.
 * Tres piezas: degradado (más claro arriba, se apaga hacia la base), halo (trazos anchos y casi
 * transparentes, sin filtros de desenfoque, para que el celular no lo sienta) y brasa (el punto
 * encendido del último dato). Los niveles por modo están en charts.css (--aura-*).
 * Es solo para el admin: la app del alumno usa estos mismos gráficos sin aura.
 */
import { useSyncExternalStore, type CSSProperties } from 'react';
import { curveMonotoneX } from 'd3-shape';
import { useChartStable, useYScale } from '@/components/charts/chart-context';
import { linePathD } from '@/components/charts/line-path';

export const conAura = () => typeof document !== 'undefined' && document.body.classList.contains('admin-ui');

export interface AuraSerie { key: string; color: string }

/** Halo de una línea: [ancho, opacidad]. */
const HALO: [number, number][] = [[20, 0.025], [16, 0.03], [12.5, 0.035], [9.5, 0.045], [7, 0.06], [4.5, 0.1]];
const tono = (c: string) => ({ '--c': c }) as CSSProperties;

/** Degradados de cada serie, para usar con fill="url(#id-0)". Van en un svg sin tamaño, al lado del gráfico. */
export function AuraDefs({ id, colors, anillo }: { id: string; colors: string[]; anillo?: boolean }) {
  return (
    <svg className="aura-defs" width="0" height="0" aria-hidden="true">
      <defs>
        {colors.map((c, i) => (
          <linearGradient key={i} id={`${id}-${i}`} x1={anillo ? 1 : 0} y1="0" x2="0" y2="1" style={tono(c)}>
            <stop offset="0" className="aura-luz" />
            <stop offset={anillo ? 0.6 : 0.35} className="aura-color" />
            <stop offset="1" className={anillo ? 'aura-color' : 'aura-base'} />
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}

/** Degradado del embudo: un solo fuego que va de la punta clara a la brasa, repartido entre los pasos. */
export function AuraEmbudo({ id, n, baja }: { id: string; n: number; baja: boolean }) {
  const en = (t: number) => (t <= 0.35
    ? `color-mix(in oklab, var(--aura-luz) ${Math.round((1 - t / 0.35) * 55)}%, var(--chart-1))`
    : `color-mix(in oklab, var(--aura-honda) ${Math.round(((t - 0.35) / 0.65) * 60)}%, var(--chart-1))`);
  return (
    <svg className="aura-defs" width="0" height="0" aria-hidden="true">
      <defs>
        {Array.from({ length: n }, (_, i) => (
          <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2={baja ? 0 : 1} y2={baja ? 1 : 0}>
            <stop offset="0" style={{ stopColor: en(i / n) }} />
            <stop offset="1" style={{ stopColor: en((i + 1) / n) }} />
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}

const consulta = () => window.matchMedia('(max-width: 640px)');
/** true en pantallas de celular; se actualiza al girar. */
export const useAngosto = () => useSyncExternalStore((cb) => { const m = consulta(); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => consulta().matches);

const conDato = (d: Record<string, unknown>, k: string) => typeof d[k] === 'number' && Number.isFinite(d[k]);

/** Halo detrás de las líneas. Va antes de las series, dentro del recorte que las hace aparecer. */
export function AuraLineas({ series }: { series: AuraSerie[] }) {
  const { renderData, xScale, xAccessor } = useChartStable();
  const y = useYScale();
  return (
    <g className="aura-halo" fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" aria-hidden="true">
      {series.map((s) => {
        const d = linePathD(renderData, { curve: curveMonotoneX, x: (p) => xScale(xAccessor(p)) ?? 0, y: (p) => y(p[s.key] as number) ?? 0, defined: (p) => conDato(p, s.key) });
        return d ? HALO.map(([w, o]) => <path key={`${s.key}-${w}`} d={d} stroke={s.color} strokeWidth={w} strokeOpacity={o} />) : null;
      })}
    </g>
  );
}

/** Brasa: el último dato de cada serie, encendido. Con un solo dato es lo único que se ve, y alcanza. */
export function AuraPuntas({ series }: { series: AuraSerie[] }) {
  const { data, xScale, xAccessor } = useChartStable();
  const y = useYScale();
  return (
    <g className="aura-puntas" pointerEvents="none" aria-hidden="true">
      {series.map((s) => {
        const p = [...data].reverse().find((d) => conDato(d, s.key));
        if (!p) return null;
        const cx = xScale(xAccessor(p)) ?? 0;
        const cy = y(p[s.key] as number) ?? 0;
        return (
          <g key={s.key} style={{ color: s.color }}>
            <circle cx={cx} cy={cy} r="11" className="aura-puntas__halo" />
            <circle cx={cx} cy={cy} r="7" className="aura-puntas__halo" />
            <circle cx={cx} cy={cy} r="4" className="aura-puntas__brasa" />
          </g>
        );
      })}
    </g>
  );
}
AuraPuntas.__isPostOverlay = true;

/** Halo detrás de las barras verticales, con la misma cuenta que usa <Bar> para ubicarlas. */
export function AuraBarras({ series, gap = 4 }: { series: AuraSerie[]; gap?: number }) {
  const { data, barScale, bandWidth, barXAccessor } = useChartStable();
  const y = useYScale();
  if (!barScale || !bandWidth || !barXAccessor) return null;
  const w = (bandWidth - gap * (series.length - 1)) / series.length;
  const cero = y(0) ?? 0;
  return (
    <g className="aura-halo aura-halo--barras" pointerEvents="none" aria-hidden="true">
      {series.map((s, j) => data.map((d, i) => {
        const v = d[s.key];
        if (typeof v !== 'number' || v <= 0) return null;
        const x = (barScale(barXAccessor(d)) ?? 0) + j * (w + gap);
        const top = y(v) ?? 0;
        return [[9, 0.045], [6.5, 0.05], [4, 0.06], [2, 0.09]].map(([n, o]) => [Math.min(n, w * (n / 9)), o]).map(([e, o]) => (
          <rect key={`${s.key}-${i}-${e}`} x={x - e} y={top - e} width={w + e * 2} height={cero - top + e} rx={Math.min(w / 2, 8) + e} fill={s.color} fillOpacity={o} />
        ));
      }))}
    </g>
  );
}

/** Mini gráfico: línea con halo, relleno que se apaga y la brasa en el último valor. */
export function Sparkline({ values, color = 'var(--chart-1)', height = 44 }: { values: (number | null)[]; color?: string; height?: number }) {
  const nums = values.map((v) => (v === null || !Number.isFinite(Number(v)) ? null : Number(v)));
  const known = nums.filter((v): v is number => v !== null);
  if (known.length < 2) return <div className="vz-spark vz-spark--empty" style={{ height }} />;
  const W = 200;
  const H = height;
  const max = Math.max(...known);
  const min = Math.min(0, ...known);
  const span = max - min || 1;
  const pts = nums.map((v, i) => (v === null ? null : { x: (i / (nums.length - 1)) * W, y: H - 5 - ((v - min) / span) * (H - 14) })).filter((p): p is { x: number; y: number } => p !== null);
  const d = linePathD(pts, { curve: curveMonotoneX, x: (p) => p.x, y: (p) => p.y });
  const last = pts[pts.length - 1];
  return (
    <div className="vz-spark" style={{ height, color }} aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <path className="vz-spark__fill" d={`${d} L${last.x},${H} L${pts[0].x},${H} Z`} />
        <g className="aura-halo" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          {HALO.slice(2).map(([w, o]) => <path key={w} d={d} strokeWidth={w} strokeOpacity={o} vectorEffect="non-scaling-stroke" />)}
        </g>
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <i className="aura-brasa" style={{ left: `${(last.x / W) * 100}%`, top: last.y }} />
    </div>
  );
}
