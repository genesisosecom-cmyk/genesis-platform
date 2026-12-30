import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Copy, External } from '../../components/Icons';
import { plataTotal, porMoneda } from '../negocio/api';
import { Kpi, Pill, State } from '../ui';
import { ACTIVAS, ARCHIVADAS, NOMBRE_LANDING, SITIO, TITULARES, conTitular, type Landing } from './catalogo';
import '../negocio/negocio.css';
import './landings.css';

/** Landings del low ticket: cuál vende más, con qué titular y quién compró. Qué landing es cuál: catalogo.ts */
interface Celda { landing: string; titular: string | null; visitas: number; oferta: number; clics: number }
interface Venta {
  id: number; whop_id: string; at: string; landing: string | null; titular: string | null; plan: string | null; amount: number | null;
  currency: string | null; email: string | null; utm: Record<string, string> | null; billing_reason: string | null; refunded_amount: number | null;
}
export interface Datos { celdas: Celda[]; ventas: Venta[]; acceso: Record<string, string> }

const PERIODOS = [['1', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['90', '90 días']] as const;
/** Antes de estas visitas, un porcentaje dice poco: todavía no se marca una ganadora. */
const MINIMO = 100;
const DIA = 86400000;
/** El primer testeo: desde acá se cuentan las archivadas. */
const INICIO = new Date('2026-12-01T03:00:00Z');

const ACCESO: Record<string, ReactNode> = {
  activado: <Pill tone="ok">Activado</Pill>,
  pagado: <Pill tone="warn">Todavía no entró</Pill>,
  baja: <Pill tone="bad">Baja</Pill>,
};
const num = (n: number) => n.toLocaleString('es-AR');
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%` : '—');
/** Una renovación no es una venta de la landing: la persona ya había comprado. */
const esNueva = (v: Venta) => !v.billing_reason || v.billing_reason === 'subscription_create' || v.billing_reason === 'one_time';

/** Días enteros de Argentina (UTC-3): «7 días» es hoy y los 6 anteriores, igual que en Inicio. */
function desdeHace(dias: number) {
  const hoy = Math.floor((Date.now() - 3 * 3600e3) / DIA) * DIA + 3 * 3600e3;
  return new Date(hoy - (dias - 1) * DIA);
}

// SOLO DEMO: datos inventados.
async function cargar(desde: Date): Promise<Datos> {
  const vieja = desde === INICIO, hoy = new URLSearchParams(location.search).get('caso') === 'cero';
  const c = (landing: string, titular: string | null, visitas: number, oferta: number, clics: number) => ({ landing, titular, visitas, oferta, clics });
  const celdas = vieja
    ? [c('vsl3', 't1', 412, 96, 38), c('vsl', 't1', 14, 3, 1), c('vsl2', 't2', 3, 1, 0), c('producto', null, 4, 2, 1), c('digital', null, 7, 2, 1)]
    : [c('vsl3', 't1', 412, 96, 38), c('vsl3', 't2', 398, 88, 41), c('vsl3', 't3', 405, 101, 45), ...(hoy ? [] : [c('checkout-completa', 't1', 201, 162, 31), c('checkout-completa', 't2', 188, 150, 27), c('checkout-completa', 't3', 195, 158, 36), c('checkout-corta', 't1', 30, 26, 5), c('checkout-corta', 't2', 27, 21, 3), c('checkout-corta', 't3', 29, 24, 6)])];
  const v = (id: number, landing: string | null, titular: string | null, plan: string) => ({ id, whop_id: `p${id}`, at: new Date(Date.now() - id * 5.3 * 3600e3).toISOString(), landing, titular, plan, amount: plan === 'pro' ? 78 : 49, currency: 'USD', email: `persona${id}@ejemplo.com`, utm: { utm_content: `Ad${(id % 5) + 1} - Nuevo` }, billing_reason: 'subscription_create', refunded_amount: 0 });
  const V: [string | null, string | null, string][] = [['checkout-completa', 't3', 'base'], ['vsl3', 't1', 'base'], ['checkout-completa', 't1', 'pro'], ['checkout-corta', 't3', 'base'], ['vsl3', 't3', 'pro'], ['checkout-completa', 't3', 'base'], ['vsl3', 't2', 'base'], [null, null, 'base'], ['checkout-completa', 't2', 'base'], ['vsl3', 't3', 'base'], ['checkout-completa', 't3', 'pro'], ['vsl3', 't1', 'base'], ['checkout-completa', 't1', 'base'], ['vsl3', 't3', 'pro'], ['checkout-corta', 't1', 'base'], ['vsl3', 't3', 'base'], ['checkout-completa', 't3', 'base'], ['checkout-completa', 't2', 'base']];
  const ventas = (vieja ? [v(1, 'digital', null, 'base')] : V.map((x, i) => v(i + 1, ...x)).filter((x) => !hoy || x.landing === 'vsl3')) as Venta[];
  return { celdas, ventas, acceso: Object.fromEntries(ventas.map((x, i) => [x.whop_id, i % 4 === 1 ? 'pagado' : 'activado'])) };
}
async function cargarReal(desde: Date): Promise<Datos> {
  const hasta = new Date(Date.now() + 60e3).toISOString();
  const [m, v] = await Promise.all([
    supabase.rpc('lp_matriz', { desde: desde.toISOString(), hasta }),
    supabase.from('lp_sales').select('id, whop_id, at, landing, titular, plan, amount, currency, email, utm, billing_reason, refunded_amount')
      .gte('at', desde.toISOString()).order('at', { ascending: false }).limit(1000),
  ]);
  if (m.error) throw new Error(m.error.message);
  if (v.error) throw new Error(v.error.message);
  const ventas = ((v.data ?? []) as Venta[]).filter(esNueva);
  // El acceso lo activa el comprador en /activar. Hace falta solo para las que se listan.
  const ultimas = ventas.slice(0, ULTIMAS).map((x) => x.whop_id);
  const a = ultimas.length ? await supabase.from('whop_access').select('payment_id, status').in('payment_id', ultimas) : { data: [], error: null };
  if (a.error) throw new Error(a.error.message);
  return {
    celdas: ((m.data ?? []) as Celda[]).map((c) => ({ landing: c.landing, titular: c.titular, visitas: Number(c.visitas), oferta: Number(c.oferta), clics: Number(c.clics) })),
    ventas,
    acceso: Object.fromEntries(((a.data ?? []) as { payment_id: string; status: string }[]).map((x) => [x.payment_id, x.status])),
  };
}
const ULTIMAS = 8;
void cargarReal;

interface Suma { visitas: number; oferta: number; clics: number; ventas: Venta[] }
function sumar(d: Datos, f: (x: { landing: string | null; titular: string | null }) => boolean): Suma {
  const c = d.celdas.filter(f);
  const t = (k: 'visitas' | 'oferta' | 'clics') => c.reduce((s, x) => s + x[k], 0);
  return { visitas: t('visitas'), oferta: t('oferta'), clics: t('clics'), ventas: d.ventas.filter(f) };
}
const cobrado = (v: Venta[]) => plataTotal(porMoneda(v.map((x) => ({ moneda: x.currency ?? 'USD', n: Number(x.amount ?? 0) - Number(x.refunded_amount ?? 0) })), (x) => x.n));
/** La que más vende por visita, solo entre las que ya tienen visitas para comparar. Con una sola no hay comparación. */
function ganadora(filas: { id: string; s: Suma }[]) {
  const listas = filas.filter((f) => f.s.visitas >= MINIMO);
  if (listas.length < 2) return null;
  const [a, b] = [...listas].sort((x, y) => y.s.ventas.length / y.s.visitas - x.s.ventas.length / x.s.visitas);
  return a.s.ventas.length / a.s.visitas > b.s.ventas.length / b.s.visitas ? a.id : null;
}

function BotonCopiar({ texto, label = 'Copiar link' }: { texto: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="btn btn--ghost btn--sm" onClick={() => void navigator.clipboard.writeText(texto).then(() => { setOk(true); window.setTimeout(() => setOk(false), 1800); }).catch(() => undefined)}>
      <Copy width={14} height={14} />{ok ? 'Copiado' : label}
    </button>
  );
}

export default function LandingsPage() {
  const [dias, setDias] = useState('30');
  const { data, loading, error, reload } = useAsync(() => cargar(desdeHace(Number(dias))), [dias]);
  useLiveReload(['lp_sales', 'whop_access'], reload, { delayMs: 2000 });
  return (
    <div className="neg lnd">
      <div className="toolbar neg__bar">
        <div className="seg neg__seg" role="tablist" aria-label="Período">
          {PERIODOS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={dias === k} className={`seg__opt${dias === k ? ' is-on' : ''}`} onClick={() => setDias(k)}>{l}</button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost neg__act" onClick={reload}>Actualizar</button>
      </div>
      <p className="muted" style={{ margin: '0 0 12px' }}>Datos de ejemplo</p>
      <State loading={loading} error={error}>{data && <Vista d={data} />}</State>
      <Archivadas />
    </div>
  );
}

/** La pantalla con los datos ya cargados. */
export function Vista({ d }: { d: Datos }) {
  const activa = (x: { landing: string | null }) => ACTIVAS.some((l) => l.id === x.landing);
  const total = sumar(d, activa);
  const filas = ACTIVAS.map((l) => ({ id: l.id, l, s: sumar(d, (x) => x.landing === l.id) }));
  const mejor = ganadora(filas);
  const deVisitas = (n: number) => (total.visitas ? `${pct(n, total.visitas)} de las visitas` : 'Todavía sin visitas');
  const directas = d.ventas.filter((v) => !v.landing).length;
  return (
    <>
      <div className="kpis kpis--4 neg__kpis">
        <Kpi label="Visitas" value={total.visitas} hint="En las landings activas" />
        <Kpi label="Empezaron a pagar" value={total.clics} hint={deVisitas(total.clics)} />
        <Kpi label="Ventas" value={total.ventas.length} tone={total.ventas.length ? 'ok' : undefined} hint={directas ? `Más ${num(directas)} por link directo de Whop` : deVisitas(total.ventas.length)} />
        <Kpi label="Ingresos" value={cobrado(total.ventas)} hint="Primer pago, sin renovaciones" />
      </div>

      <section className="glass panel lnd__link">
        <div>
          <h2 className="panel__title">Link para los anuncios</h2>
          <p className="muted"><strong>{SITIO.replace('https://', '')}</strong> reparte mitad y mitad entre las dos. A cada persona le queda fija la que le tocó.</p>
        </div>
        <BotonCopiar texto={SITIO} />
      </section>

      <section className="lnd__cards" aria-label="Landings activas">
        {filas.map((f) => <Tarjeta key={f.id} l={f.l} s={f.s} mejor={mejor === f.id} />)}
      </section>

      <Titulares d={d} />
      <Ultimas d={d} />
    </>
  );
}

function Tarjeta({ l, s, mejor }: { l: Landing; s: Suma; mejor: boolean }) {
  const pasos: [string, number][] = [['Visitas', s.visitas], ['Vieron los planes', s.oferta], ['Empezaron a pagar', s.clics], ['Compraron', s.ventas.length]];
  const pro = s.ventas.filter((v) => v.plan === 'pro').length;
  return (
    <article className={`glass panel lnd__card${mejor ? ' is-mejor' : ''}`}>
      <header>
        <h2 className="panel__title">{l.nombre}</h2>
        {mejor ? <Pill tone="ok">Vende más</Pill> : s.visitas > 0 && s.visitas < MINIMO ? <Pill tone="muted">Pocas visitas</Pill> : null}
        <p className="muted">{l.que}</p>
      </header>
      <div className="lnd__conv">
        {s.visitas ? <><strong>{pct(s.ventas.length, s.visitas)}</strong><span className="muted">de las visitas compra</span></> : <span className="muted">Todavía sin visitas</span>}
      </div>
      <ol className="lnd__pasos">
        {pasos.map(([label, n], i) => (
          <li key={label}>
            <span>{label}</span>
            <strong>{num(n)}</strong>
            <span className="muted">{i && s.visitas ? pct(n, s.visitas) : ''}</span>
            <span className="neg__barra" aria-hidden="true"><i style={{ width: `${s.visitas ? Math.min(100, (n / s.visitas) * 100) : 0}%`, minWidth: n ? undefined : 0 }} /></span>
          </li>
        ))}
      </ol>
      <p className="lnd__plata"><strong>{cobrado(s.ventas)}</strong> <span className="muted">{s.ventas.length ? `${num(s.ventas.length - pro)} de USD 49 · ${num(pro)} de USD 78` : 'Sin ventas en este período'}</span></p>
      <footer>
        <BotonCopiar texto={l.link} />
        <a className="btn btn--ghost btn--sm" href={l.link} target="_blank" rel="noreferrer"><External width={14} height={14} />Ver</a>
      </footer>
    </article>
  );
}

function Titulares({ d }: { d: Datos }) {
  const [cual, setCual] = useState('todas');
  const landing = ACTIVAS.find((l) => l.id === cual);
  const filas = TITULARES.map((t) => ({ ...t, s: sumar(d, (x) => x.titular === t.id && (landing ? x.landing === landing.id : ACTIVAS.some((l) => l.id === x.landing))) }));
  const mejor = ganadora(filas);
  const max = Math.max(...filas.map((f) => (f.s.visitas ? f.s.ventas.length / f.s.visitas : 0)));
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head lnd__head">
        <h2 className="panel__title">Qué titular vende más</h2>
        <div className="seg" role="tablist" aria-label="Landing">
          {[{ id: 'todas', nombre: 'Todas' }, ...ACTIVAS].map((l) => (
            <button key={l.id} type="button" role="tab" aria-selected={cual === l.id} className={`seg__opt${cual === l.id ? ' is-on' : ''}`} onClick={() => setCual(l.id)}>{l.nombre}</button>
          ))}
        </div>
      </div>
      <ol className="lnd__tits">
        {filas.map((f, i) => {
          const conv = f.s.visitas ? f.s.ventas.length / f.s.visitas : 0;
          return (
            <li key={f.id}>
              <div className="lnd__tit">
                <span className="muted">Titular {i + 1}{mejor === f.id && <> <Pill tone="ok">Vende más</Pill></>}</span>
                <p>{f.texto}</p>
              </div>
              <div className="lnd__titn">
                <strong>{f.s.visitas ? pct(f.s.ventas.length, f.s.visitas) : '0%'}</strong>
                <span className="muted">{num(f.s.visitas)} visitas · {num(f.s.clics)} empezaron a pagar · {num(f.s.ventas.length)} {f.s.ventas.length === 1 ? 'venta' : 'ventas'}</span>
                <span className="neg__barra" aria-hidden="true"><i style={{ width: `${max ? (conv / max) * 100 : 0}%`, minWidth: conv ? undefined : 0 }} /></span>
              </div>
              <BotonCopiar texto={conTitular(landing ? landing.link : SITIO, f.id)} label="Copiar con este titular" />
            </li>
          );
        })}
      </ol>
      <p className="muted neg__nota">A cada persona le toca uno al azar y le queda fijo.</p>
    </section>
  );
}

function Ultimas({ d }: { d: Datos }) {
  const filas = d.ventas.slice(0, ULTIMAS);
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Últimas ventas</h2><Link to="/admin/low-ticket/compradores" className="link">Ver compradores</Link></div>
      {!filas.length ? <p className="muted">Todavía no hay ventas en este período.</p> : (
        <div className="neg__tabla"><table className="table">
          <thead><tr><th>Quién</th><th>Landing</th><th>Plan</th><th>Anuncio</th><th>Acceso</th><th>Cuándo</th></tr></thead>
          <tbody>
            {filas.map((v) => (
              <tr key={v.id}>
                <td data-l="Quién" className="neg__mail">{v.email ?? '—'}</td>
                <td data-l="Landing">{v.landing ? NOMBRE_LANDING[v.landing] ?? v.landing : 'Link directo de Whop'}{v.titular && <span className="muted"> · T{v.titular.slice(1)}</span>}</td>
                <td data-l="Plan">{v.plan === 'pro' ? 'USD 78' : v.plan === 'base' ? 'USD 49' : '—'}</td>
                <td data-l="Anuncio" className="lnd__ad">{v.utm?.utm_content || v.utm?.utm_campaign || '—'}</td>
                <td data-l="Acceso">{d.acceso[v.whop_id] ? ACCESO[d.acceso[v.whop_id]] : '—'}</td>
                <td data-l="Cuándo" className="muted">{fmtDateTime(v.at)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

/** Testeos terminados. Cerrado de entrada; los números son los de toda su vida, no los del período. */
function Archivadas() {
  const [abierto, setAbierto] = useState(false);
  return (
    <details className="lnd__arch" onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary>Testeos archivados <span className="muted">{ARCHIVADAS.length}</span></summary>
      {abierto && <ListaArchivadas />}
    </details>
  );
}
function ListaArchivadas() {
  const { data, loading, error } = useAsync(() => cargar(INICIO), []);
  return (
    <State loading={loading} error={error}>{data && <TablaArchivadas d={data} />}</State>
  );
}
export function TablaArchivadas({ d }: { d: Datos }) {
  return (
    <div className="glass panel">
      <div className="neg__tabla"><table className="table">
        <thead><tr><th>Landing</th><th>Visitas</th><th>Vieron los planes</th><th>Empezaron a pagar</th><th>Ventas</th><th>Ingresos</th></tr></thead>
        <tbody>
          {ARCHIVADAS.map((l) => {
            const s = sumar(d, (x) => x.landing === l.id);
            return (
              <tr key={l.id}>
                <td data-l="Landing"><strong>{l.nombre}</strong></td>
                <td data-l="Visitas">{num(s.visitas)}</td>
                <td data-l="Vieron los planes">{num(s.oferta)}</td>
                <td data-l="Empezaron a pagar">{num(s.clics)}</td>
                <td data-l="Ventas">{num(s.ventas.length)}</td>
                <td data-l="Ingresos">{cobrado(s.ventas)}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <p className="muted neg__nota">Desde el primer testeo, el 17 de diciembre de 2026. No se borró ningún dato.</p>
    </div>
  );
}
