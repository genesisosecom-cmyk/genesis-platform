/** Resumen: lo principal, qué hacer con cada conjunto, todas las métricas por grupo, el gráfico y las últimas ventas. */
import { useState } from 'react';
import { fmtDateTime } from '../../lib/format';
import { Selector } from '../campos/Selector';
import { TimeChart, dayLabel } from '../charts';
import { useAngosto } from '../charts/aura';
import { Pill } from '../ui';
import type { Datos, De, Periodo, Venta } from './api';
import { conjuntos, lectura, type Fila } from './lectura';
import { GRUPOS, METRICAS, escribir, fmt, metrica, sePuedeComparar, tono, valor, type Clave } from './metricas';
import { Celda, Cuenta, Detalle, Elegir, plural, useElegidas } from './piezas';

export const ORIGEN: Record<De, string> = {
  anuncio: 'Anuncio', meta: 'Meta, sin saber qué anuncio', redes: 'Facebook o Instagram, sin anuncio', otro: 'Otro link', directo: 'Directo o sin dato',
};
const PLAN: Record<string, string> = { base: 'Base (USD 49)', pro: 'Completo (USD 78)' };
const plan = (p: string | null) => PLAN[p ?? ''] ?? 'Sin plan';

export function Resumen({ d, l, periodo, hoy, verCampanas }: { d: Datos; l: Fila[]; periodo: Periodo; hoy: string; verCampanas: () => void }) {
  const [porDia, setPorDia] = useState(false);
  const [cuenta, setCuenta] = useState(false);
  const t = d.actual;
  const otras = t.todas_neto - t.ads_neto;
  const bajadas: Partial<Record<Clave, string>> = {
    cobrado: `${plural(t.todas_ventas, 'venta', 'ventas')}, ${plural(t.ads_ventas, 'de anuncios', 'de anuncios')}`,
    gasto: plural(l.filter((a) => a.meta.gasto > 0).length, 'anuncio con gasto', 'anuncios con gasto'),
    ganancia: otras > 0 ? `${escribir('adsGanancia', valor('adsGanancia', t, d))} contando solo los anuncios` : undefined,
    roasReal: t.valor ? `Meta muestra ${escribir('roasMeta', valor('roasMeta', t, d))}` : 'Desde 1,00x ganás',
  };
  const [principal, ...resto] = GRUPOS;
  return (
    <>
      <section className="ltk__grupo" aria-label={principal.titulo}>
        <div className="glass ltk__celdas ltk__celdas--principal">
          {principal.claves.map((k) => <Celda key={k} k={k} d={d} periodo={periodo} bajada={bajadas[k]} accion={k === 'ganancia' ? { label: 'Ver detalle', onClick: () => setCuenta(true) } : undefined} />)}
        </div>
      </section>

      <QueHacer d={d} l={l} hoy={hoy} ver={verCampanas} />

      <div className="ltk__barra">
        <p className="muted">{sePuedeComparar(d) ? (periodo === 'hoy' ? 'Comparado con ayer.' : 'Comparado con el período anterior.') : d.primer_dia ? `Los anuncios arrancaron el ${dayLabel(d.primer_dia)}: todavía no hay un período anterior para comparar.` : 'Sin datos de Meta todavía.'}</p>
        <div className="seg" role="group" aria-label="Cómo ver las métricas">
          <button type="button" className={`seg__opt${porDia ? '' : ' is-on'}`} aria-pressed={!porDia} onClick={() => setPorDia(false)}>Tarjetas</button>
          <button type="button" className={`seg__opt${porDia ? ' is-on' : ''}`} aria-pressed={porDia} onClick={() => setPorDia(true)}>Por día</button>
        </div>
      </div>
      {resto.map((g) => <Grupo key={g.id} {...g} d={d} periodo={periodo} porDia={porDia} />)}

      <Grafico d={d} />
      <div className="ltk__dos ltk__dos--ventas">
        <Ventas d={d} l={l} />
        <Planes ventas={d.ventas} />
      </div>
      {cuenta && (
        <Detalle titulo="Ganancia del período" onClose={() => setCuenta(false)}>
          <Cuenta lineas={[
            { label: 'Cobrado en Whop', valor: fmt.usd(t.todas_bruto), nota: plural(t.todas_ventas, 'venta', 'ventas') },
            ...(t.todas_devuelto ? [{ label: 'Devoluciones', valor: fmt.usd(-t.todas_devuelto), resta: true }] : []),
            { label: 'Comisión de Whop', valor: fmt.usd(-t.todas_comision), resta: true },
            { label: 'Gasto en Meta', valor: fmt.usd(-t.gasto), resta: true },
            { label: 'Ganancia', valor: fmt.usd(t.todas_neto - t.gasto), total: true, nota: `Margen: ${escribir('margen', valor('margen', t, d))}` },
          ]} />
          <h3 className="section-title">De dónde sale</h3>
          <Cuenta lineas={[
            { label: 'Ventas de anuncios', valor: fmt.usd(t.ads_neto - t.gasto), nota: 'Ya con todo el gasto restado' },
            { label: 'Ventas sin anuncio', valor: fmt.usd(otras), nota: 'No costaron publicidad' },
          ]} />
          {d.ventas.some((v) => v.sin_comision) && <p className="muted neg__nota">En {plural(d.ventas.filter((v) => v.sin_comision).length, 'venta', 'ventas')} Whop todavía no informó la comisión: la ganancia real es un poco menor.</p>}
          <p className="muted neg__nota">No resta impuestos, sueldos, herramientas ni la edición de los anuncios, porque esos costos no están cargados en el admin.</p>
        </Detalle>
      )}
    </>
  );
}

function QueHacer({ d, l, hoy, ver }: { d: Datos; l: Fila[]; hoy: string; ver: () => void }) {
  const activos = conjuntos(l).filter((c) => c.activo);
  return (
    <section className="glass panel neg__sec ltk__hacer">
      <div className="panel__head"><h2 className="panel__title">Qué hacer hoy</h2><button type="button" className="btn btn--ghost btn--sm" onClick={ver}>Ver campañas</button></div>
      {!activos.length ? <p className="muted">No hay ningún conjunto de low ticket prendido.</p> : (
        <ul>
          {activos.map((c) => {
            const q = lectura(c, d.equilibrio.cpa, hoy);
            return <li key={c.id}><div><span><strong>{c.nombre}</strong><small>{c.campana}, {c.cuenta}</small></span><Pill tone={q.tono}>{q.titulo}</Pill></div><p>{q.texto}</p></li>;
          })}
        </ul>
      )}
    </section>
  );
}

function Grupo({ id, titulo, claves, d, periodo, porDia }: { id: string; titulo: string; claves: Clave[]; d: Datos; periodo: Periodo; porDia: boolean }) {
  const angosto = useAngosto();
  const [elegidas, setElegidas] = useElegidas(id, claves, claves);
  const [editar, setEditar] = useState(false);
  const [todas, setTodas] = useState(false);
  const visibles = angosto && !todas && !porDia ? elegidas.slice(0, 4) : elegidas;
  return (
    <section className="ltk__grupo" aria-label={titulo}>
      <header>
        <h2>{titulo}</h2>
        <button type="button" className="icon-btn" aria-label={`Elegir las métricas de ${titulo}`} title="Elegir métricas" onClick={() => setEditar(true)}>
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 6h7M14.5 6h2M3.5 14h2M9.5 14h7" /><circle cx="12.5" cy="6" r="2" /><circle cx="7.5" cy="14" r="2" /></svg>
        </button>
      </header>
      {!elegidas.length ? <p className="glass panel muted">No elegiste ninguna métrica de este grupo.</p> : porDia ? <PorDia claves={elegidas} d={d} titulo={titulo} /> : (
        <div className="glass ltk__celdas">{visibles.map((k) => <Celda key={k} k={k} d={d} periodo={periodo} />)}</div>
      )}
      {angosto && !porDia && elegidas.length > 4 && <button type="button" className="btn btn--ghost ltk__vermas" aria-expanded={todas} onClick={() => setTodas(!todas)}>{todas ? 'Ver menos' : `Ver las ${elegidas.length} de ${titulo}`}</button>}
      {editar && <Elegir titulo={titulo} grupos={[{ claves }]} elegidas={elegidas} inicial={claves} onChange={setElegidas} onClose={() => setEditar(false)} />}
    </section>
  );
}

/** Las mismas métricas, un día por columna, del más nuevo al más viejo. */
function PorDia({ claves, d, titulo }: { claves: Clave[]; d: Datos; titulo: string }) {
  const dias = d.dias.filter((x) => x.dia >= d.desde).reverse();
  return (
    <div className="glass ltk__scroll" tabIndex={0} role="region" aria-label={`${titulo} por día`}>
      <table className="ltk__tabla">
        <thead><tr><th scope="col">Métrica</th><th scope="col">Total</th>{dias.map((x) => <th key={x.dia} scope="col">{dayLabel(x.dia)}</th>)}</tr></thead>
        <tbody>
          {claves.map((k) => (
            <tr key={k}>
              <th scope="row">{metrica(k).label}</th>
              {[d.actual, ...(metrica(k).fija ? dias.map(() => null) : dias)].map((t, i) => {
                const v = t && valor(k, t, d);
                const s = tono(k, v, d);
                return <td key={i} className={s ? `is-${s}` : undefined}>{t ? escribir(k, v) : ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GRAFICABLES = (Object.keys(METRICAS) as Clave[]).filter((k) => !metrica(k).fija);
function Grafico({ d }: { d: Datos }) {
  const [a, setA] = useState<Clave>('ganancia');
  const [b, setB] = useState<Clave | ''>('gasto');
  const dias = d.dias.filter((x) => x.dia >= d.desde).length > 1 ? d.dias.filter((x) => x.dia >= d.desde) : d.dias;
  if (dias.length < 2) return null;
  const claves = b && b !== a ? [a, b] : [a];
  // Dos métricas con distinta unidad no comparten eje: van en dos gráficos, uno abajo del otro, con los mismos días.
  const juntas = claves.length === 1 || metrica(claves[0]).unidad === metrica(claves[1]).unidad;
  const opciones = GRUPOS.map((g) => <optgroup key={g.id} label={g.titulo}>{g.claves.filter((k) => GRAFICABLES.includes(k)).map((k) => <option key={k} value={k}>{metrica(k).label}</option>)}</optgroup>);
  const serie = (k: Clave) => ({ name: metrica(k).label, values: dias.map((x) => valor(k, x, d)) });
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head ltk__cab">
        <h2 className="panel__title">Gráfico</h2>
        <div>
          <Selector aria-label="Métrica del gráfico" value={a} onChange={(e) => setA(e.target.value as Clave)}>{opciones}</Selector>
          <Selector aria-label="Segunda métrica" value={b} onChange={(e) => setB(e.target.value as Clave | '')}><option value="">Sin segunda métrica</option>{opciones}</Selector>
        </div>
      </div>
      {(juntas ? [claves] : claves.map((k) => [k])).map((g) => (
        <div key={g.join()} className="ltk__graf">
          {!juntas && <p className="muted">{metrica(g[0]).label}</p>}
          <TimeChart key={g.join()} area={g.length === 1} height={juntas ? 240 : 170} keys={dias.map((x) => x.dia)} series={g.map(serie)} format={(n) => escribir(g[0], n)} label={`${g.map((k) => metrica(k).label).join(' y ')} por día`} />
        </div>
      ))}
    </section>
  );
}

function Ventas({ d, l }: { d: Datos; l: Fila[] }) {
  const [cuantas, setCuantas] = useState(8);
  const [abierta, setAbierta] = useState<Venta | null>(null);
  const anuncio = (id: string) => { const a = l.find((x) => x.ad_id === id); return a ? `${a.nombre} (${a.cuenta})` : 'Anuncio'; };
  const de = (v: Venta) => (v.ad_id ? anuncio(v.ad_id) : `${ORIGEN[v.origen]}${v.fuente ? ` (${v.fuente})` : ''}`);
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">Últimas ventas</h2></div>
      {!d.ventas.length ? <p className="muted">Sin ventas en este período.</p> : (
        <ul className="ltk__ventas">
          {d.ventas.slice(0, cuantas).map((v) => (
            <li key={v.at}>
              <button type="button" onClick={() => setAbierta(v)}>
                <span><strong>{plan(v.plan)}</strong><small>{fmtDateTime(v.at)} · {de(v)}</small></span>
                <span><strong>{fmt.usd(v.bruto)}</strong><small>{v.devuelto ? 'Devuelta' : `${fmt.usd(v.neto)} neto`}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {d.ventas.length > cuantas && <button type="button" className="btn btn--ghost ltk__vermas" onClick={() => setCuantas(cuantas + 20)}>Ver más</button>}
      {abierta && (
        <Detalle titulo="Detalle de la venta" onClose={() => setAbierta(null)}>
          <dl className="ltk__ficha">
            <div><dt>Fecha</dt><dd>{fmtDateTime(abierta.at)}</dd></div>
            <div><dt>Plan</dt><dd>{plan(abierta.plan)}</dd></div>
            <div><dt>Origen</dt><dd>{de(abierta)}</dd></div>
          </dl>
          <Cuenta lineas={[
            { label: 'Total', valor: fmt.usd(abierta.bruto) },
            ...(abierta.devuelto ? [{ label: 'Devuelto', valor: fmt.usd(-abierta.devuelto), resta: true }] : []),
            { label: 'Comisión de Whop', valor: abierta.sin_comision ? 'Sin informar' : fmt.usd(-abierta.comision), resta: true },
            { label: 'Neto', valor: fmt.usd(abierta.neto), total: true, nota: abierta.bruto ? `Queda el ${fmt.pct(abierta.neto / abierta.bruto)}` : undefined },
          ]} />
          <p className="muted neg__nota">Quién compró se ve en Personas.</p>
        </Detalle>
      )}
    </section>
  );
}

function Planes({ ventas }: { ventas: Venta[] }) {
  const m = new Map<string, { n: number; neto: number }>();
  ventas.forEach((v) => { const p = plan(v.plan), a = m.get(p) ?? { n: 0, neto: 0 }; m.set(p, { n: a.n + 1, neto: a.neto + v.neto }); });
  const filas = [...m.entries()].sort((a, b) => b[1].neto - a[1].neto);
  const max = Math.max(1, ...filas.map(([, x]) => x.neto));
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">Por plan</h2></div>
      {!filas.length ? <p className="muted">Sin ventas en este período.</p> : (
        <ul className="ltk__orig">
          {filas.map(([p, x]) => (
            <li key={p}>
              <span>{p}</span><strong>{fmt.usd(x.neto)}</strong>
              <span className="neg__barra" aria-hidden="true"><i style={{ width: `${(Math.max(0, x.neto) / max) * 100}%` }} /></span>
              <small className="muted">{plural(x.n, 'venta', 'ventas')} · {fmt.usd(x.neto / x.n)} netos cada una</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
