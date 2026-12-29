import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useFunnels } from '../../funnels/FunnelContext';
import { espacioDeFunnel, recordarEspacio, ultimoDeFunnel } from '../espacios';
import LeadDetail from '../../crm/LeadDetail';
import { reassignSdr, type LeadRow } from '../../crm/api';
import type { SalesRep } from '../../lib/types';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fetchLeadAppointments, LeadAppointments } from '../../crm/ghl';
import { Selector } from '@/admin/campos/Selector';

export default function AdminLeadPage() {
  const { leadLaunchId = '' } = useParams();
  const base = `/admin/${ultimoDeFunnel()}`;
  return (
    <LeadDetail
      leadLaunchId={leadLaunchId}
      back={{ to: `${base}/leads`, label: 'Leads' }}
      extra={({ row, reps, reload }) => (
        <>
          <EspacioDelLead launchId={row.launch_id} />
          <GhlBlock leadId={row.lead_id} />
          <ReassignSdr row={row} reps={reps} onDone={reload} />
        </>
      )}
    />
  );
}

/** Un link directo a la ficha abre en el espacio del funnel de ese lead, aunque el último usado sea otro. */
function EspacioDelLead({ launchId }: { launchId: string }) {
  const { funnelOf } = useFunnels();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const suyo = espacioDeFunnel(funnelOf(launchId))?.id;
  useEffect(() => {
    if (!suyo || suyo === ultimoDeFunnel()) return;
    recordarEspacio(suyo);
    navigate(pathname, { replace: true });
  }, [suyo, navigate, pathname]);
  return null;
}

/** Citas del lead en los calendarios de GoHighLevel (la prioritaria resaltada). */
function GhlBlock({ leadId }: { leadId: string }) {
  const { data, reload } = useAsync(() => fetchLeadAppointments(leadId).catch(() => []), [leadId]);
  useLiveReload([{ table: 'ghl_appointments', filter: `lead_id=eq.${leadId}` }], reload);
  if (!data?.length) return null;
  return <div className="prio-block"><LeadAppointments appts={data} /></div>;
}

function ReassignSdr({ row, reps, onDone }: { row: LeadRow; reps: SalesRep[]; onDone: () => void }) {
  const [sdrId, setSdrId] = useState(row.lead.sdr_id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = reps.filter((r) => r.sdr_status && (r.sdr_status !== 'baja' || r.id === row.lead.sdr_id));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await reassignSdr(row.lead_id, sdrId || null);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="panel__title">SDR asignado</h2>
      <div className="filters">
        <Selector className="field field--select" value={sdrId} onChange={(e) => setSdrId(e.target.value)}>
          <option value="">Sin asignar</option>
          {options.map((r) => (
            <option key={r.id} value={r.id} disabled={r.sdr_status === 'baja'}>
              {r.name}{r.sdr_status !== 'activo' ? ` (${r.sdr_status})` : ''}
            </option>
          ))}
        </Selector>
        <button className="btn btn--primary" disabled={busy || sdrId === (row.lead.sdr_id ?? '')} onClick={save}>
          {busy ? 'Guardando…' : 'Reasignar'}
        </button>
      </div>
      <p className="muted">El SDR es de la persona (vale para todos los lanzamientos). El cambio queda en el historial.</p>
      {error && <p className="state--error">{error}</p>}
    </>
  );
}
