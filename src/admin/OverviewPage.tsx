import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveReload } from '../lib/realtime';
import { useAsync } from '../lib/useAsync';
import { supabase, unwrap } from '../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { fetchAllProgress, fetchClients, fetchForms, fetchPayments, fetchProfiles, fetchResponses, paymentStatus } from './api';
import { summarizeProgress } from '../progress/ProgressContext';
import { useContent } from '../content/ContentContext';
import { AnimatedValue, Pill, State } from './ui';
import { fmtDate, fmtDateTime, fmtMoney, todayISO } from '../lib/format';
import { useFunnels } from '../funnels/FunnelContext';
import FunnelOverviewSection from './funnel/FunnelOverviewSection';
import { Rings, TimeChart } from './charts';
import { fetchPeople, fetchPhases, fetchTasks, type TaskPerson } from './tasks/api';
import TaskModal from './tasks/TaskModal';
import type { Expense } from './finance/compute';
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Calendar, ChevronDown, Help, Mic, Plus } from '../components/Icons';

/* =====================================================================
   Inicio del panel: saludo con el resultado del período (hero de color),
   las tareas de hoy, «lo que lo explica» (KPIs con sparkline) y el detalle.
   ===================================================================== */

const fetchExpenses = async () =>
  (unwrap(await supabase.from('expenses').select('*')) as Expense[]).map((e) => ({ ...e, amount: Number(e.amount ?? 0) }));

const loadHome = () =>
  Promise.all([fetchProfiles(), fetchAllProgress(), fetchResponses(), fetchForms(), fetchClients(), fetchPayments(), fetchExpenses(), fetchTasks(), fetchPeople(), fetchPhases()]);
type HomeData = Awaited<ReturnType<typeof loadHome>>;

/* ---------- Fechas y períodos ---------- */
const DAY = 86400000;
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fromISO = (s: string) => new Date(`${s}T00:00:00`);
const addDays = (s: string, n: number) => iso(new Date(fromISO(s).getTime() + n * DAY));
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

type PeriodKey = '7' | '14' | '30' | 'mes';
const PERIODS: { key: PeriodKey; label: string; vs: string; short: string }[] = [
  { key: '7', label: 'Últimos 7 días', vs: 'vs los 7 días anteriores', short: 'últimos 7 días' },
  { key: '14', label: 'Últimos 14 días', vs: 'vs los 14 días anteriores', short: 'últimos 14 días' },
  { key: '30', label: 'Últimos 30 días', vs: 'vs los 30 días anteriores', short: 'últimos 30 días' },
  { key: 'mes', label: 'Este mes', vs: 'vs el mismo tramo del mes pasado', short: 'este mes' },
];

interface Range { from: string; to: string; days: string[] }
function ranges(key: PeriodKey, today: string): { cur: Range; prev: Range } {
  const mk = (from: string, to: string): Range => {
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    return { from, to, days };
  };
  if (key === 'mes') {
    const from = `${today.slice(0, 7)}-01`;
    const n = Number(today.slice(8, 10));
    const pm = new Date(fromISO(from).getFullYear(), fromISO(from).getMonth() - 1, 1);
    const pFrom = iso(pm);
    const pLast = new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate();
    return { cur: mk(from, today), prev: mk(pFrom, `${pFrom.slice(0, 8)}${String(Math.min(n, pLast)).padStart(2, '0')}`) };
  }
  const n = Number(key);
  const from = addDays(today, -(n - 1));
  return { cur: mk(from, today), prev: mk(addDays(from, -n), addDays(from, -1)) };
}
const inRange = (d: string | null | undefined, r: Range) => Boolean(d && d.slice(0, 10) >= r.from && d.slice(0, 10) <= r.to);
const rangeLabel = (r: Range) => {
  const [, fm, fd] = r.from.split('-').map(Number);
  const [, tm, td] = r.to.split('-').map(Number);
  return fm === tm ? `${fd} al ${td} de ${MONTHS[tm - 1]}` : `${fd} de ${MONTHS[fm - 1]} al ${td} de ${MONTHS[tm - 1]}`;
};

/* ---------- Formatos ---------- */
const nf1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const money = (v: number) => nf0.format(Math.round(v));
const pct = (v: number) => `${nf1.format(v)}%`;
/** Variación porcentual; null si antes era 0. */
const change = (now: number, before: number) => (before ? ((now - before) / Math.abs(before)) * 100 : null);
const isUSD = (c: string | null | undefined) => (c ?? 'USD').toUpperCase() === 'USD';

/* =====================================================================
   Página
   ===================================================================== */
export default function OverviewPage() {
  const { data, loading, error, reload } = useAsync(loadHome, []);
  useLiveReload(['form_responses', 'payments', 'clients', 'tasks', 'expenses'], reload, { delayMs: 2000 });
  return (
    <State loading={loading} error={error}>
      {data && <Home data={data} reload={reload} />}
    </State>
  );
}

function Home({ data, reload }: { data: HomeData; reload: () => void }) {
  const [profiles, progress, responses, forms, clients, payments, expenses, tasks, people, phases] = data;
  const { profile } = useAuth();
  const { modules } = useContent();
  const { funnels } = useFunnels();
  const [period, setPeriod] = useState<PeriodKey>('7');
  const today = todayISO();
  const { cur, prev } = useMemo(() => ranges(period, today), [period, today]);
  const P = PERIODS.find((p) => p.key === period)!;

  /* ---------- Números del período ---------- */
  const calc = (r: Range) => {
    const paid = payments.filter((p) => isUSD(p.currency) && inRange(p.paid_at, r));
    const cobrado = paid.reduce((s, p) => s + Number(p.amount), 0);
    const exp = expenses.filter((e) => isUSD(e.currency) && inRange(e.date, r));
    const pauta = exp.filter((e) => e.category === 'Publicidad').reduce((s, e) => s + e.amount, 0);
    const otros = exp.filter((e) => e.category !== 'Publicidad').reduce((s, e) => s + e.amount, 0);
    const nuevos = clients.filter((c) => inRange(c.start_date ?? c.created_at, r));
    const nuevosIds = new Set(nuevos.map((c) => c.id));
    const cuotas = paid.filter((p) => p.kind !== 'upsell' && (p.installment_number ?? 1) > 1);
    const upsells = paid.filter((p) => p.kind === 'upsell');
    const resp = responses.filter((x) => inRange(x.submitted_at, r));
    const perDay = <T,>(rows: T[], date: (x: T) => string | null | undefined, val: (x: T) => number = () => 1) =>
      r.days.map((d) => rows.filter((x) => date(x)?.slice(0, 10) === d).reduce((s, x) => s + val(x), 0));
    return {
      paid, cobrado, pauta, otros, neto: cobrado - pauta,
      ticket: paid.length ? cobrado / paid.length : 0,
      nuevos: nuevos.length,
      cobradoNuevos: paid.filter((p) => nuevosIds.has(p.client_id)).reduce((s, p) => s + Number(p.amount), 0),
      cac: nuevos.length && pauta ? pauta / nuevos.length : null,
      roas: pauta ? cobrado / pauta : null,
      margen: cobrado ? ((cobrado - pauta - otros) / cobrado) * 100 : null,
      cuotas: cuotas.reduce((s, p) => s + Number(p.amount), 0), cuotasN: cuotas.length,
      upsells: upsells.reduce((s, p) => s + Number(p.amount), 0), upsellsN: upsells.length,
      resp: resp.length,
      spark: {
        cobrado: perDay(paid, (p) => p.paid_at, (p) => Number(p.amount)),
        nuevos: perDay(nuevos, (c) => c.start_date ?? c.created_at),
        pauta: perDay(exp.filter((e) => e.category === 'Publicidad'), (e) => e.date, (e) => e.amount),
        cuotas: perDay(cuotas, (p) => p.paid_at, (p) => Number(p.amount)),
        upsells: perDay(upsells, (p) => p.paid_at, (p) => Number(p.amount)),
        resp: perDay(resp, (x) => x.submitted_at),
      },
    };
  };
  const now = calc(cur);
  const before = calc(prev);

  /* ---------- Resto del panel ---------- */
  const members = profiles.filter((p) => p.role === 'member');
  const unread = responses.filter((r) => !r.reviewed);
  const overdue = payments.filter((p) => paymentStatus(p, today) === 'vencido');
  const overdueAmount = overdue.filter((p) => isUSD(p.currency)).reduce((s, p) => s + Number(p.amount), 0);
  const in7 = addDays(today, 7);
  const upcoming = payments.filter((p) => !p.paid_at && p.due_date && p.due_date >= today && p.due_date <= in7);
  const activos = clients.filter((c) => c.status === 'activo');
  const clientName = (id: string) => clients.find((c) => c.id === id)?.full_name ?? '—';
  const formTitle = (id: string) => forms.find((f) => f.id === id)?.title ?? '—';
  const progressPct = members.map((m) => summarizeProgress(progress.filter((r) => r.user_id === m.id), modules).overallPercent);
  const tramos = [
    { label: 'Terminaron (100%)', value: progressPct.filter((p) => p >= 100).length },
    { label: 'Más de la mitad', value: progressPct.filter((p) => p >= 50 && p < 100).length },
    { label: 'Arrancaron', value: progressPct.filter((p) => p > 0 && p < 50).length },
    { label: 'Sin empezar', value: progressPct.filter((p) => p === 0).length },
  ];

  /* ---------- Saludo y resumen en una línea ---------- */
  const d = fromISO(today);
  const hour = new Date().getHours();
  const hello = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  const first = profile?.full_name?.split(' ')[0] || '';
  const cChange = change(now.cobrado, before.cobrado);
  const prevName = period === 'mes' ? 'el mismo tramo del mes pasado' : `los ${cur.days.length} días anteriores`;
  const summary = [
    cChange === null
      ? now.cobrado ? `Entraron ${fmtMoney(now.cobrado)} en el período.` : 'Todavía no entró ningún pago en el período.'
      : `Lo cobrado ${cChange >= 0 ? 'subió' : 'bajó'} ${pct(Math.abs(cChange))} contra ${prevName}.`,
    overdue.length
      ? `Ojo con las cuotas vencidas: hay ${overdue.length} por ${fmtMoney(overdueAmount)}.`
      : unread.length ? `Tenés ${unread.length} respuesta${unread.length === 1 ? '' : 's'} sin leer.` : 'Cobros al día.',
  ].join(' ');

  const netChange = change(now.neto, before.neto);
  const base = now.cobrado || 1;
  const share = {
    pauta: now.cobrado ? Math.min(100, (now.pauta / base) * 100) : 0,
    otros: now.cobrado ? Math.min(100, (now.otros / base) * 100) : 0,
  };
  const queda = now.cobrado ? Math.max(0, 100 - share.pauta - share.otros) : 0;
  const margenTone = now.margen === null ? null : now.margen >= 20 ? 'ok' : now.margen >= 10 ? 'mid' : 'bad';

  return (
    <div className="home">
      {/* ---------------- Hero ---------------- */}
      <section className="hero">
        <span className="hero__mark" aria-hidden="true">GENESIS</span>
        <div className="hero__main">
          <span className="hero__date">{WEEKDAYS[d.getDay()]}, {d.getDate()} de {MONTHS_LONG[d.getMonth()]}</span>
          <h1 className="hero__hello">{hello}{first ? `, ${first}` : ''}</h1>
          <p className="hero__summary">{summary}</p>

          <span className="hero__label">Neto después de publicidad · {rangeLabel(cur)}</span>
          <div className="hero__big">
            <sup>US$</sup>
            <AnimatedValue value={money(now.neto)} />
          </div>
          <div className="hero__vs">
            <Delta value={netChange} solid />
            <span>contra {prevName} (US$ {money(before.neto)})</span>
          </div>

          <span className="hero__label hero__label--bar">Queda el {pct(queda)} de lo cobrado</span>
          <div className="hero__bar" role="img" aria-label={`Publicidad ${pct(share.pauta)}, otros gastos ${pct(share.otros)}, queda ${pct(queda)}`}>
            {share.pauta > 0 && <span className="hero__seg hero__seg--a" style={{ flexGrow: share.pauta }}>{pct(share.pauta)}</span>}
            {share.otros > 0 && <span className="hero__seg hero__seg--b" style={{ flexGrow: share.otros }}>{pct(share.otros)}</span>}
            <span className="hero__seg hero__seg--c" style={{ flexGrow: Math.max(queda, now.cobrado ? 0 : 100) }}>{now.cobrado ? pct(queda) : 'Sin cobros'}</span>
          </div>
          <ul className="hero__legend">
            <li><i className="hero__dot hero__dot--a" />Publicidad</li>
            <li><i className="hero__dot hero__dot--b" />Otros gastos</li>
            <li><i className="hero__dot hero__dot--c" />Queda</li>
          </ul>
        </div>

        <div className="hero__side">
          <PeriodMenu value={period} onChange={setPeriod} />
          <div className="hero__card">
            <div className="hero__row">
              <div><strong>Cobrado</strong><small>{now.paid.length} pago{now.paid.length === 1 ? '' : 's'} · ticket US$ {money(now.ticket)}</small></div>
              <div className="hero__num"><b>US$ {money(now.cobrado)}</b><Delta value={cChange} solid /></div>
            </div>
            <div className="hero__row">
              <div><strong>Publicidad</strong><small>{now.cobrado ? `${pct(share.pauta)} de lo cobrado` : 'Cargala en Finanzas → Gastos'}</small></div>
              <div className="hero__num"><b>US$ {money(now.pauta)}</b><Delta value={change(now.pauta, before.pauta)} solid /></div>
            </div>
            <div className="hero__row">
              <div><strong>Margen total</strong><small>Objetivo: arriba de 20%</small></div>
              <div className="hero__num">
                <b>{now.margen === null ? '—' : pct(now.margen)}</b>
                {margenTone && <span className={`hero__tag hero__tag--${margenTone}`}><i />{margenTone === 'ok' ? 'En objetivo' : margenTone === 'mid' ? 'Promedio' : 'Bajo'}</span>}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Tareas de hoy ---------------- */}
      <TodayTasks tasks={tasks} people={people} phases={phases} me={profile?.id ?? null} reload={reload} />

      {/* ---------------- Lo que lo explica ---------------- */}
      <div className="home__head">
        <h2 className="home__label">Lo que lo explica <span>{P.short}</span></h2>
        <Link to="/admin/finanzas" className="home__more">Ver los resultados completos <ArrowRight width={14} height={14} /></Link>
      </div>
      <div className="mgrid">
        <Metric label="Clientes nuevos" help="Clientes que empezaron en el período (fecha de inicio o de alta)." value={String(now.nuevos)} delta={change(now.nuevos, before.nuevos)}
          foot={`cobrado US$ ${money(now.cobradoNuevos)}`} spark={now.spark.nuevos} />
        <Metric label="CAC" help="Costo por cliente nuevo: publicidad del período dividida por los clientes nuevos." prefix="US$" value={now.cac === null ? '—' : money(now.cac)}
          delta={now.cac !== null && before.cac !== null ? change(now.cac, before.cac) : null} inverse
          foot={now.pauta ? `publicidad US$ ${money(now.pauta)} · ${now.nuevos} cliente${now.nuevos === 1 ? '' : 's'}` : 'Sin publicidad cargada en el período'} />
        <Metric label="Margen" star help="Lo que queda de lo cobrado después de publicidad y el resto de los gastos del período." value={now.margen === null ? '—' : pct(now.margen)}
          deltaPts={now.margen !== null && before.margen !== null ? now.margen - before.margen : null}
          tag={margenTone ? { tone: margenTone, label: margenTone === 'ok' ? 'Bueno' : margenTone === 'mid' ? 'Promedio' : 'Malo' } : undefined} />
        <Metric label="ROAS" help="Cuántas veces se recupera la publicidad: cobrado dividido publicidad." value={now.roas === null ? '—' : `${nf1.format(now.roas).replace(/,0$/, '')}x`}
          delta={now.roas !== null && before.roas !== null ? change(now.roas, before.roas) : null}
          foot={now.pauta ? `sobre US$ ${money(now.pauta)} de publicidad` : 'Cargá la publicidad en Finanzas'} />

        <Metric label="Clientes activos" to="/admin/clientes" value={String(activos.length)}
          foot={`${clients.length} en total · ${overdue.length ? `${overdue.length} cuota${overdue.length === 1 ? '' : 's'} vencida${overdue.length === 1 ? '' : 's'}` : 'todo al día'}`} spark={now.spark.cobrado} />
        <Metric label="Cuotas cobradas" help="Cuotas de ventas anteriores (de la segunda en adelante) que entraron en el período." prefix="US$" value={money(now.cuotas)} delta={change(now.cuotas, before.cuotas)}
          foot={`${now.cuotasN} cobro${now.cuotasN === 1 ? '' : 's'}`} spark={now.spark.cuotas} />
        <Metric label="Upsells" help="Pagos de upsells que entraron en el período." prefix="US$" value={money(now.upsells)} delta={change(now.upsells, before.upsells)}
          foot={`${now.upsellsN} pago${now.upsellsN === 1 ? '' : 's'}`} spark={now.spark.upsells} />
        <Metric label="Respuestas" help="Formularios respondidos en el período." value={String(now.resp)} delta={change(now.resp, before.resp)}
          foot={`${unread.length} sin leer · ${responses.length} en total`} spark={now.spark.resp} alt />
      </div>

      {/* ---------------- Cómo vino cada día ---------------- */}
      <div className="home__head">
        <h2 className="home__label">Cómo vino cada día <span>{P.short}</span></h2>
      </div>
      <section className="glass panel home__chart">
        <TimeChart keys={cur.days} area={false} height={260} label="Cobrado por día en el período, contra el período anterior"
          series={[
            { name: 'Cobrado', values: now.spark.cobrado, color: 'var(--chart-1)' },
            { name: 'Período anterior', values: before.spark.cobrado.slice(0, cur.days.length), color: 'var(--p-chart-prev)' },
          ]}
          format={(v) => fmtMoney(v ?? 0)} />
      </section>

      {/* ---------------- Ventas por funnel ---------------- */}
      {funnels.length > 0 && <div className="home__head">
        <h2 className="home__label">Ventas por funnel <span>todos los ciclos</span></h2>
        <Link to="/admin/ventas" className="home__more">Ver ventas <ArrowRight width={14} height={14} /></Link>
      </div>}
      <FunnelOverviewSection />

      {/* ---------------- Pendientes ---------------- */}
      <div className="home__head">
        <h2 className="home__label">Pendientes</h2>
      </div>
      <div className="two-col two-col--top">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Últimas respuestas sin leer</h2>
            <Link to="/admin/respuestas" className="link">Ver todas</Link>
          </div>
          {unread.length === 0 && <p className="muted">Nada pendiente.</p>}
          <ul className="mini-list">
            {unread.slice(0, 6).map((r) => (
              <li key={r.id}>
                <Link to={`/admin/respuestas/${r.id}`} className="mini-list__item">
                  <span>
                    <strong>{r.respondent_name}</strong>
                    <span className="muted"> · {r.slot_label ?? formTitle(r.form_id)}</span>
                  </span>
                  <span className="muted">{r.call_date ? `Clase ${fmtDate(r.call_date)}` : fmtDateTime(r.submitted_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Cobros: vencidos y próximos 7 días</h2>
            <Link to="/admin/clientes" className="link">Ver clientes</Link>
          </div>
          {overdue.length + upcoming.length === 0 && <p className="muted">Sin cobros pendientes cercanos.</p>}
          <ul className="mini-list">
            {[...overdue, ...upcoming].slice(0, 8).map((p) => (
              <li key={p.id}>
                <Link to={`/admin/clientes/${p.client_id}`} className="mini-list__item">
                  <span>
                    <strong>{clientName(p.client_id)}</strong>
                    <span className="muted"> · {fmtMoney(Number(p.amount), p.currency)}</span>
                  </span>
                  <span>
                    {paymentStatus(p, today) === 'vencido' ? <Pill tone="warn">Vencida {fmtDate(p.due_date)}</Pill> : <Pill tone="muted">{fmtDate(p.due_date)}</Pill>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="two-col">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Avance de los alumnos</h2>
            <Link to="/admin/usuarios" className="link">Ver usuarios</Link>
          </div>
          {members.length ? <Rings items={tramos.map((t) => ({ ...t, max: members.length }))} centerLabel="Alumnos" size={180} /> : <p className="muted">Todavía no hay alumnos.</p>}
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Campus</h2>
            <Link to="/admin/usuarios" className="link">Ver usuarios</Link>
          </div>
          <ul className="mini-list">
            <li><span className="mini-list__item"><span>Usuarios del campus</span><strong>{members.length}</strong></span></li>
            <li><span className="mini-list__item"><span>Activos esta semana</span><strong>{members.filter((m) => m.last_seen_at && new Date(m.last_seen_at).getTime() > Date.now() - 7 * DAY).length}</strong></span></li>
            <li><span className="mini-list__item"><span>Avance promedio</span><strong>{members.length ? Math.round(progressPct.reduce((s, p) => s + p, 0) / members.length) : 0}%</strong></span></li>
            <li><span className="mini-list__item"><span>Terminaron el programa</span><strong>{tramos[0].value}</strong></span></li>
          </ul>
        </section>
      </div>
    </div>
  );
}

/* =====================================================================
   Piezas
   ===================================================================== */

/** Pastilla con la variación: flecha y porcentaje. `solid` = blanca (sobre el hero). */
function Delta({ value, solid, inverse, pts }: { value: number | null; solid?: boolean; inverse?: boolean; pts?: boolean }) {
  if (value === null || !Number.isFinite(value)) return solid ? null : <span className="delta delta--flat">sin dato anterior</span>;
  const up = value >= 0;
  const good = inverse ? !up : up;
  const Icon = up ? ArrowUp : ArrowDown;
  const text = pts ? `${up ? '+' : '-'}${nf1.format(Math.abs(value))} pts` : pct(Math.abs(value));
  return (
    <span className={`delta${solid ? ' delta--solid' : ` delta--${value === 0 ? 'flat' : good ? 'good' : 'bad'}`}`}>
      <Icon width={12} height={12} strokeWidth={2.2} />
      {text}
    </span>
  );
}

function PeriodMenu({ value, onChange }: { value: PeriodKey; onChange: (k: PeriodKey) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const cur = PERIODS.find((p) => p.key === value)!;
  return (
    <div className="period" ref={ref}>
      <button type="button" className="period__btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}>
        <Calendar width={15} height={15} />
        <strong>{cur.label}</strong>
        <small>{cur.vs}</small>
        <ChevronDown width={14} height={14} />
      </button>
      {open && (
        <ul className="period__menu" role="listbox">
          {PERIODS.map((p) => (
            <li key={p.key}>
              <button type="button" role="option" aria-selected={p.key === value} className={p.key === value ? 'is-on' : ''} onClick={() => { onChange(p.key); setOpen(false); }}>
                {p.label}
                <small>{p.vs}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Tarjeta de «Lo que lo explica»: rótulo, valor, variación, nota y sparkline. */
function Metric({ label, help, value, prefix, delta, deltaPts, inverse, foot, spark, tag, star, to, alt }: {
  label: string;
  help?: string;
  value: string;
  prefix?: string;
  delta?: number | null;
  deltaPts?: number | null;
  inverse?: boolean;
  foot?: ReactNode;
  spark?: number[];
  tag?: { tone: 'ok' | 'mid' | 'bad'; label: string };
  star?: boolean;
  to?: string;
  alt?: boolean;
}) {
  const body = (
    <>
      <div className="metric__top">
        <span className="metric__label">{label}</span>
        {star && <span className="metric__star" aria-label="Métrica clave">★</span>}
        {help && <span className="metric__help" tabIndex={0} data-tip={help} aria-label={help}><Help width={13} height={13} /></span>}
        {to && <ArrowUpRight className="metric__go" width={14} height={14} />}
      </div>
      <div className="metric__value">{prefix && value !== '—' && <sup>{prefix}</sup>}<AnimatedValue value={value} /></div>
      <div className="metric__vs">
        {deltaPts !== undefined ? <Delta value={deltaPts} pts /> : delta !== undefined ? <Delta value={delta} inverse={inverse} /> : null}
        {((delta !== undefined && delta !== null) || (deltaPts !== undefined && deltaPts !== null)) && <span>vs antes</span>}
        {tag && <span className={`hero__tag hero__tag--${tag.tone} metric__tag`}><i />{tag.label}</span>}
      </div>
      {foot && <div className="metric__foot">{foot}</div>}
      {spark && spark.length > 1 && <Sparkline values={spark} alt={alt} />}
    </>
  );
  return to ? <Link to={to} className="metric metric--link">{body}</Link> : <div className="metric">{body}</div>;
}

/** Sparkline fino con relleno que se desvanece y un punto en el último valor. */
function Sparkline({ values, alt }: { values: number[]; alt?: boolean }) {
  const id = useId().replace(/:/g, '');
  const W = 200;
  const H = 44;
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (W - 6) + 3, H - 6 - ((v - min) / span) * (H - 14)] as const);
  // Curva suave (Catmull-Rom → Bézier).
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  const last = pts[pts.length - 1];
  return (
    <svg className={`spark${alt ? ' spark--alt' : ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${last[0]},${H} L${pts[0][0]},${H} Z`} fill={`url(#g${id})`} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="2.6" fill="currentColor" />
    </svg>
  );
}

/* ---------- Tareas de hoy ---------- */
interface SpeechRec { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; start: () => void; stop: () => void }
const SpeechCtor = (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;

function TodayTasks({ tasks, people, phases, me, reload }: { tasks: HomeData[7]; people: TaskPerson[]; phases: HomeData[9]; me: string | null; reload: () => void }) {
  const today = todayISO();
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<SpeechRec | null>(null);
  const mine = people.find((p) => p.profile_id === me);
  const open = tasks.filter((t) => t.status !== 'Hecha' && t.due_date && t.due_date <= today);
  const myTasks = open.filter((t) => (mine ? t.responsible_name === mine.name : t.responsible_id === me));
  const others = people.filter((p) => p.active && p.name !== mine?.name);

  const add = (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
  };
  const dictate = () => {
    if (!SpeechCtor) return;
    if (listening) return rec.current?.stop();
    const r = new SpeechCtor();
    r.lang = 'es-AR';
    r.interimResults = true;
    r.onresult = (ev) => setTitle(Array.from(ev.results).map((x) => x[0].transcript).join(' '));
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  return (
    <section className="today">
      <span className="home__label home__label--in">Tus tareas de hoy</span>
      {myTasks.length === 0 ? (
        <p className="today__empty">No tenés nada para hoy.</p>
      ) : (
        <ul className="today__list">
          {myTasks.slice(0, 6).map((t) => (
            <li key={t.id}>
              <Link to={`/admin/tareas?t=${t.id}`} className="today__task">
                <span className={`today__check${t.due_date! < today ? ' is-late' : ''}`} />
                <span className="today__title">{t.title}</span>
                <small>{t.due_date! < today ? `Vencida ${fmtDate(t.due_date)}` : t.status} · {t.id}</small>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form className="today__add" onSubmit={add}>
        <input className="today__input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nueva tarea" aria-label="Nueva tarea" />
        {SpeechCtor && (
          <button type="button" className={`today__mic${listening ? ' is-on' : ''}`} onClick={dictate} aria-label={listening ? 'Dejar de dictar' : 'Dictar la tarea'} title="Dictar">
            <Mic width={16} height={16} />
          </button>
        )}
        <button type="submit" className="today__btn"><Plus width={16} height={16} strokeWidth={2} /> Agregar</button>
      </form>
      {others.length > 0 && (
        <ul className="today__team">
          {others.slice(0, 4).map((p) => {
            const n = open.filter((t) => t.responsible_name === p.name).length;
            return (
              <li key={p.name}>
                <span className="today__avatar">{p.name.charAt(0).toUpperCase()}</span>
                {n ? <span>{p.name} tiene <strong>{n}</strong> para hoy.</span> : <span>{p.name} no tiene nada para hoy.</span>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="today__links">
        <Link to="/admin/tareas?v=mias">Ver las de hoy <ArrowRight width={13} height={13} /></Link>
        <Link to="/admin/tareas">Ver la semana <ArrowRight width={13} height={13} /></Link>
      </div>
      {creating && (
        <TaskModal
          task={null}
          people={people}
          phases={phases}
          defaults={{ title: title.trim(), due_date: today, responsible_name: mine?.name ?? '' }}
          onClose={() => setCreating(false)}
          onChanged={() => { setTitle(''); reload(); }}
        />
      )}
    </section>
  );
}
