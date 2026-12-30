import { useState } from 'react';
import { Fecha } from '../campos/Fecha';
import { Selector } from '../campos/Selector';
import { diaAR, sumarDias, type Rango } from './api';

const OPCIONES: Record<string, [string, () => Rango]> = {
  '7': ['Últimos 7 días', () => ({ desde: sumarDias(diaAR(), -6), hasta: diaAR() })],
  '28': ['Últimos 28 días', () => ({ desde: sumarDias(diaAR(), -27), hasta: diaAR() })],
  '90': ['Últimos 90 días', () => ({ desde: sumarDias(diaAR(), -89), hasta: diaAR() })],
};
export const usePeriodo = (inicial = '28') => {
  const [cual, setCual] = useState(inicial);
  const [rango, setRango] = useState<Rango>(OPCIONES[inicial][1]);
  const control = (
    <div className="dm-periodo">
      <Selector aria-label="Período" value={cual} onChange={(e) => { setCual(e.target.value); if (OPCIONES[e.target.value]) setRango(OPCIONES[e.target.value][1]()); }}>
        {Object.entries(OPCIONES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        <option value="otro">Elegir fechas</option>
      </Selector>
      {cual === 'otro' && (
        <>
          <Fecha type="date" aria-label="Desde" value={rango.desde} max={rango.hasta} onChange={(e) => e.target.value && setRango({ ...rango, desde: e.target.value })} />
          <Fecha type="date" aria-label="Hasta" value={rango.hasta} min={rango.desde} max={diaAR()} onChange={(e) => e.target.value && setRango({ ...rango, hasta: e.target.value })} />
        </>
      )}
    </div>
  );
  return { rango, control };
};
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
