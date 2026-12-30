/**
 * Low ticket → Anuncios. Tres vistas con el mismo período: Resumen (métricas por grupo), Campañas (tabla abierta hasta el anuncio)
 * y Recorrido (del anuncio a la compra). Las métricas están en metricas.ts y las reglas para apagar o escalar en lectura.ts.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { relativeTime } from '../../lib/format';
import { State } from '../ui';
import { PERIODOS, actualizar, cargar, diaAr, type Datos, type Periodo } from './api';
import { filas } from './lectura';
import { fmt } from './metricas';
import { Campanas } from './Campanas';
import { Recorrido } from './Recorrido';
import { Resumen } from './Resumen';
import { plural } from './piezas';
import '../negocio/negocio.css';
import './anuncios.css';

const VISTAS = [['resumen', 'Resumen'], ['campanas', 'Campañas'], ['recorrido', 'Recorrido']] as const;
export type Pestana = (typeof VISTAS)[number][0];

export default function AnunciosLowPage() {
  const [periodo, setPeriodo] = useState<Periodo>('7');
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.find(([k]) => k === params.get('vista'))?.[0] ?? 'resumen';
  const { data, loading, error, reload } = useAsync(() => cargar(periodo).then((d) => ({ d, periodo })), [periodo]);
  const [pidiendo, setPidiendo] = useState(false);
  const [falla, setFalla] = useState<string | null>(null);
  useLiveReload(['lp_sales'], reload, { delayMs: 2500 });
  // Los números de Meta entran cada 20 minutos: con la pantalla abierta, se vuelven a leer solos.
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) reload(); }, 5 * 60e3);
    return () => window.clearInterval(id);
  }, [reload]);
  const pedir = async () => {
    setPidiendo(true); setFalla(null);
    try { await actualizar(); } catch (e) { setFalla((e as Error).message); }
    setPidiendo(false); reload();
  };
  const ir = (v: Pestana) => { setParams(v === 'resumen' ? {} : { vista: v }, { replace: true }); window.scrollTo({ top: 0 }); };
  return (
    <div className="neg ltk">
      <nav className="tabs" aria-label="Vistas de Anuncios">
        {VISTAS.map(([k, t]) => <button key={k} type="button" className={`tabs__btn${vista === k ? ' is-on' : ''}`} aria-current={vista === k ? 'page' : undefined} onClick={() => ir(k)}>{t}</button>)}
      </nav>
      <div className="toolbar neg__bar">
        <div className="seg neg__seg" role="group" aria-label="Período">
          {PERIODOS.map(([k, t]) => (
            <button key={k} type="button" aria-pressed={periodo === k} className={`seg__opt${periodo === k ? ' is-on' : ''}`} onClick={() => setPeriodo(k)}>{t}</button>
          ))}
        </div>
      </div>
      <State loading={loading} error={error}>
        {data && <Vista d={data.d} periodo={data.periodo} vista={vista} ir={ir} hoy={diaAr()} falla={falla} acciones={(
          <button type="button" className="btn btn--ghost btn--sm" disabled={pidiendo} onClick={() => void pedir()}>{pidiendo ? 'Actualizando…' : 'Actualizar'}</button>
        )} />}
      </State>
    </div>
  );
}

/** La pantalla con los datos ya cargados. */
function Vista({ d, periodo, vista, ir, hoy, acciones, falla }: { d: Datos; periodo: Periodo; vista: Pestana; ir: (v: Pestana) => void; hoy: string; acciones?: ReactNode; falla?: string | null }) {
  const l = useMemo(() => filas(d), [d]);
  const leido = d.cuentas.map((c) => c.ok_at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  return (
    <>
      <div className="ltk__estado">
        <p className="muted">{leido ? `Meta: ${relativeTime(leido).toLowerCase()}. Se actualiza cada 20 minutos.` : 'Todavía no se leyó Meta.'}</p>
        {acciones}
      </div>
      {falla && <p className="ltk__error" role="alert">{falla}</p>}
      {d.cuentas.filter((c) => c.error).map((c) => <p key={c.id} className="ltk__error" role="alert">No se pudo leer la cuenta {c.nombre}. {c.ok_at ? 'Se ven los últimos números que llegaron.' : 'Sus campañas no están en estos números.'}</p>)}
      {vista === 'resumen' && <Resumen d={d} l={l} periodo={periodo} hoy={hoy} verCampanas={() => ir('campanas')} />}
      {vista === 'campanas' && <Campanas d={d} l={l} hoy={hoy} />}
      {vista === 'recorrido' && <Recorrido d={d} />}
      <Definiciones d={d} />
    </>
  );
}

/** Lo que no entra en la ayuda de cada métrica: qué fuente mirar y con qué reglas se decide. */
function Definiciones({ d }: { d: Datos }) {
  const pesos = d.cuentas.filter((c) => c.moneda === 'ARS' && c.cotizacion > 1);
  const items: [string, string][] = [
    ['Whop o Meta: cuál mirar', 'Whop dice cuántas ventas hubo: es la plata que entró. Meta ayuda a saber de qué anuncio vino cada una cuando el link llegó sin ese dato. Por eso, para decidir se usan las ventas de Whop. Meta puede contar distinto: suma la compra hasta 7 días después del click o 1 después de ver el anuncio, y la anota en el día del anuncio.'],
    ['ROAS real y ROAS de Meta', 'El de Meta divide las ventas que se asigna por el gasto. El real usa las ventas de Whop que vinieron de anuncios y les resta la comisión antes de dividir. Con 1,00x de ROAS real no ganás ni perdés.'],
    ['Costo por venta', `El máximo sale de lo que deja cada venta: lo cobrado menos la comisión de Whop, promedio de los últimos 30 días${d.equilibrio.ventas ? ` (${plural(d.equilibrio.ventas, 'venta', 'ventas')})` : ''}. No cuenta renovaciones.`],
    ['Visitas', 'Meta cuenta una visita cuando la página termina de cargar después del click. La página cuenta cada navegador que la abre, así que registra más: la misma persona puede abrirla dentro de Instagram y después en Chrome.'],
    ['Apagar o escalar', 'Se decide por conjunto y con todo lo que lleva desde que arrancó. Los primeros 3 días no se toca. Desde el cuarto: si el costo por venta está por debajo del máximo, sigue; con USD 200 de gasto y rentable, se sube 20%; si lo pasa o no vendió, se apaga. Un anuncio se apaga solo si se lleva más del 80% del gasto y pierde.'],
    ['Referencias', 'Son las del cerebro de Genesis para Argentina, pensadas para e-commerce. El low ticket todavía no tiene las suyas.'],
    ...(pesos.length ? [['Cuentas en pesos', `${pesos.map((c) => c.nombre).join(' y ')}: se pasa a dólares con el USDC, a ${fmt.num(pesos[0].cotizacion)} pesos en la última lectura.`] as [string, string]] : []),
  ];
  return (
    <details className="glass panel neg__defs">
      <summary>Cómo leer estos números</summary>
      <dl>{items.map(([t, x]) => <div key={t}><dt>{t}</dt><dd>{x}</dd></div>)}</dl>
    </details>
  );
}
