import { useLiveReload } from '../lib/realtime';
import { Link } from 'react-router-dom';
import { useAsync } from '../lib/useAsync';
import { fetchAllProgress, fetchClients, fetchForms, fetchPayments, fetchProfiles, fetchResponses, paymentStatus } from './api';
import { summarizeProgress } from '../progress/ProgressContext';
import { useContent } from '../content/ContentContext';
import { Kpi, Pill, State } from './ui';
import { fmtDate, fmtDateTime, fmtMoney, todayISO } from '../lib/format';
import FunnelOverviewSection from './funnel/FunnelOverviewSection';
import { BarRank, BarsChart, Rings, Spark, TimeChart, monthLabel } from './charts';
import { monthRange } from './finance/compute';

const loadOverview = () =>
  Promise.all([fetchProfiles(), fetchAllProgress(), fetchResponses(), fetchForms(), fetchClients(), fetchPayments()]);

export default function OverviewPage() {
  const { data, loading, error, reload } = useAsync(loadOverview, []);
  useLiveReload(['form_responses', 'payments', 'clients'], reload, { delayMs: 2000 });

  return (
    <>
      {/* Ventas por funnel: con «Todos», el consolidado y una tarjeta por funnel; con un funnel, sus KPIs. */}
      <FunnelOverviewSection />
      <State loading={loading} error={error}>
        {data && <Overview data={data} />}
      </State>
    </>
  );
}

function Overview({ data }: { data: Awaited<ReturnType<typeof loadOverview>> }) {
  const [profiles, progress, responses, forms, clients, payments] = data;
  const { modules } = useContent();
  const members = profiles.filter((p) => p.role === 'member');
  const avg = members.length
    ? Math.round(members.reduce((s, m) => s + summarizeProgress(progress.filter((r) => r.user_id === m.id), modules).overallPercent, 0) / members.length)
    : 0;
  const weekAgo = Date.now() - 7 * 86400000;
  const activeWeek = members.filter((m) => m.last_seen_at && new Date(m.last_seen_at).getTime() > weekAgo).length;
  const unread = responses.filter((r) => !r.reviewed);
  const today = todayISO();
  const overdue = payments.filter((p) => paymentStatus(p, today) === 'vencido');
  const month = today.slice(0, 7);
  const collectedMonth = payments.filter((p) => p.paid_at?.startsWith(month)).reduce((s, p) => s + Number(p.amount), 0);
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const upcoming = payments.filter((p) => !p.paid_at && p.due_date && p.due_date >= today && p.due_date <= in7);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.full_name ?? '—';
  const formTitle = (id: string) => forms.find((f) => f.id === id)?.title ?? '—';

  // Cobrado por mes (USD), últimos 12 meses: total, ventas y upsells.
  const months = monthRange(`${Number(month.slice(0, 4)) - 1}-${month.slice(5, 7)}`, month).slice(1);
  const usd = payments.filter((p) => p.paid_at && (p.currency ?? 'USD').toUpperCase() === 'USD');
  const sumIn = (rows: typeof usd, m: string) => rows.filter((p) => p.paid_at!.startsWith(m)).reduce((s, p) => s + Number(p.amount), 0);
  const cashByMonth = months.map((m) => sumIn(usd, m));
  const salesByMonth = months.map((m) => sumIn(usd.filter((p) => p.kind !== 'upsell'), m));
  const upsellByMonth = months.map((m) => sumIn(usd.filter((p) => p.kind === 'upsell'), m));
  // Altas por mes: clientes nuevos y usuarios del campus.
  const clientsByMonth = months.map((m) => clients.filter((c) => (c.start_date ?? c.created_at)?.startsWith(m)).length);
  const membersByMonth = months.map((m) => members.filter((p) => p.created_at?.startsWith(m)).length);
  // Respuestas por semana, últimas 12 semanas (cada clave es el lunes de la semana).
  const monday = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const thisMonday = monday(new Date());
  const weeks = Array.from({ length: 12 }, (_, i) => new Date(thisMonday.getTime() - (11 - i) * 7 * 86400000));
  const weekKey = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const respByWeek = weeks.map((w) => responses.filter((r) => { const t = new Date(r.submitted_at).getTime(); return t >= w.getTime() && t < w.getTime() + 7 * 86400000; }).length);
  const byForm = forms.map((f) => ({ label: f.title, value: responses.filter((r) => r.form_id === f.id).length })).filter((r) => r.value).sort((a, b) => b.value - a.value);
  // Alumnos por tramo de avance.
  const pct = members.map((m) => summarizeProgress(progress.filter((r) => r.user_id === m.id), modules).overallPercent);
  const tramos = [
    { label: 'Terminaron (100%)', value: pct.filter((p) => p >= 100).length },
    { label: 'Más de la mitad', value: pct.filter((p) => p >= 50 && p < 100).length },
    { label: 'Arrancaron', value: pct.filter((p) => p > 0 && p < 50).length },
    { label: 'Sin empezar', value: pct.filter((p) => p === 0).length },
  ];
  // Última vez que entraron al campus.
  const ago = (m: (typeof members)[number]) => (m.last_seen_at ? (Date.now() - new Date(m.last_seen_at).getTime()) / 86400000 : Infinity);
  const actividad = [
    { label: 'Hoy', value: members.filter((m) => ago(m) < 1).length },
    { label: 'Esta semana', value: members.filter((m) => ago(m) >= 1 && ago(m) < 7).length },
    { label: 'Este mes', value: members.filter((m) => ago(m) >= 7 && ago(m) < 30).length },
    { label: 'Hace más de un mes', value: members.filter((m) => ago(m) >= 30 && ago(m) < Infinity).length },
    { label: 'Nunca entraron', value: members.filter((m) => ago(m) === Infinity).length },
  ];
  // Clientes por estado y cuotas por estado (USD).
  const STATUS_LABEL: Record<string, string> = { activo: 'Activos', pausado: 'Pausados', finalizado: 'Finalizados', baja: 'De baja' };
  const byStatus = Object.entries(STATUS_LABEL).map(([k, label]) => ({ label, value: clients.filter((c) => c.status === k).length })).filter((r) => r.value);
  const usdAll = payments.filter((p) => (p.currency ?? 'USD').toUpperCase() === 'USD');
  const amount = (rows: typeof usdAll) => rows.reduce((s, p) => s + Number(p.amount), 0);
  const cuotas = (['pagado', 'pendiente', 'vencido'] as const).map((st) => {
    const rows = usdAll.filter((p) => paymentStatus(p, today) === st);
    return { label: st === 'pagado' ? 'Pagadas' : st === 'pendiente' ? 'Pendientes' : 'Vencidas', value: Math.round(amount(rows)), sub: <span className="muted"> · {rows.length} cuota{rows.length === 1 ? '' : 's'}</span> };
  });

  return (
    <>
      <div className="kpis kpis--3">
        <Kpi label="Usuarios del campus" value={members.length} hint={`${activeWeek} activo${activeWeek === 1 ? "" : "s"} esta semana`} spark={<Spark values={membersByMonth} color="var(--chart-2)" />} />
        <Kpi label="Avance promedio" value={`${avg}%`} />
        <Kpi label="Respuestas sin leer" value={unread.length} tone={unread.length ? 'warn' : undefined} hint={`${responses.length} en total`} spark={<Spark values={respByWeek} color="var(--chart-4)" />} />
        <Kpi label="Clientes activos" value={clients.filter((c) => c.status === 'activo').length} hint={`${clients.length} en total`} spark={<Spark values={clientsByMonth} color="var(--chart-3)" />} />
        <Kpi label="Cobrado este mes" value={fmtMoney(collectedMonth)} tone="ok" spark={<Spark values={cashByMonth} />} />
        <Kpi label="Cuotas vencidas" value={overdue.length} tone={overdue.length ? 'warn' : undefined} hint={overdue.length ? fmtMoney(overdue.reduce((s, p) => s + Number(p.amount), 0)) : 'Todo al día'} />
      </div>

      <div className="two-col two-col--chart">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Cobrado por mes</h2>
            <span className="muted">Últimos 12 meses · USD</span>
          </div>
          <TimeChart keys={months} series={[{ name: 'Total', values: cashByMonth }, { name: 'Ventas', values: salesByMonth }, { name: 'Upsells', values: upsellByMonth }]} format={(v) => fmtMoney(v ?? 0)} label="Cobrado por mes en los últimos 12 meses: total, ventas y upsells" />
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Cuotas por estado</h2>
            <Link to="/admin/clientes" className="link">Ver clientes</Link>
          </div>
          <BarRank rows={cuotas} />
          <p className="muted">Montos en USD.</p>
        </section>
      </div>

      <div className="two-col two-col--chart">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Altas por mes</h2>
            <span className="muted">Últimos 12 meses</span>
          </div>
          <BarsChart categories={months.map(monthLabel)} series={[{ name: 'Clientes nuevos', values: clientsByMonth, color: 'var(--chart-1)' }, { name: 'Usuarios del campus', values: membersByMonth, color: 'var(--chart-2)' }]} format={(v) => String(v ?? 0)} label="Clientes nuevos y usuarios del campus por mes" />
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Clientes por estado</h2>
            <Link to="/admin/clientes" className="link">Ver clientes</Link>
          </div>
          <BarRank rows={byStatus} color="var(--chart-3)" />
        </section>
      </div>

      <div className="two-col two-col--chart">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Respuestas por semana</h2>
            <span className="muted">Últimas 12 semanas</span>
          </div>
          <TimeChart keys={weeks.map(weekKey)} series={[{ name: 'Respuestas', values: respByWeek, color: 'var(--chart-4)' }]} format={(v) => String(v ?? 0)} area label="Formularios respondidos por semana" />
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Respuestas por formulario</h2>
            <Link to="/admin/respuestas" className="link">Ver todas</Link>
          </div>
          <BarRank rows={byForm} color="var(--chart-4)" />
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
            <h2 className="panel__title">Última vez que entraron al campus</h2>
            <span className="muted">{members.length} alumnos</span>
          </div>
          <BarRank rows={actividad} color="var(--chart-2)" />
        </section>
      </div>

      <div className="two-col">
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
    </>
  );
}
