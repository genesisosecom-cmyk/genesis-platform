import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { fetchLaunchProgress } from '../../crm/api';
import { fetchLeadRowsFor, fetchPriorityAppointments, isCancelled } from '../../crm/ghl';
import { LaunchGoal } from '../../crm/widgets';
import { useFunnels } from '../../funnels/FunnelContext';
import type { Funnel, Launch } from '../../lib/types';
import { espacioDeFunnel } from '../espacios';
import { fetchTasks, isOverdue } from '../tasks/api';
import { Pill, State } from '../ui';
import FunnelOverviewSection from './FunnelOverviewSection';

/** Inicio de Webinar y de Orgánico: la meta del ciclo, los números del funnel, lo que viene y lo que falta. */
export default function InicioFunnelPage() {
  const { funnel, launch, loading, error } = useFunnels();
  return (
    <State loading={loading} error={error}>
      {funnel && (
        <>
          {launch && <Meta launch={launch} />}
          <FunnelOverviewSection />
          <Pendiente key={funnel.id} funnel={funnel} />
        </>
      )}
    </State>
  );
}

function Meta({ launch }: { launch: Launch }) {
  const { data, reload } = useAsync(() => fetchLaunchProgress(launch.id).catch(() => null), [launch.id]);
  useLiveReload(['sales_calls', 'payments'], reload, { delayMs: 3000 });
  return <LaunchGoal launch={launch} progress={data ?? null} />;
}

async function cargar() {
  const [citas, tareas] = await Promise.all([fetchPriorityAppointments().catch(() => []), fetchTasks()]);
  const proximas = citas.filter((a) => !isCancelled(a) && a.start_at && Date.parse(a.start_at) > Date.now());
  const leads = await fetchLeadRowsFor([...new Set(proximas.flatMap((a) => (a.lead_id ? [a.lead_id] : [])))]);
  return { proximas, leads, tareas };
}

function Pendiente({ funnel }: { funnel: Funnel }) {
  const { funnelOf } = useFunnels();
  const { data, loading, error, reload } = useAsync(cargar, []);
  useLiveReload(['ghl_appointments', 'tasks'], reload, { delayMs: 3000 });
  const base = `/admin/${espacioDeFunnel(funnel)?.id}`;
  const citas = (data?.proximas ?? []).filter((a) => a.lead_id && funnelOf(data!.leads.get(a.lead_id)?.launch_id)?.id === funnel.id);
  const tareas = (data?.tareas ?? [])
    .filter((t) => t.funnel_id === funnel.id && t.status !== 'Hecha')
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
  return (
    <State loading={loading} error={error}>
      <div className="two-col">
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Próximas llamadas</h2>
            <Link to={`${base}/agendas`} className="link">Ver agendas</Link>
          </div>
          {!citas.length ? <p className="muted">No hay llamadas agendadas.</p> : (
            <ul className="mini-list">
              {citas.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <Link to={`/admin/leads/${data!.leads.get(a.lead_id!)!.id}`} className="mini-list__item">
                    <span>{data!.leads.get(a.lead_id!)!.lead.full_name || a.full_name || 'Sin nombre'}</span>
                    <span className="muted">{fmtDateTime(a.start_at!)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Tareas abiertas</h2>
            <Link to="/admin/tareas" className="link">Ver tareas</Link>
          </div>
          {!tareas.length ? <p className="muted">No queda ninguna tarea abierta.</p> : (
            <ul className="mini-list">
              {tareas.slice(0, 5).map((t) => (
                <li key={t.id}>
                  <Link to={`/admin/tareas?t=${t.id}`} className="mini-list__item">
                    <span>{t.title}</span>
                    {isOverdue(t) ? <Pill tone="bad">Vencida</Pill> : <span className="muted">{t.due_date ? fmtDate(t.due_date) : t.status}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </State>
  );
}
