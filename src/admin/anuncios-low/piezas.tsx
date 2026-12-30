/** Las piezas que usan las tres vistas: la celda de una métrica, el elegidor, la miniatura y el detalle que se abre al costado. */
import { useState, type ReactNode } from 'react';
import InfoTip from '../../components/InfoTip';
import { AnimatedValue, Modal, Pill } from '../ui';
import { Spark } from '../charts';
import type { Datos, Periodo } from './api';
import { cambio, escribir, metrica, referencia, tono, valor, type Clave } from './metricas';

/** Una métrica del período: valor, variación, referencia y tendencia de los últimos días. */
export function Celda({ k, d, periodo, bajada, accion }: { k: Clave; d: Datos; periodo: Periodo; bajada?: ReactNode; accion?: { label: string; onClick: () => void } }) {
  const m = metrica(k);
  const v = valor(k, d.actual, d);
  const t = tono(k, v, d);
  const c = cambio(k, d, periodo);
  const ref = referencia(k, d);
  const serie = m.fija ? [] : d.dias.map((x) => valor(k, x, d) ?? 0);
  return (
    <div className="ltk__celda">
      <span className="ltk__rotulo">{m.label}<InfoTip text={<>{m.tip}<br /><small>Fuente: {m.fuente}</small></>} label={`Qué es ${m.label}`} /></span>
      <span className="ltk__valor">
        <strong className={t ? `is-${t}` : undefined}><AnimatedValue value={escribir(k, v)} /></strong>
        {c && <span className={`ltk__cambio${c.tono ? ` is-${c.tono}` : ''}`}>{c.texto}</span>}
      </span>
      {(bajada || ref) && <span className="ltk__bajo">{bajada ?? `Referencia: ${ref}`}</span>}
      <span className="ltk__tend"><Spark values={serie} height={36} /></span>
      {accion && <button type="button" className="btn btn--ghost btn--sm" onClick={accion.onClick}>{accion.label}</button>}
    </div>
  );
}

/** Lo que cada uno eligió ver, guardado en este navegador. */
export function useElegidas(nombre: string, inicial: Clave[], posibles: Clave[]) {
  const llave = `anuncios-low:${nombre}`;
  const [elegidas, setElegidas] = useState<Clave[]>(() => {
    try {
      const g = JSON.parse(localStorage.getItem(llave) ?? 'null');
      return Array.isArray(g) ? posibles.filter((k) => g.includes(k)) : inicial;
    } catch { return inicial; }
  });
  const guardar = (l: Clave[]) => {
    setElegidas(l);
    try { localStorage.setItem(llave, JSON.stringify(l)); } catch { /* sin lugar o en privado: vale para esta visita */ }
  };
  return [elegidas, guardar] as const;
}

export function Elegir({ titulo, grupos, elegidas, inicial, onChange, onClose }: {
  titulo: string; grupos: { titulo?: string; claves: Clave[] }[]; elegidas: Clave[]; inicial: Clave[]; onChange: (l: Clave[]) => void; onClose: () => void;
}) {
  const todas = grupos.flatMap((g) => g.claves);
  const alternar = (k: Clave) => onChange(todas.filter((x) => (x === k ? !elegidas.includes(k) : elegidas.includes(x))));
  return (
    <Modal title={titulo} onClose={onClose}>
      <div className="ltk__elegir">
        {grupos.map((g) => (
          <fieldset key={g.titulo ?? 'todas'}>
            {g.titulo && <legend>{g.titulo}</legend>}
            {g.claves.map((k) => (
              <label key={k}>
                <input type="checkbox" checked={elegidas.includes(k)} onChange={() => alternar(k)} />
                <span>{metrica(k).label}</span>
              </label>
            ))}
          </fieldset>
        ))}
        <button type="button" className="btn btn--ghost" onClick={() => onChange(inicial)}>Volver a las de siempre</button>
      </div>
    </Modal>
  );
}

/** El detalle: hoja desde abajo en el celular, al costado en la compu (anuncios.css). */
export function Detalle({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
  return <Modal title={titulo} onClose={onClose}><div className="ltk__detalle">{children}</div></Modal>;
}

/** Una cuenta línea por línea, con el resultado al final. */
export function Cuenta({ lineas }: { lineas: { label: string; valor: string; resta?: boolean; total?: boolean; nota?: string }[] }) {
  return (
    <dl className="ltk__cuenta">
      {lineas.map((l) => (
        <div key={l.label} className={l.total ? 'is-total' : undefined}>
          <dt>{l.label}{l.nota && <small>{l.nota}</small>}</dt>
          <dd className={l.resta ? 'is-resta' : undefined}>{l.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Miniatura({ src }: { src: string | null }) {
  const [rota, setRota] = useState(false);
  if (!src || rota) return <span className="ltk__mini" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></svg></span>;
  return <img className="ltk__mini" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setRota(true)} />;
}

export function Estado({ estado }: { estado: string }) {
  if (estado === 'ACTIVE') return <Pill tone="ok">Activo</Pill>;
  if (estado === 'DISAPPROVED') return <Pill tone="bad">Rechazado</Pill>;
  if (estado === 'PENDING_REVIEW' || estado === 'IN_PROCESS') return <Pill tone="warn">En revisión</Pill>;
  if (estado === 'WITH_ISSUES') return <Pill tone="warn">Con problemas</Pill>;
  return <Pill tone="muted">Pausado</Pill>;
}

export const plural = (n: number, uno: string, varios: string) => `${Math.round(n).toLocaleString('es-AR')} ${n === 1 ? uno : varios}`;
