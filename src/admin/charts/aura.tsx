/**
 * Lo que comparten los gráficos del admin y el resto de sus pantallas: saber si estamos en el admin,
 * si la pantalla es angosta, y el mini gráfico de las tarjetas.
 * La app del alumno usa estos mismos gráficos sin el estilo del admin.
 */
import { useSyncExternalStore } from 'react';
import { mini } from '../graficos/dibujos';
import { Lienzo } from '../graficos/Lienzo';

export const conAura = () => typeof document !== 'undefined' && document.body.classList.contains('admin-ui');

const consulta = () => window.matchMedia('(max-width: 640px)');
/** true en pantallas de celular; se actualiza al girar. */
export const useAngosto = () => useSyncExternalStore((cb) => { const m = consulta(); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => consulta().matches);

/** Mini gráfico: la misma cortina de filamentos, con la brasa en el último valor. */
export function Sparkline({ values, color = 'var(--chart-1)', height = 44 }: { values: (number | null)[]; color?: string; height?: number }) {
  const nums = values.map((v) => (v === null || !Number.isFinite(Number(v)) ? null : Number(v)));
  if (nums.filter((v) => v !== null).length < 2) return <div className="vz-spark vz-spark--empty" style={{ height }} />;
  return <Lienzo className="vz-spark" style={{ height }} dibujar={mini} datos={{ values: nums, c: color, alto: height }} />;
}
