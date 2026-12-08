import { useLiveReload } from '../lib/realtime';
import { Link } from 'react-router-dom';
import { useAsync } from '../lib/useAsync';
import { fetchAllProgress, fetchClients, fetchForms, fetchPayments, fetchProfiles, fetchResponses, paymentStatus } from './api';
import { summarizeProgress } from '../progress/ProgressContext';
import { useContent } from '../content/ContentContext';
import { Kpi, Pill, State } from './ui';
import { fmtDate, fmtDateTime, fmtMoney, todayISO } from '../lib/format';
import FunnelOverviewSection from './funnel/FunnelOverviewSection';
import { Rings, TimeChart } from './charts';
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

  // Cobrado por mes (USD), últimos 12 meses.
  const months = monthRange(`${Number(month.slice(0, 4)) - 1}-${month.slice(5, 7)}`, month).slice(1);
  const usd = payments.filter((p) => p.paid_at && (p.currency ?? 'USD').toUpperCase() === 'USD');
  const cashByMonth = months.map((m) => usd.filter((p) => p.paid_at!.startsWith(m)).reduce((s, p) => s + Number(p.amount), 0));
  // Alumnos por tramo de avance.
  const pct = members.map((m) => summarizeProgress(progress.filter((r) => r.user_id === m.id), modules).overallPercent);
  const tramos = [
    { label: 'Terminaron (100%)', value: pct.filter((p) => p >= 100).length },
    { label: 'Más de la mitad', value: pct.filter((p) => p >= 50 && p < 100).length },
    { label: 'Arrancaron', value: pct.filter((p) => p > 0 && p < 50).length },
    { label: 'Sin empezar', value: pct.filter((p) => p === 0).length },
  ];

  return (
    <>
      <div className="kpis kpis--3">
        <Kpi label="Usuarios del campus" value={members.length} hint={`${activeWeek} activo${activeWeek === 1 ? "" : "s"} esta semana`} />
        <Kpi label="Avance promedio" value={`${avg}%`} />
        <Kpi label="Respuestas sin leer" value={unread.length} tone={unread.length ? 'warn' : undefined} hint={`${responses.length} en total`} />
        <Kpi label="Clientes activos" value={clients.filter((c) => c.status === 'activo').length} hint={`${clients.length} en total`} />
        <Kpi label="Cobrado este mes" value={fmtMoney(collectedMonth)} tone="ok" />
        <Kpi label="Cuotas vencidas" value={overdue.length} tone={overdue.length ? 'warn' : undefined} hint={overdue.length ? fmtMoney(overdue.reduce((s, p) => s + Number(p.amount), 0)) : 'Todo al día'} />
      </div>

      <div className="two-col two-col--chart">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Cobrado por mes</h2>
            <span className="muted">Últimos 12 meses · USD</span>
          </div>
          <TimeChart keys={months} series={[{ name: 'Cobrado', values: cashByMonth }]} format={(v) => fmtMoney(v ?? 0)} area label="Cobrado por mes en los últimos 12 meses" />
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Avance de los alumnos</h2>
            <Link to="/admin/usuarios" className="link">Ver usuarios</Link>
          </div>
          {members.length ? <Rings items={tramos.map((t) => ({ ...t, max: members.length }))} centerLabel="Alumnos" size={180} /> : <p className="muted">Todavía no hay alumnos.</p>}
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
