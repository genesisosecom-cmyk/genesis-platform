/** Campañas: la misma cuenta abierta por campaña, conjunto y anuncio. Lo que cuenta Meta a la izquierda, lo que quedó de verdad a la derecha. */
import { useMemo, useState } from 'react';
import { TimeChart } from '../charts';
import type { Datos, Total } from './api';
import { conjuntos, curvaAnuncio, lectura, sumar, type Conjunto, type Fila } from './lectura';
import { COLUMNAS, COLUMNAS_INICIALES, escribir, fmt, metrica, referencia, tono, valor, type Clave } from './metricas';
import { Detalle, Elegir, Estado, Miniatura, plural, useElegidas } from './piezas';

type Nivel = 'campanas' | 'conjuntos' | 'anuncios';
const NIVELES: [Nivel, string][] = [['campanas', 'Campañas'], ['conjuntos', 'Conjuntos'], ['anuncios', 'Anuncios']];
interface Renglon { id: string; nombre: string; sub?: string; nivel: 0 | 1 | 2; t: Total; hijos?: Renglon[]; conjunto?: Conjunto; ad?: Fila; activo: boolean }

const TODAS = [...COLUMNAS.meta, ...COLUMNAS.real];
const normal = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Campanas({ d, l, hoy }: { d: Datos; l: Fila[]; hoy: string }) {
  const [nivel, setNivel] = useState<Nivel>('campanas');
  const [busca, setBusca] = useState('');
  const [columnas, setColumnas] = useElegidas('columnas', COLUMNAS_INICIALES, TODAS);
  const [orden, setOrden] = useState<{ k: Clave; baja: boolean }>({ k: 'gasto', baja: true });
  const [editar, setEditar] = useState(false);
  const [ad, setAd] = useState<Fila | null>(null);
  const cs = useMemo(() => conjuntos(l), [l]);
  const conGasto = (t: Total) => t.gasto > 0 || t.ads_ventas > 0;

  const { filas, quietos } = useMemo(() => {
    const deAd = (a: Fila, n: 0 | 1 | 2): Renglon => ({ id: a.ad_id, nombre: a.nombre, nivel: n, t: sumar([a]), ad: a, activo: a.estado === 'ACTIVE' });
    const deConj = (c: Conjunto, n: 0 | 1): Renglon => ({
      id: c.id, nombre: c.nombre, nivel: n, t: c.suma, conjunto: c, activo: c.activo, sub: c.presupuesto === null ? undefined : `${fmt.usd(c.presupuesto, 0)} por día`,
      hijos: c.ads.filter((a) => a.meta.gasto > 0 || a.ventas.n > 0).map((a) => deAd(a, (n + 1) as 1 | 2)),
    });
    const camp = [...new Set(cs.map((c) => c.campanaId))].map((id): Renglon => {
      const suyos = cs.filter((c) => c.campanaId === id), de = d.cuentas.find((c) => c.id === suyos[0].cuentaId);
      return { id, nombre: suyos[0].campana, nivel: 0, t: sumar(suyos.flatMap((c) => c.ads)), activo: suyos.some((c) => c.activo), sub: `${suyos[0].cuenta}${de && de.moneda === 'ARS' && de.cotizacion > 1 ? `, en pesos a ${fmt.num(de.cotizacion)} por dólar` : ''}`, hijos: suyos.map((c) => deConj(c, 1)) };
    });
    const base = nivel === 'campanas' ? camp : nivel === 'conjuntos' ? cs.map((c) => ({ ...deConj(c, 0), sub: `${c.campana}, ${c.cuenta}` })) : l.filter((a) => a.meta.gasto > 0 || a.ventas.n > 0).map((a) => ({ ...deAd(a, 0), sub: `${a.campana}, ${a.cuenta}` }));
    const q = normal(busca.trim());
    const pasa = (r: Renglon): Renglon | null => {
      if (!q || normal(`${r.nombre} ${r.nivel === 0 ? r.sub ?? '' : ''}`).includes(q)) return r;
      const h = (r.hijos ?? []).map(pasa).filter((x): x is Renglon => !!x);
      return h.length ? { ...r, hijos: h } : null;
    };
    const v = (r: Renglon) => valor(orden.k, r.t, d);
    const ordenar = (rs: Renglon[]): Renglon[] => [...rs]
      .sort((a, b) => { const x = v(a), y = v(b); return x === null ? (y === null ? 0 : 1) : y === null ? -1 : orden.baja ? y - x : x - y; })
      .map((r) => (r.hijos ? { ...r, hijos: ordenar(r.hijos) } : r));
    return {
      filas: ordenar(base.filter((r) => r.activo || conGasto(r.t)).map(pasa).filter((x): x is Renglon => !!x)),
      quietos: { rechazados: l.filter((a) => a.estado === 'DISAPPROVED'), sinGasto: l.filter((a) => a.estado !== 'DISAPPROVED' && !a.meta.gasto && !a.ventas.n).length },
    };
  }, [cs, l, nivel, busca, orden, d]);

  // Se abre sola la campaña prendida, hasta sus anuncios.
  const [cerradas, setCerradas] = useState<string[]>(() => cs.filter((c) => !c.activo).flatMap((c) => [c.campanaId, c.id]));
  const abierto = (id: string) => !!busca.trim() || !cerradas.includes(id);
  const alternar = (id: string) => setCerradas(cerradas.includes(id) ? cerradas.filter((x) => x !== id) : [...cerradas, id]);
  const planas = (rs: Renglon[]): Renglon[] => rs.flatMap((r) => [r, ...(r.hijos?.length && abierto(r.id) ? planas(r.hijos) : [])]);
  const ver = planas(filas);
  const cols = { meta: COLUMNAS.meta.filter((k) => columnas.includes(k)), real: COLUMNAS.real.filter((k) => columnas.includes(k)) };
  const dibujar = (t: Total) => [...cols.meta, ...cols.real].map((k) => {
    const v = valor(k, t, d), s = tono(k, v, d);
    return <td key={k} className={`${s ? `is-${s}` : ''}${k === cols.real[0] ? ' ltk__corte' : ''}`}>{escribir(k, v)}</td>;
  });

  return (
    <>
      <div className="ltk__filtros">
        <div className="seg" role="group" aria-label="Nivel">
          {NIVELES.map(([k, t]) => <button key={k} type="button" aria-pressed={nivel === k} className={`seg__opt${nivel === k ? ' is-on' : ''}`} onClick={() => setNivel(k)}>{t}</button>)}
        </div>
        <input className="field field--search" type="search" placeholder="Buscar por nombre" aria-label="Buscar campaña, conjunto o anuncio" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button type="button" className="btn btn--ghost" onClick={() => setEditar(true)}>Métricas</button>
      </div>
      {!l.length ? <section className="glass panel"><p className="muted">Todavía no hay campañas. Se toman las que tienen "low ticket" en el nombre.</p></section> : !ver.length ? <section className="glass panel"><p className="muted">{busca ? 'Nada con ese nombre.' : 'Ninguna campaña gastó en este período.'}</p></section> : (
        <div className="glass ltk__scroll" tabIndex={0} role="region" aria-label="Métricas por campaña, conjunto y anuncio">
          <table className="ltk__tabla ltk__arbol">
            <thead>
              <tr className="ltk__fuentes">
                <td />
                {cols.meta.length > 0 && <th scope="colgroup" colSpan={cols.meta.length}>Lo que cuenta Meta</th>}
                {cols.real.length > 0 && <th scope="colgroup" colSpan={cols.real.length} className="ltk__corte">Lo que quedó de verdad</th>}
              </tr>
              <tr>
                <th scope="col">Nombre</th>
                {[...cols.meta, ...cols.real].map((k) => (
                  <th key={k} scope="col" className={k === cols.real[0] ? 'ltk__corte' : undefined} aria-sort={orden.k === k ? (orden.baja ? 'descending' : 'ascending') : undefined}>
                    <button type="button" onClick={() => setOrden({ k, baja: orden.k === k ? !orden.baja : true })}>{metrica(k).corto ?? metrica(k).label}<span aria-hidden="true">{orden.k === k ? (orden.baja ? ' ↓' : ' ↑') : ''}</span></button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ver.map((r) => {
                const q = r.conjunto && lectura(r.conjunto, d.equilibrio.cpa, hoy);
                const abre = !!r.hijos?.length;
                return (
                  <tr key={r.id} data-nivel={r.nivel}>
                    <th scope="row">
                      <button type="button" className="ltk__fila" aria-expanded={abre ? abierto(r.id) : undefined} disabled={!abre && !r.ad} onClick={() => (r.ad ? setAd(r.ad) : alternar(r.id))}>
                        {r.ad ? <Miniatura src={r.ad.miniatura} /> : <i className={`ltk__flecha${abre ? '' : ' is-vacia'}`} aria-hidden="true" />}
                        <span><strong>{r.nombre}</strong>{q && <small className={`ltk__que is-${q.tono}`}>{q.titulo}</small>}{r.sub && (!q || r.nivel === 0) && <small>{r.sub}</small>}</span>
                      </button>
                    </th>
                    {dibujar(r.t)}
                  </tr>
                );
              })}
            </tbody>
            {!busca && <tfoot><tr><th scope="row">Total</th>{dibujar(d.actual)}</tr></tfoot>}
          </table>
        </div>
      )}
      <p className="muted neg__nota">
        {d.cuentas.map((c) => {
          const suyos = quietos.rechazados.filter((a) => a.account_id === c.id).map((a) => a.nombre).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
          return suyos.length ? `Rechazados por Meta en ${c.nombre}: ${suyos.join(', ')}. ` : '';
        })}
        {quietos.sinGasto > 0 && `${plural(quietos.sinGasto, 'anuncio', 'anuncios')} sin gasto en este período.`}
      </p>
      {editar && <Elegir titulo="Métricas de la tabla" grupos={[{ titulo: 'Lo que cuenta Meta', claves: COLUMNAS.meta }, { titulo: 'Lo que quedó de verdad', claves: COLUMNAS.real }]} elegidas={columnas} inicial={COLUMNAS_INICIALES} onChange={setColumnas} onClose={() => setEditar(false)} />}
      {ad && <Anuncio a={ad} d={d} total={d.actual.gasto} onClose={() => setAd(null)} />}
    </>
  );
}

const DEL_ANUNCIO: Clave[] = ['hold', 'ctr', 'cpc', 'cpm', 'porVisita', 'porPago', 'inician', 'compran', 'cpa', 'roasMeta'];
function Anuncio({ a, d, total, onClose }: { a: Fila; d: Datos; total: number; onClose: () => void }) {
  const t = sumar([a]);
  const curva = curvaAnuncio(t);
  const frec = d.alcance[a.ad_id];
  const pinta = (k: Clave) => { const v = valor(k, t, d); const s = tono(k, v, d); return <strong className={s ? `is-${s}` : undefined}>{escribir(k, v)}</strong>; };
  return (
    <Detalle titulo={a.nombre} onClose={onClose}>
      <div className="ltk__quien"><Miniatura src={a.miniatura} /><div><Estado estado={a.estado} /><p className="muted">{a.cuenta} · {a.campana} · {a.adset}</p></div></div>
      <dl className="ltk__cuatro">
        {(['gasto', 'adsVentas', 'roasReal', 'adsGanancia'] as Clave[]).map((k) => <div key={k}><dt>{metrica(k).corto ?? metrica(k).label}</dt><dd>{pinta(k)}</dd></div>)}
      </dl>
      {total > 0 && <p className="muted neg__nota">Se lleva el {fmt.pct(t.gasto / total, 0)} del gasto.{a.asignadas ? ` ${plural(a.asignadas, 'venta llegó', 'ventas llegaron')} sin el anuncio en el link y Meta se la asigna a este.` : ''}</p>}
      {t.v3s !== null && (
        <>
          <h3 className="section-title">Retención del video</h3>
          <p className="ltk__hook">{pinta('hook')} pasa los primeros 3 segundos. <span className="muted">Referencia: {referencia('hook', d)}.</span></p>
          {curva.length > 0 && <TimeChart area byIndex height={190} keys={curva.map((c) => c.paso)} keyLabel={(k) => k} series={[{ name: 'Siguen mirando', values: curva.map((c) => c.siguen) }]} format={(n) => fmt.pct(n)} label={`Cuánta gente sigue mirando ${a.nombre} en cada momento`} />}
        </>
      )}
      <h3 className="section-title">Del anuncio a la compra</h3>
      <dl className="ltk__cuenta">
        {([['Impresiones', t.impresiones], ['Clicks en el link', t.clicks], ['Visitas, según Meta', t.visitas], ['Vieron los planes, según la página', t.web_planes], ['Pagos iniciados, según Meta', t.pagos_iniciados], ['Ventas en Whop', t.ads_ventas]] as [string, number][]).map(([n, v]) => <div key={n}><dt>{n}</dt><dd>{fmt.num(v)}</dd></div>)}
      </dl>
      <h3 className="section-title">Métricas</h3>
      <dl className="ltk__cuenta">
        {DEL_ANUNCIO.map((k) => { const r = referencia(k, d); return <div key={k}><dt>{metrica(k).label}{r && <small>Referencia: {r}</small>}</dt><dd>{pinta(k)}</dd></div>; })}
        {frec && <div><dt>Frecuencia<small>{plural(frec.alcance, 'persona', 'personas')}</small></dt><dd><strong>{frec.frecuencia.toLocaleString('es-AR', { maximumFractionDigits: 2 })}</strong></dd></div>}
      </dl>
    </Detalle>
  );
}

