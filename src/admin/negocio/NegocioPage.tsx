import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { relativeTime } from '../../lib/format';
import { BarRank, TimeChart } from '../charts';
import { Kpi, Pill, State } from '../ui';
import {
  ALERTA, ALERTAS, CONEXION, CONEXIONES, LANDING, fetchPersonas, fetchResumen, lowActivo, nombreDe, pasoLabel, plata, plataTotal, porMoneda,
  type AlertaTipo, type Fuentes, type Ingreso, type Persona, type Resumen,
} from './api';
import './negocio.css';

const PERIODOS = [['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días'], ['90', '90 días'], ['todo', 'Todo']] as const;
type Periodo = (typeof PERIODOS)[number][0];
/** Primer cobro cargado en el admin: septiembre de 2026. */
const INICIO = new Date('2026-09-01T03:00:00Z');
const DIA = 86400000;

function rango(p: Periodo): [Date, Date] {
  const hasta = new Date();
  if (p === 'todo') return [INICIO, hasta];
  // Días enteros de Argentina (UTC-3, sin horario de verano): «7 días» es hoy y los 6 anteriores.
  const hoy = new Date(Math.floor((hasta.getTime() - 3 * 3600e3) / DIA) * DIA + 3 * 3600e3);
  return [new Date(hoy.getTime() - ((p === 'hoy' ? 1 : Number(p)) - 1) * DIA), hasta];
}

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%` : null);
const num = (n: number) => n.toLocaleString('es-AR');
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

interface DatosNegocio { r: Resumen; desde: Date; hasta: Date; personas: Persona[]; fuentes: Fuentes; periodo: Periodo }

/** Período arriba y los datos del negocio debajo: lo usan el Resumen de Negocio y el Inicio de Low ticket. */
function ConPeriodo({ children }: { children: (d: DatosNegocio) => ReactNode }) {
  const [periodo, setPeriodo] = useState<Periodo>('30');
  const resumen = useAsync(async () => {
    const [desde, hasta] = rango(periodo);
    return { r: await fetchResumen(desde, hasta), desde, hasta };
  }, [periodo]);
  const gente = useAsync(fetchPersonas, []);
  const reload = () => { resumen.reload(); gente.reload(); };
  useLiveReload(['lp_sales', 'whop_access', 'payments', 'clients'], reload, { delayMs: 2500 });

  return (
    <div className="neg">
      <div className="toolbar neg__bar">
        <div className="seg neg__seg" role="tablist" aria-label="Período">
          {PERIODOS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={periodo === k} className={`seg__opt${periodo === k ? ' is-on' : ''}`} onClick={() => setPeriodo(k)}>{l}</button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost neg__act" onClick={reload}>Actualizar</button>
      </div>
      <State loading={resumen.loading || gente.loading} error={resumen.error ?? gente.error}>
        {resumen.data && gente.data && children({ ...resumen.data, personas: gente.data.personas, fuentes: gente.data.fuentes, periodo })}
      </State>
    </div>
  );
}

/** Resumen de Negocio: toda la plata y la gente, mentoría y low ticket juntos. */
export default function NegocioPage() {
  return <ConPeriodo>{(d) => <Vista {...d} />}</ConPeriodo>;
}

/** Inicio del espacio Low ticket: ventas, embudo hasta el primer uso y de dónde viene cada compra. */
export function LowTicketPage() {
  return <ConPeriodo>{(d) => <VistaLow {...d} />}</ConPeriodo>;
}

/** Low ticket → Uso de la app: quién entró, qué conectó y en qué paso está su test. */
export function UsoAppPage() {
  const { data, loading, error, reload } = useAsync(fetchPersonas, []);
  useLiveReload(['whop_access', 'clients'], reload, { delayMs: 2500 });
  return (
    <div className="neg">
      <State loading={loading} error={error}>{data && <Uso gente={data.personas.filter((p) => !p.equipo)} />}</State>
    </div>
  );
}

function Vista({ r, desde, hasta, personas, fuentes, periodo }: DatosNegocio) {
  const en = (v: string | null | undefined) => !!v && new Date(v) >= desde && new Date(v) < hasta;
  const gente = useMemo(() => personas.filter((p) => !p.equipo), [personas]);

  const low = r.ingresos.filter((i) => i.origen === 'low_ticket');
  const neto = porMoneda(r.ingresos, (i) => i.cobrado - i.devuelto);
  const previo = porMoneda(r.ingresos, (i) => i.neto_previo);
  const ventas = low.reduce((s, i) => s + i.primeros, 0);
  const renovaciones = low.reduce((s, i) => s + i.pagos - i.primeros, 0);

  const activos = gente.filter(lowActivo);
  const mentoria = gente.filter((p) => p.mentoria?.estado === 'activo');
  // Lo que se cobra cada 4 semanas si nadie se va: la última cuota de cada suscripción viva que no pidió la baja.
  const ciclo = porMoneda(activos.filter((p) => !p.low!.cancela && p.low!.cuota).map((p) => ({ moneda: p.low!.moneda ?? 'USD', v: p.low!.cuota! })), (x) => x.v);
  const bajas = gente.filter((p) => p.low?.estado === 'baja');
  const bajasPeriodo = bajas.filter((p) => en(p.low!.baja_at));
  const alInicio = gente.filter((p) => p.low?.primera && new Date(p.low.primera) < desde && (p.low.estado !== 'baja' || (p.low.baja_at && new Date(p.low.baja_at) >= desde)));
  const devoluciones = low.reduce((s, i) => s + i.devoluciones, 0);
  const contracargos = low.reduce((s, i) => s + i.contracargos, 0);

  const pagaron = gente.filter((p) => p.ltv.length);
  const ltvDe = (f: (p: Persona) => boolean, campo: 'ltv' | 'low_ticket' | 'mentoria') => {
    const filas = pagaron.filter(f).flatMap((p) => p.ltv.filter((l) => campo === 'ltv' || l[campo] !== 0 || (campo === 'low_ticket' && p.low?.moneda === l.moneda)));
    const n = new Map<string, number>();
    filas.forEach((l) => n.set(l.moneda, (n.get(l.moneda) ?? 0) + 1));
    const t = porMoneda(filas, (l) => l[campo]).map(([m, v]) => [m, Math.round((v / n.get(m)!) * 100) / 100] as [string, number]);
    return t.length ? plataTotal(t) : null;
  };

  return (
    <>
      <div className="kpis kpis--4 neg__kpis">
        <Kpi label="Ingresos netos" value={plataTotal(neto)} tone={neto.some(([, n]) => n > 0) ? 'ok' : undefined} hint={periodo === 'todo' ? 'Mentoría y low ticket' : `Antes: ${plataTotal(previo)}`} />
        <Kpi label="Ventas del low ticket" value={ventas} hint={renovaciones ? `Más ${plural(renovaciones, 'renovación', 'renovaciones')}` : `${pct(ventas, r.visitas.visitas) ?? 'Sin'} ${r.visitas.visitas ? 'de las visitas' : 'visitas'}`} />
        <Kpi label="Activos hoy" value={activos.length} hint={`Low ticket · ${mentoria.length} en mentoría`} />
        <Kpi label="Se renueva cada 4 semanas" value={plataTotal(ciclo)} hint={`${plural(activos.length, 'suscripción', 'suscripciones')}`} />
        <Kpi label="LTV promedio" value={ltvDe(() => true, 'ltv') ?? 'Sin datos'} hint={<>Low ticket: {ltvDe((p) => !!p.low, 'low_ticket') ?? 'sin datos'} · Mentoría: {ltvDe((p) => !!p.mentoria, 'mentoria') ?? 'sin datos'}</>} />
        <Kpi label="Bajas" value={fuentes.fecha_baja ? bajasPeriodo.length : bajas.length ? bajas.length : 0} tone={bajasPeriodo.length ? 'warn' : undefined}
          hint={!fuentes.fecha_baja ? 'En total: todavía no se guarda la fecha' : alInicio.length ? `${pct(bajasPeriodo.length, alInicio.length)} de ${alInicio.length} al empezar` : 'Sin suscriptores al empezar el período'} />
        <Kpi label="Reembolsos" value={fuentes.reembolsos ? devoluciones : 'Sin datos'} tone={devoluciones || contracargos ? 'bad' : undefined}
          hint={fuentes.reembolsos ? `${plataTotal(porMoneda(low, (i) => i.devuelto))} · ${plural(contracargos, 'contracargo', 'contracargos')}` : 'Whop todavía no los avisa acá'} />
        <Kpi label="Pagos rechazados" value={fuentes.rechazos ? r.rechazos : 'Sin datos'} tone={r.rechazos ? 'bad' : undefined} hint={fuentes.rechazos ? 'Intentos del período' : 'Whop todavía no los avisa acá'} />
      </div>
      {r.equipo.pagos > 0 && <p className="muted neg__nota">Aparte, sin contar en estos números: {plural(r.equipo.pagos, 'pago', 'pagos')} de cuentas del equipo ({plata(r.equipo.usd)}).</p>}

      <Alertas gente={gente} fuentes={fuentes} />
      <Evolucion r={r} que="cobrado" />
      <Desglose r={r} />
      <Definiciones />
    </>
  );
}

function VistaLow({ r, desde, hasta, personas, fuentes, periodo }: DatosNegocio) {
  const en = (v: string | null | undefined) => !!v && new Date(v) >= desde && new Date(v) < hasta;
  const gente = useMemo(() => personas.filter((p) => !p.equipo), [personas]);
  const low = r.ingresos.filter((i) => i.origen === 'low_ticket');
  const neto = porMoneda(low, (i) => i.cobrado - i.devuelto);
  const ventas = low.reduce((s, i) => s + i.primeros, 0);
  const renovaciones = low.reduce((s, i) => s + i.pagos - i.primeros, 0);
  const activos = gente.filter(lowActivo);
  const bajas = gente.filter((p) => p.low?.estado === 'baja');
  const bajasPeriodo = fuentes.fecha_baja ? bajas.filter((p) => en(p.low!.baja_at)) : bajas;
  return (
    <>
      <div className="kpis kpis--4 neg__kpis">
        <Kpi label="Ventas" value={ventas} hint={renovaciones ? `Más ${plural(renovaciones, 'renovación', 'renovaciones')}` : `${pct(ventas, r.visitas.visitas) ?? 'Sin'} ${r.visitas.visitas ? 'de las visitas' : 'visitas'}`} />
        <Kpi label="Ingresos netos" value={plataTotal(neto)} tone={neto.some(([, n]) => n > 0) ? 'ok' : undefined} hint={periodo === 'todo' ? 'Desde el primer cobro' : `Antes: ${plataTotal(porMoneda(low, (i) => i.neto_previo))}`} />
        <Kpi label="Activos hoy" value={activos.length} hint="Con la suscripción paga" />
        <Kpi label="Bajas" value={bajasPeriodo.length} tone={bajasPeriodo.length ? 'warn' : undefined} hint={fuentes.fecha_baja ? 'En este período' : 'En total: todavía no se guarda la fecha'} />
      </div>
      <Embudo r={r} gente={gente} en={en} fuentes={fuentes} desde={desde} />
      <Evolucion r={r} que="visitas" />
      <Origenes r={r} />
    </>
  );
}

// ---------- Alertas ----------
function Alertas({ gente, fuentes }: { gente: Persona[]; fuentes: { rechazos: boolean; reembolsos: boolean } }) {
  const filas = gente.flatMap((p) => p.alertas.map((a) => ({ p, ...a })));
  const cuantas = (t: AlertaTipo) => filas.filter((f) => f.tipo === t).length;
  const tipos = ALERTAS.filter(cuantas);
  const orden = [...filas].sort((a, b) => ALERTAS.indexOf(a.tipo) - ALERTAS.indexOf(b.tipo) || (b.at ?? '').localeCompare(a.at ?? ''));
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head">
        <h2 className="panel__title">Para resolver</h2>
        {filas.length > 0 && <Link to="/admin/personas?alerta=todas" className="link">Ver todas</Link>}
      </div>
      {!filas.length && <p className="muted">Nadie necesita nada ahora.{fuentes.rechazos && fuentes.reembolsos ? '' : ' Whop todavía no avisa acá los pagos rechazados ni los reembolsos: miralos en Whop.'}</p>}
      {tipos.length > 0 && (
        <div className="neg__chips">
          {tipos.map((t) => (
            <Link key={t} to={`/admin/personas?alerta=${t}`} className="neg__chip" title={ALERTA[t].que}>
              <Pill tone={ALERTA[t].tone}>{cuantas(t)}</Pill> {ALERTA[t].label}
            </Link>
          ))}
        </div>
      )}
      <ul className="mini-list">
        {orden.slice(0, 6).map((f) => (
          <li key={`${f.p.clave}-${f.tipo}`}>
            <Link to={`/admin/personas/${f.p.clave}`} className="mini-list__item">
              <span className="neg__quien"><strong>{nombreDe(f.p)}</strong><span className="muted">{ALERTA[f.tipo].label}</span></span>
              <span className="muted neg__cuando">{f.at ? relativeTime(f.at) : ''}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Embudo ----------
function Embudo({ r, gente, en, fuentes, desde }: { r: Resumen; gente: Persona[]; en: (v: string | null | undefined) => boolean; fuentes: Fuentes; desde: Date }) {
  // De pago para abajo se sigue a las mismas personas: las que compraron por primera vez en el período.
  const compraron = gente.filter((p) => en(p.low?.primera));
  const pasos = [
    { label: 'Visitó la landing', n: r.visitas.visitas },
    { label: 'Llegó a la oferta', n: r.visitas.oferta },
    { label: 'Tocó comprar', n: r.visitas.clics },
    { label: 'Pagó', n: compraron.length },
    { label: 'Creó su cuenta', n: compraron.filter((p) => p.low!.activado).length },
    { label: 'Bajó la app', n: compraron.filter((p) => p.app.bajadas > 0 || p.app.abierta_at).length },
    { label: 'La usó', n: compraron.filter((p) => p.uso.primero).length },
  ];
  const max = Math.max(1, ...pasos.map((p) => p.n));
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head">
        <h2 className="panel__title">De la visita al primer uso</h2>
        <Link to="/admin/landings" className="link">Ver por landing</Link>
      </div>
      <ol className="neg__embudo">
        {pasos.map((p, i) => {
          const antes = i ? pasos[i - 1].n : 0;
          return (
            <li key={p.label}>
              <span className="neg__paso">{p.label}</span>
              <span className="neg__barra" aria-hidden="true"><i style={{ width: `${(p.n / max) * 100}%` }} /></span>
              <strong>{num(p.n)}</strong>
              <span className="muted neg__pct">{i === 0 ? '' : p.n > antes ? '' : pct(p.n, antes) ?? '—'}</span>
            </li>
          );
        })}
      </ol>
      <p className="muted neg__nota">
        Cada porcentaje es sobre el paso anterior. Visitas, oferta y clics se cuentan una vez por navegador, con las del equipo incluidas.
        {fuentes.primera_visita && new Date(fuentes.primera_visita) > desde ? ` Se miden desde el ${new Date(fuentes.primera_visita).toLocaleDateString('es-AR')}.` : ''}
      </p>
    </section>
  );
}

// ---------- Evolución ----------
function Evolucion({ r, que }: { r: Resumen; que: 'cobrado' | 'visitas' }) {
  // Más de 60 días se agrupan de a 7 para que se lea.
  const paso = r.dias.length > 60 ? 7 : 1;
  const grupos: Resumen['dias'][] = [];
  for (let i = r.dias.length; i > 0; i -= paso) grupos.unshift(r.dias.slice(Math.max(0, i - paso), i));
  const keys = grupos.map((g) => g[0].dia);
  const suma = (f: (d: Resumen['dias'][number]) => number) => grupos.map((g) => g.reduce((s, d) => s + Number(f(d)), 0));
  if (keys.length < 2) return null;
  const cada = paso === 7 ? 'Por semana' : 'Por día';
  return que === 'cobrado' ? (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Cobrado</h2><span className="muted">{cada} · USD</span></div>
      <TimeChart keys={keys} series={[{ name: 'Low ticket', values: suma((d) => d.low) }, { name: 'Mentoría', values: suma((d) => d.mentoria) }]} format={(v) => plata(v ?? 0)} label="Cobrado en dólares, low ticket y mentoría" />
    </section>
  ) : (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Visitas y ventas</h2><span className="muted">{cada}</span></div>
      <TimeChart keys={keys} series={[{ name: 'Visitas', values: suma((d) => d.visitas), color: 'var(--chart-2)' }, { name: 'Ventas', values: suma((d) => d.ventas), color: 'var(--chart-1)' }]} format={(v) => num(v ?? 0)} label="Visitas a las landings y ventas del low ticket" />
    </section>
  );
}

// ---------- Ingresos por origen ----------
const ORIGEN: Record<Ingreso['origen'], string> = { low_ticket: 'Low ticket', mentoria: 'Mentoría', whop_otro: 'Otras compras en Whop' };
function Desglose({ r }: { r: Resumen }) {
  const filas = r.ingresos.filter((i) => i.pagos || i.devuelto);
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Ingresos por producto</h2><Link to="/admin/finanzas" className="link">Ver finanzas</Link></div>
      {!filas.length ? <p className="muted">No entró ningún pago en este período.</p> : (
        <div className="neg__tabla"><table className="table">
          <thead><tr><th>Producto</th><th>Pagos</th><th>Cobrado</th><th>Devuelto</th><th>Comisión de Whop</th><th>Neto</th></tr></thead>
          <tbody>
            {filas.map((i) => (
              <tr key={`${i.origen}-${i.moneda}`}>
                <td data-l="Producto"><strong>{ORIGEN[i.origen]}</strong></td>
                <td data-l="Pagos">{i.pagos}</td>
                <td data-l="Cobrado">{plata(i.cobrado, i.moneda)}</td>
                <td data-l="Devuelto">{i.devuelto ? plata(i.devuelto, i.moneda) : <span className="muted">—</span>}</td>
                <td data-l="Comisión de Whop">{i.origen === 'mentoria' ? <span className="muted">No pasa por Whop</span> : i.comision == null ? <span className="muted">Sin datos</span> : plata(i.comision, i.moneda)}</td>
                <td data-l="Neto"><strong>{plata(i.cobrado - i.devuelto - (i.comision ?? 0), i.moneda)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {r.duplicados > 0 && <p className="muted neg__nota">{plural(r.duplicados, 'cobro de Whop ya estaba cargado', 'cobros de Whop ya estaban cargados')} como cuota de la mentoría y se cuenta una sola vez.</p>}
    </section>
  );
}

function Origenes({ r }: { r: Resumen }) {
  if (!r.origenes.length) return null;
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">De dónde vienen las ventas</h2><span className="muted">Primera compra de cada persona</span></div>
      <div className="neg__tabla"><table className="table">
        <thead><tr><th>Landing</th><th>Titular</th><th>Fuente</th><th>Campaña</th><th>Anuncio</th><th>Ventas</th><th>Ingresos</th></tr></thead>
        <tbody>
          {r.origenes.map((o, i) => (
            <tr key={i}>
              <td data-l="Landing">{o.landing ? LANDING[o.landing] ?? o.landing : 'Link directo de Whop'}</td>
              <td data-l="Titular">{o.titular ? `Versión ${o.titular.slice(1)}` : '—'}</td>
              <td data-l="Fuente">{o.fuente ?? '—'}</td>
              <td data-l="Campaña">{o.campana ?? '—'}</td>
              <td data-l="Anuncio">{o.anuncio ?? '—'}</td>
              <td data-l="Ventas">{o.ventas}</td>
              <td data-l="Ingresos">{plata(o.neto, o.moneda)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

// ---------- Uso ----------
function Uso({ gente }: { gente: Persona[] }) {
  const [quien, setQuien] = useState<'low' | 'todos'>(() => (gente.some(lowActivo) ? 'low' : 'todos'));
  const base = gente.filter((p) => p.cuenta === 'activa' || p.cuenta === 'clave_temporal').filter((p) => quien === 'todos' || lowActivo(p));
  const dias = (p: Persona) => (p.ultima_actividad ? (Date.now() - new Date(p.ultima_actividad).getTime()) / DIA : Infinity);
  const tests = base.filter((p) => p.uso.tests > 0);
  const pasos = [...new Set(tests.map((p) => p.uso.paso ?? ''))].map((k) => ({ label: pasoLabel(k || null), value: tests.filter((p) => (p.uso.paso ?? '') === k).length })).sort((a, b) => b.value - a.value);
  const filas = (xs: [string, number][]) => xs.map(([label, value]) => ({ label, value }));
  const panel = (titulo: string, cuerpo: ReactNode) => <section className="glass panel"><h2 className="panel__title">{titulo}</h2>{cuerpo}</section>;
  return (
    <>
      <div className="panel__head neg__titulo">
        <h2 className="section-title">Quién la está usando</h2>
        <div className="seg" role="tablist" aria-label="De quién">
          {([['low', 'Low ticket'], ['todos', 'Todos']] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={quien === k} className={`seg__opt${quien === k ? ' is-on' : ''}`} onClick={() => setQuien(k)}>{l}</button>
          ))}
        </div>
      </div>
      {!base.length ? <p className="muted">Todavía no hay cuentas del low ticket con acceso.</p> : (
        <div className="neg__uso">
          {panel(`Última vez que entraron · ${plural(base.length, 'cuenta', 'cuentas')}`, <BarRank total={base.length} max={base.length} color="var(--chart-2)" rows={filas([
            ['Últimas 24 horas', base.filter((p) => dias(p) < 1).length],
            ['Esta semana', base.filter((p) => dias(p) >= 1 && dias(p) < 7).length],
            ['Este mes', base.filter((p) => dias(p) >= 7 && dias(p) < 30).length],
            ['Hace más de un mes', base.filter((p) => dias(p) >= 30 && dias(p) < Infinity).length],
            ['Nunca entraron', base.filter((p) => dias(p) === Infinity).length],
          ])} />)}
          {panel('Conexiones hechas', <BarRank total={base.length} max={base.length} color="var(--chart-3)" rows={CONEXIONES.map((c) => ({ label: CONEXION[c], value: base.filter((p) => p.conexiones[c] === 'conectado').length }))} />)}
          {panel('App de escritorio', <BarRank total={base.length} max={base.length} color="var(--chart-1)" rows={filas([
            ['La bajaron', base.filter((p) => p.app.bajadas > 0).length],
            ['La abrieron', base.filter((p) => p.app.abierta_at).length],
            ['Usaron un agente', base.filter((p) => p.uso.mensajes > 0).length],
            ['Empezaron un test', tests.length],
          ])} />)}
          {panel('En qué paso está su test', pasos.length ? <BarRank rows={pasos} color="var(--chart-5)" /> : <p className="muted">Todavía nadie empezó un test.</p>)}
        </div>
      )}
    </>
  );
}

// ---------- Cómo se calcula ----------
function Definiciones() {
  const D: [string, string][] = [
    ['Ingresos netos', 'Lo que se cobró en el período menos lo que se devolvió en el período, por moneda. Incluye la mentoría (cuotas marcadas como pagadas) y el low ticket (pagos que avisa Whop). La comisión de Whop se ve aparte, en Ingresos por producto.'],
    ['LTV', 'Todo lo que pagó una persona desde que llegó, menos lo que se le devolvió. Suma mentoría y low ticket de la misma persona, que se une por su cuenta del campus o por su mail. El promedio es sobre las personas que pagaron algo.'],
    ['Activos', 'Personas con la suscripción del low ticket paga y sin baja. Mentoría: clientes en estado activo.'],
    ['Se renueva cada 4 semanas', 'La última cuota de cada suscripción activa, sin las que ya pidieron la baja. Es lo que entra en un ciclo si nadie más se va.'],
    ['Bajas', 'Suscripciones que se cancelaron o vencieron en el período. El porcentaje es sobre las que estaban activas al empezar.'],
    ['Reembolsos y contracargos', 'Pagos del low ticket que se devolvieron o que el comprador desconoció. Un contracargo perdido se resta como devolución.'],
    ['Bajó la app', 'Usó su link de descarga o abrió la app con su cuenta.'],
    ['La usó', 'Empezó un test o le escribió a un agente. El contenido de los chats no se muestra en ningún lado.'],
  ];
  return (
    <details className="glass panel neg__defs">
      <summary>Cómo se calcula cada número</summary>
      <dl>{D.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
    </details>
  );
}
