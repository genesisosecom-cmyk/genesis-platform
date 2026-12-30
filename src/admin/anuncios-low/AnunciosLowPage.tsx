/** Low ticket → Anuncios: del anuncio a la compra, y qué conjunto apagar o escalar. Los cálculos están en lectura.ts. */
import { useEffect, useState, type ReactNode } from 'react';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { relativeTime } from '../../lib/format';
import InfoTip from '../../components/InfoTip';
import { Selector } from '../campos/Selector';
import { TimeChart } from '../charts';
import { useAngosto } from '../charts/aura';
import { Kpi, Pill, State } from '../ui';
import { PERIODOS, actualizar, cargar, diaAr, type Datos, type Dia, type Origen, type Periodo } from './api';
import { REF, TRAMOS, conjuntos, filas, lectura, metricas, retencion, sumar, type Clave, type Conjunto, type Fila, type Metrica, type Tono } from './lectura';
import '../negocio/negocio.css';
import './anuncios.css';

const num = (n: number) => Math.round(n).toLocaleString('es-AR');
const usd = (n: number | null, d = 2) => (n === null ? '—' : `USD ${n.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })}`);
const pct = (n: number | null, d = 1) => (n === null ? '—' : `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: d })}%`);
const veces = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`);
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

export default function AnunciosLowPage() {
  const [periodo, setPeriodo] = useState<Periodo>('7');
  const { data, loading, error, reload } = useAsync(() => cargar(periodo), [periodo]);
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
  return (
    <div className="neg ltk">
      <div className="toolbar neg__bar">
        <div className="seg neg__seg" role="tablist" aria-label="Período">
          {PERIODOS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={periodo === k} className={`seg__opt${periodo === k ? ' is-on' : ''}`} onClick={() => setPeriodo(k)}>{l}</button>
          ))}
        </div>
      </div>
      <State loading={loading} error={error}>
        {data && <Vista d={data} hoy={diaAr()} acciones={(
          <button type="button" className="btn btn--ghost btn--sm" disabled={pidiendo} onClick={() => void pedir()}>{pidiendo ? 'Actualizando…' : 'Actualizar'}</button>
        )} falla={falla} />}
      </State>
    </div>
  );
}

/** La pantalla con los datos ya cargados. */
export function Vista({ d, hoy, acciones, falla }: { d: Datos; hoy: string; acciones?: ReactNode; falla?: string | null }) {
  const l = filas(d);
  const s = sumar(l);
  const eq = d.equilibrio.cpa;
  const m = metricas(s, eq);
  const total = d.origenes.reduce((a, o) => a + o.ventas, 0);
  const leido = d.cuentas.map((c) => c.ok_at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  const errores = d.cuentas.filter((c) => c.error);
  return (
    <>
      <div className="ltk__estado">
        <p className="muted">{leido ? `Meta: ${relativeTime(leido).toLowerCase()}. Se actualiza cada 20 minutos.` : 'Todavía no se leyó Meta.'}</p>
        {acciones}
      </div>
      {falla && <p className="ltk__error" role="alert">{falla}</p>}
      {errores.map((c) => <p key={c.id} className="ltk__error" role="alert">No se pudo leer la cuenta {c.nombre}. {c.ok_at ? 'Se ven los últimos números que llegaron.' : 'Sus campañas no están en estos números.'}</p>)}

      <div className="kpis kpis--4 neg__kpis">
        <Kpi label="Gasto" value={usd(s.meta.gasto)} hint={plural(l.filter((a) => a.meta.gasto > 0).length, 'anuncio con gasto', 'anuncios con gasto')} />
        <Kpi label="Ventas de anuncios" value={s.ventas.n} hint={total > s.ventas.n ? `${num(total)} en total, contando las que no vienen de anuncios` : 'Cobradas en Whop'} />
        <Kpi label="Costo por venta" value={usd(m.cpa.valor)} tone={m.cpa.tono ?? (s.meta.gasto > 0 && !s.ventas.n ? 'bad' : undefined)}
          hint={eq === null ? 'Falta una venta para saber el máximo' : `Hasta ${usd(eq)} no perdés plata`} />
        <Kpi label="ROAS" value={veces(m.roas.valor)} hint={`${usd(s.ventas.cobrado, 0)} cobrados`} />
      </div>

      <Conjuntos lista={conjuntos(l)} d={d} hoy={hoy} />
      <Recorrido d={d} suma={s} m={m} />
      <Diagnostico s={s} m={m} d={d} lista={conjuntos(l)} />
      <Evolucion dias={d.dias ?? []} />
      <div className="ltk__dos">
        <Origenes d={d} />
        <Video d={d} />
      </div>
      <Definiciones d={d} />
    </>
  );
}

/** Los pasos del anuncio a la compra, cada uno con su fuente. */
function Recorrido({ d, suma: s, m }: { d: Datos; suma: ReturnType<typeof sumar>; m: Record<Clave, Metrica> }) {
  const primero = TRAMOS.find((t) => m[t.clave].tono === 'bad');
  const visitasWeb = s.web.visitas;
  const pasos: { label: string; n: number; tasa: ReactNode; tono?: Tono; nota: string }[] = [
    { label: 'Impresiones', n: s.meta.impresiones, tasa: null, nota: 'Meta' },
    { label: 'Clicks en el link', n: s.meta.clicks, tasa: `${pct(m.ctr.valor)} de las impresiones`, tono: m.ctr.tono, nota: 'Meta' },
    { label: 'Visitas a la página', n: s.meta.visitas, tasa: `${pct(m.llegan.valor, 0)} de los clicks`, tono: m.llegan.tono, nota: `Meta. La página registró ${num(visitasWeb)}` },
    { label: 'Vieron los planes', n: s.web.planes, tasa: `${pct(visitasWeb ? s.web.planes / visitasWeb : null, 0)} de las que registró la página`, nota: 'La página' },
    { label: 'Pagos iniciados', n: s.meta.pagos_iniciados, tasa: `${pct(m.inician.valor)} de las visitas`, tono: m.inician.tono, nota: `Meta. La página registró ${num(s.web.pagos_iniciados)}` },
    { label: 'Compras', n: s.ventas.n, tasa: `${pct(m.compran.valor, 0)} de los pagos iniciados`, tono: m.compran.tono, nota: `Whop. Meta cuenta ${num(s.meta.compras)}` },
  ];
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Del anuncio a la compra</h2></div>
      {!s.meta.impresiones ? <p className="muted">Sin anuncios con impresiones en este período.</p> : (
        <>
          {primero && (
            <p className="ltk__primero"><strong>{primero.tramo} es lo primero para arreglar.</strong> {pct(m[primero.clave].valor)} {primero.que}, y la referencia es {pct(REF[primero.clave as 'hook'], 0)}.</p>
          )}
          <ol className="ltk__pasos">
            {pasos.map((p) => (
              <li key={p.label}>
                <span className="ltk__paso">{p.label}</span>
                <strong>{num(p.n)}</strong>
                <span className={`ltk__tasa${p.tono ? ` is-${p.tono}` : ''}`}>{p.tasa}</span>
                <span className="muted ltk__fuente">{p.nota}</span>
              </li>
            ))}
          </ol>
          {d.rechazados.n > 0 && <p className="muted neg__nota">Whop rechazó {plural(d.rechazados.n, 'pago', 'pagos')} en el período, contando todas las fuentes. {d.rechazados.recuperados ? `${plural(d.rechazados.recuperados, 'terminó pagando', 'terminaron pagando')} después.` : ''}</p>}
        </>
      )}
    </section>
  );
}

const BLANDAS: { clave: Clave; label: string; ref: string | null; f: (n: number | null) => string; tip: string }[] = [
  { clave: 'hook', label: 'Hook rate', ref: 'más de 30%', f: pct, tip: 'De cada 100 veces que se mostró el anuncio, cuántas llegaron a los 3 segundos.' },
  { clave: 'hold', label: 'Hold rate', ref: null, f: pct, tip: 'De cada 100 veces que se mostró, cuántas vieron 15 segundos o el video entero.' },
  { clave: 'ctr', label: 'CTR', ref: 'más de 1%', f: (n) => pct(n, 2), tip: 'De cada 100 veces que se mostró, cuántas terminaron en un click al link.' },
  { clave: 'cpc', label: 'Costo por click', ref: 'hasta USD 0,50', f: usd, tip: 'Gasto dividido los clicks en el link.' },
  { clave: 'cpm', label: 'CPM', ref: 'USD 5 a 12', f: usd, tip: 'Cuánto cuesta mostrar el anuncio mil veces.' },
  { clave: 'porVisita', label: 'Costo por visita', ref: 'hasta USD 0,70', f: usd, tip: 'Gasto dividido las visitas que cargaron la página, según Meta.' },
  { clave: 'porPago', label: 'Costo por pago iniciado', ref: null, f: usd, tip: 'Gasto dividido los pagos iniciados, según Meta.' },
];

function Diagnostico({ s, m, d, lista }: { s: ReturnType<typeof sumar>; m: Record<Clave, Metrica>; d: Datos; lista: Conjunto[] }) {
  if (!s.meta.impresiones) return null;
  // La frecuencia no se suma entre campañas: se muestra la del conjunto que más gastó.
  const lider = [...lista].sort((a, b) => b.suma.meta.gasto - a.suma.meta.gasto)[0];
  const frec = lider ? d.alcance[lider.id] : undefined;
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Métricas de los anuncios</h2></div>
      <dl className="ltk__blandas">
        {BLANDAS.map((b) => (
          <div key={b.clave}>
            <dt>{b.label}<InfoTip text={b.tip} label={`Qué es ${b.label}`} /></dt>
            <dd><strong className={m[b.clave].tono ? `is-${m[b.clave].tono}` : undefined}>{b.f(m[b.clave].valor)}</strong><span className="muted">{b.ref ? `Referencia: ${b.ref}` : 'Sin referencia'}</span></dd>
          </div>
        ))}
        <div>
          <dt>Frecuencia<InfoTip text="Cuántas veces vio el anuncio cada persona, en promedio. Mientras se testea no se usa para decidir." label="Qué es la frecuencia" /></dt>
          <dd><strong>{frec ? frec.frecuencia.toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '—'}</strong><span className="muted">{frec ? `${num(frec.alcance)} personas en ${lider.nombre}` : 'Sin datos'}</span></dd>
        </div>
      </dl>
      <p className="muted neg__nota">Estas métricas dicen dónde mirar. Lo que decide si un conjunto sigue es el costo por venta.</p>
    </section>
  );
}

const ORDEN = { gasto: 'Gasto', ventas: 'Ventas', hook: 'Hook rate', cpc: 'Costo por click', porPago: 'Costo por pago iniciado' } as const;

function Conjuntos({ lista, d, hoy }: { lista: Conjunto[]; d: Datos; hoy: string }) {
  const [orden, setOrden] = useState<keyof typeof ORDEN>('gasto');
  const visibles = lista.filter((c) => c.activo || c.suma.meta.gasto > 0);
  if (!visibles.length) return <section className="glass panel neg__sec"><p className="muted">No hay campañas de low ticket con gasto en este período. Se toman las que tienen "low ticket" en el nombre.</p></section>;
  return (
    <section className="ltk__conjuntos" aria-label="Campañas y conjuntos">
      {visibles.map((c, i) => <TarjetaConjunto key={c.id} c={c} d={d} hoy={hoy} orden={orden} setOrden={setOrden} abierto={i === 0} />)}
    </section>
  );
}

function TarjetaConjunto({ c, d, hoy, orden, setOrden, abierto }: { c: Conjunto; d: Datos; hoy: string; orden: keyof typeof ORDEN; setOrden: (o: keyof typeof ORDEN) => void; abierto: boolean }) {
  const angosto = useAngosto();
  const eq = d.equilibrio.cpa;
  const que = lectura(c, eq, hoy);
  const m = metricas(c.suma, eq);
  const valor = (a: Fila) => {
    if (orden === 'gasto') return a.meta.gasto;
    if (orden === 'ventas') return a.ventas.n * 1e6 + a.meta.gasto;
    const v = metricas(a, eq)[orden].valor;
    return v === null ? -Infinity : orden === 'hook' ? v : -v;
  };
  const conGasto = c.ads.filter((a) => a.meta.gasto > 0).sort((a, b) => valor(b) - valor(a));
  const rechazados = c.ads.filter((a) => a.estado === 'DISAPPROVED').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  const quietos = c.ads.length - conGasto.length - rechazados.filter((a) => !a.meta.gasto).length;
  return (
    <article className="glass panel ltk__conj">
      <header>
        <div className="ltk__nombre">
          <span className="muted">{c.campana}</span>
          <h2 className="panel__title">{c.nombre}</h2>
        </div>
        <Pill tone={que.tono}>{que.titulo}</Pill>
        <p>{que.texto}</p>
      </header>
      {(c.activo || c.suma.ventas.n > 0) && <dl className="ltk__resumen">
        <div><dt>Gasto</dt><dd>{usd(c.suma.meta.gasto)}</dd></div>
        <div><dt>Ventas</dt><dd>{num(c.suma.ventas.n)}</dd></div>
        <div><dt>Costo por venta</dt><dd className={m.cpa.tono ? `is-${m.cpa.tono}` : undefined}>{usd(m.cpa.valor)}</dd></div>
        <div><dt>ROAS</dt><dd>{veces(m.roas.valor)}</dd></div>
        <div className="ltk__presu"><dt>Presupuesto</dt><dd>{c.presupuesto === null ? '—' : `${usd(c.presupuesto, 0)} por día`}</dd></div>
      </dl>}
      {conGasto.length > 0 && (
        <details className="ltk__ads" open={abierto && !angosto}>
          <summary>{plural(conGasto.length, 'anuncio con gasto', 'anuncios con gasto')}</summary>
          {conGasto.length > 1 && (
            <div className="ltk__orden"><span className="muted">Ordenar por</span>
              <Selector aria-label="Ordenar anuncios por" value={orden} onChange={(e) => setOrden(e.target.value as keyof typeof ORDEN)}>
                {Object.entries(ORDEN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Selector>
            </div>
          )}
          <TablaAnuncios ads={conGasto} d={d} gasto={c.suma.meta.gasto} />
        </details>
      )}
      {(rechazados.length > 0 || quietos > 0) && (
        <p className="muted neg__nota">
          {rechazados.length > 0 && <>Rechazados por Meta: {rechazados.map((a) => a.nombre).join(', ')}. </>}
          {quietos > 0 && `${plural(quietos, 'anuncio', 'anuncios')} sin gasto en este período.`}
        </p>
      )}
    </article>
  );
}

const COLUMNAS: { label: string; f: (a: Fila, m: Record<Clave, Metrica>, d: Datos) => [ReactNode, Tono?]; clave?: boolean }[] = [
  { label: 'Ventas', clave: true, f: (a) => [num(a.ventas.n)] },
  { label: 'Costo por venta', clave: true, f: (_, m) => [usd(m.cpa.valor), m.cpa.tono] },
  { label: 'Costo por click', clave: true, f: (_, m) => [usd(m.cpc.valor), m.cpc.tono] },
  { label: 'Hook rate', clave: true, f: (_, m) => [pct(m.hook.valor), m.hook.tono] },
  { label: 'Hold rate', f: (_, m) => [pct(m.hold.valor)] },
  { label: 'CTR', f: (_, m) => [pct(m.ctr.valor, 2), m.ctr.tono] },
  { label: 'CPM', f: (_, m) => [usd(m.cpm.valor), m.cpm.tono] },
  { label: 'Impresiones', f: (a) => [num(a.meta.impresiones)] },
  { label: 'Clicks', f: (a) => [num(a.meta.clicks)] },
  { label: 'Visitas', f: (a) => [num(a.meta.visitas)] },
  { label: 'Costo por visita', f: (_, m) => [usd(m.porVisita.valor), m.porVisita.tono] },
  { label: 'Pagos iniciados', f: (a) => [num(a.meta.pagos_iniciados)] },
  { label: 'Costo por pago iniciado', f: (_, m) => [usd(m.porPago.valor)] },
  { label: 'ROAS', f: (_, m) => [veces(m.roas.valor)] },
  { label: 'Frecuencia', f: (a, _, d) => [d.alcance[a.ad_id]?.frecuencia.toLocaleString('es-AR', { maximumFractionDigits: 2 }) ?? '—'] },
];

function TablaAnuncios({ ads, d, gasto }: { ads: Fila[]; d: Datos; gasto: number }) {
  const [abiertos, setAbiertos] = useState<string[]>([]);
  return (
    <div className="ltk__scroll" tabIndex={0} role="region" aria-label="Métricas por anuncio">
      <table className="ltk__tabla">
        <thead><tr><th scope="col">Anuncio</th><th scope="col">Gasto</th>{COLUMNAS.map((c) => <th key={c.label} scope="col">{c.label}</th>)}</tr></thead>
        <tbody>
          {ads.map((a) => {
            const m = metricas(a, d.equilibrio.cpa);
            const ab = abiertos.includes(a.ad_id);
            return (
              <tr key={a.ad_id} className={ab ? 'is-abierto' : undefined}>
                <th scope="row">
                  <span className="ltk__ad"><Miniatura src={a.miniatura} /><span><strong>{a.nombre}</strong><small className="muted">{pct(gasto ? a.meta.gasto / gasto : 0, 0)} del gasto</small></span></span>
                </th>
                <td data-l="Gasto" className="ltk__gasto">{usd(a.meta.gasto)}</td>
                {COLUMNAS.map((c) => {
                  const [v, tono] = c.f(a, m, d);
                  return <td key={c.label} data-l={c.label} className={`${c.clave ? '' : 'ltk__mas'}${tono ? ` is-${tono}` : ''}`}>{v}</td>;
                })}
                <td className="ltk__ver"><button type="button" className="btn btn--ghost btn--sm" aria-expanded={ab} onClick={() => setAbiertos(ab ? abiertos.filter((x) => x !== a.ad_id) : [...abiertos, a.ad_id])}>{ab ? 'Ver menos' : `Ver todo de ${a.nombre}`}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Miniatura({ src }: { src: string | null }) {
  const [rota, setRota] = useState(false);
  if (!src || rota) return <span className="ltk__mini" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></svg></span>;
  return <img className="ltk__mini" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setRota(true)} />;
}

const SERIES: Record<string, { label: string; f: (x: Dia) => number | null; fmt: (n: number | null) => string }> = {
  gasto: { label: 'Gasto', f: (x) => x.gasto, fmt: usd },
  ventas: { label: 'Ventas de anuncios', f: (x) => x.ventas, fmt: (n) => (n === null ? '—' : num(n)) },
  cpa: { label: 'Costo por venta', f: (x) => (x.ventas ? x.gasto / x.ventas : null), fmt: usd },
  hook: { label: 'Hook rate', f: (x) => (x.v3s !== null && x.impresiones ? x.v3s / x.impresiones : null), fmt: pct },
  cpc: { label: 'Costo por click', f: (x) => (x.clicks ? x.gasto / x.clicks : null), fmt: usd },
  ctr: { label: 'CTR', f: (x) => (x.impresiones ? x.clicks / x.impresiones : null), fmt: (n) => pct(n, 2) },
  visita: { label: 'Costo por visita', f: (x) => (x.visitas ? x.gasto / x.visitas : null), fmt: usd },
  pagos: { label: 'Pagos iniciados', f: (x) => x.pagos_iniciados, fmt: (n) => (n === null ? '—' : num(n)) },
};
function Evolucion({ dias }: { dias: Dia[] }) {
  const [cual, setCual] = useState('gasto');
  if (dias.length < 2) return null;
  const s = SERIES[cual];
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head ltk__cab">
        <h2 className="panel__title">Día por día</h2>
        <Selector aria-label="Métrica del gráfico" value={cual} onChange={(e) => setCual(e.target.value)}>
          {Object.entries(SERIES).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}
        </Selector>
      </div>
      <TimeChart key={cual} area keys={dias.map((x) => x.dia)} series={[{ name: s.label, values: dias.map(s.f) }]} format={s.fmt} label={`${s.label} por día`} />
    </section>
  );
}

const ORIGEN: Record<Origen['origen'], string> = {
  anuncio: 'Anuncios', meta: 'Meta, sin saber qué anuncio', redes: 'Facebook o Instagram, sin anuncio', otro: 'Otro link', directo: 'Directo o sin dato',
};
function Origenes({ d }: { d: Datos }) {
  const total = d.origenes.reduce((s, o) => s + o.visitas, 0);
  const sin = d.origenes.filter((o) => o.origen !== 'anuncio').reduce((s, o) => s + o.visitas, 0);
  const max = Math.max(1, ...d.origenes.map((o) => o.visitas));
  const { revision, prueba, equipo } = d.afuera;
  const afuera = [revision && `${num(revision)} de los robots de revisión de Meta`, prueba && `${num(prueba)} de prueba`, equipo && `${num(equipo)} del equipo`].filter(Boolean);
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">De dónde viene la gente</h2></div>
      {!total && !d.origenes.length ? <p className="muted">Sin visitas en este período.</p> : (
        <>
          <p className="ltk__bajada">{sin ? `${num(sin)} de ${num(total)} visitas no traen el anuncio.` : 'Todas las visitas traen su anuncio.'}</p>
          <ul className="ltk__orig">
            {d.origenes.map((o) => (
              <li key={`${o.origen}${o.fuente ?? ''}`}>
                <span>{ORIGEN[o.origen]}{o.fuente ? ` (${o.fuente})` : ''}</span>
                <strong>{num(o.visitas)}</strong>
                <span className="neg__barra" aria-hidden="true"><i style={{ width: `${(o.visitas / max) * 100}%` }} /></span>
                <small className="muted">{plural(o.pagos_iniciados, 'inició el pago', 'iniciaron el pago')} · {plural(o.ventas, 'venta', 'ventas')}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      {afuera.length > 0 && <p className="muted neg__nota">Aparte, sin contar: {afuera.join(', ')}.</p>}
    </section>
  );
}

function Video({ d }: { d: Datos }) {
  const v = d.video;
  const curva = v?.curvas && v.duracion_seg ? retencion(v.curvas, v.duracion_seg) : [];
  const min = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const mitad = curva[Math.floor(curva.length / 2)];
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">Video de la página</h2></div>
      {!v ? (
        <p className="muted">{d.corridas.video && !d.corridas.video.ok ? `Todavía no se mide. ${d.corridas.video.detalle ?? ''}` : 'Sin reproducciones en este período.'}</p>
      ) : (
        <>
          <dl className="ltk__resumen ltk__vsl">
            <div><dt>Le dieron play</dt><dd>{pct(v.vistas ? v.plays / v.vistas : null, 0)}</dd></div>
            <div><dt>Llegó a la mitad</dt><dd>{pct(mitad?.siguen ?? null, 0)}</dd></div>
            <div><dt>Lo terminó</dt><dd>{pct(v.plays ? v.terminaron / v.plays : null, 0)}</dd></div>
          </dl>
          {curva.length > 0 && <TimeChart area byIndex height={200} keys={curva.map((c) => String(c.seg))} keyLabel={(k) => min(Number(k))} series={[{ name: 'Siguen mirando', values: curva.map((c) => c.siguen) }]} format={(n) => pct(n, 0)} label="Cuánta gente sigue mirando el video en cada momento" />}
          <p className="muted neg__nota">{plural(v.plays, 'reproducción', 'reproducciones')}, de todas las fuentes. Fuente: vTurb.</p>
        </>
      )}
    </section>
  );
}

function Definiciones({ d }: { d: Datos }) {
  const items: [string, string][] = [
    ['Whop o Meta: cuál mirar', 'Whop dice cuántas ventas hubo: es la plata que entró. Meta ayuda a saber de qué anuncio vino cada una cuando el link llegó sin ese dato. Por eso, para decidir se usan las ventas de Whop. Meta puede contar distinto: suma la compra hasta 7 días después del click o 1 después de ver el anuncio, y la anota en el día del anuncio.'],
    ['Ventas de anuncios', 'Primera compra de cada persona cobrada en Whop que vino de un anuncio, sin las del equipo. Si llegó de Meta pero sin el anuncio, va al que Meta le asigna.'],
    ['Costo por venta', `Gasto dividido ventas de anuncios. El máximo sale de lo que deja cada venta: lo cobrado menos la comisión de Whop, promedio de los últimos 30 días${d.equilibrio.ventas ? ` (${plural(d.equilibrio.ventas, 'venta', 'ventas')})` : ''}. No cuenta renovaciones.`],
    ['ROAS', 'Lo cobrado de las ventas de anuncios dividido el gasto.'],
    ['Visitas', 'Meta cuenta una visita cuando la página termina de cargar después del click. La página cuenta cada navegador que la abre, así que registra más: la misma persona puede abrirla dentro de Instagram y después en Chrome.'],
    ['Hook rate y hold rate', 'Hook: reproducciones de 3 segundos dividido impresiones. Hold: reproducciones de 15 segundos, o completas si dura menos, dividido impresiones.'],
    ['CTR y costo por click', 'Solo clicks en el link, no los likes ni los clicks en el perfil. La referencia del CTR cuenta una sola vez a cada persona y acá se cuentan todos los clicks, así que da un poco más alto.'],
    ['Apagar o escalar', 'Se decide por conjunto y con todo lo que lleva desde que arrancó. Los primeros 3 días no se toca. Desde el cuarto: si el costo por venta está por debajo del máximo, sigue; con USD 200 de gasto y rentable, se sube 20%; si lo pasa o no vendió, se apaga. Un anuncio se apaga solo si se lleva más del 80% del gasto y pierde.'],
    ['Referencias', 'Son las del cerebro de Genesis para Argentina, pensadas para e-commerce. El low ticket todavía no tiene las suyas.'],
  ];
  return (
    <details className="glass panel neg__defs">
      <summary>Cómo se calcula cada número</summary>
      <dl>{items.map(([t, x]) => <div key={t}><dt>{t}</dt><dd>{x}</dd></div>)}</dl>
    </details>
  );
}
