import { useLiveReload } from '../../lib/realtime';
import { useState, type ReactNode } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Kpi, State } from '../ui';
import { distributeLeads, fetchLeadRows, fetchSalesReps, POST_CLASS_STATUSES, type LeadRow } from '../../crm/api';
import LeadTable, { searchText } from '../../crm/LeadTable';
import EvergreenLeads from '../../crm/EvergreenLeads';
import { useFunnels } from '../../funnels/FunnelContext';
import { fetchLandingVariants, isCrossed, landingOf, landingShort, type LandingVariant } from '../../crm/segment';
import { fetchPriorityAppointments, mainAppointment, PriorityBadge, type GhlAppointment } from '../../crm/ghl';
import { Selector } from '@/admin/campos/Selector';

/**
 * Ciclo en uso. Lo define el selector de funnel de arriba (funnel + ciclo), así que las páginas
 * ya no muestran su propio selector: `picker` queda vacío.
 */
export function useLaunchPicker() {
  const { loading, error, launches, launch } = useFunnels();
  return { launches: { loading, error, data: launches }, launchId: launch?.id ?? null, picker: null as ReactNode };
}

export default function LeadsPage() {
  const { launches, launchId, picker } = useLaunchPicker();
  const { funnelOf } = useFunnels();
  const funnel = funnelOf(launchId);
  return (
    <State loading={launches.loading} error={launches.error} empty={!launchId}>
      {/* Columnas, etapas y ficha según el funnel: el evergreen tiene las suyas. */}
      {launchId && (funnel?.kind === 'evergreen'
        ? <EvergreenLeads key={launchId} launchId={launchId} funnel={funnel} linkTo={(r) => `/admin/leads/${r.id}`} />
        : <LaunchLeads key={launchId} launchId={launchId} picker={picker} />)}
    </State>
  );
}

type Chip = 'all' | 'califica' | 'aplico' | 'grupo';
const CHIPS: Record<Chip, { label: string; test: (r: LeadRow) => boolean }> = {
  all: { label: 'Todos', test: () => true },
  califica: { label: 'Califican', test: (r) => r.califica === true },
  aplico: { label: 'Aplicaron', test: (r) => r.route === 'aplicado' },
  grupo: { label: 'Tocaron el grupo', test: (r) => r.toco_grupo },
};

function LaunchLeads({ launchId, picker }: { launchId: string; picker: ReactNode }) {
  const { data, loading, error, reload } = useAsync(() => Promise.all([fetchLeadRows(launchId), fetchSalesReps(), fetchLandingVariants(launchId), fetchPriorityAppointments().catch(() => [] as GhlAppointment[])]), [launchId]);
  useLiveReload([{ table: 'lead_launches', filter: `launch_id=eq.${launchId}` }, { table: 'leads', event: 'UPDATE' }, 'sales_reps', 'ghl_appointments'], reload, { delayMs: 3000 });
  const [chip, setChip] = useState<Chip>('all');
  const [sdr, setSdr] = useState('all');
  const [closer, setCloser] = useState('all');
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  // Avatar (solo en ciclos con catálogo de versiones, p. ej. la clase del 15/12).
  const [segment, setSegment] = useState('all');
  const [landing, setLanding] = useState('all');
  const [variant, setVariant] = useState('all');
  const [crossed, setCrossed] = useState(false);
  // Agendaron en el calendario prioritario de GHL.
  const [prio, setPrio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [rows = [], reps = [], variants = [] as LandingVariant[], appts = [] as GhlAppointment[]] = data ?? [];
  const apptsByLead = new Map<string, GhlAppointment[]>();
  for (const a of appts) if (a.lead_id) apptsByLead.set(a.lead_id, [...(apptsByLead.get(a.lead_id) ?? []), a]);
  const prioOf = (r: LeadRow) => mainAppointment(apptsByLead.get(r.lead_id));
  const prioCount = rows.filter((r) => apptsByLead.has(r.lead_id)).length;
  const hasAvatar = variants.length > 0;
  const landings = [...new Map(variants.map((v) => [v.landing, v.landing_name])).entries()];
  const sdrs = reps.filter((r) => r.sdr_status);
  const closers = reps.filter((r) => r.closer_status);
  const q = query.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      CHIPS[chip].test(r) &&
      (sdr === 'all' || (sdr === 'none' ? !r.lead.sdr_id : r.lead.sdr_id === sdr)) &&
      (closer === 'all' || (closer === 'none' ? !r.closer_id : r.closer_id === closer)) &&
      (status === 'all' || (status === 'none' ? !r.post_class_status : r.post_class_status === status)) &&
      (segment === 'all' || (segment === 'none' ? !r.segment : r.segment === segment)) &&
      (landing === 'all' || (landing === 'none' ? !landingOf(r, variants) : landingOf(r, variants) === landing)) &&
      (variant === 'all' || r.variant === variant) &&
      (!crossed || isCrossed(r, variants)) &&
      (!prio || apptsByLead.has(r.lead_id)) &&
      (!q || searchText(r).includes(q)),
  );
  // Sin SDR y en condiciones de tenerlo: calificados o que aplicaron (no rechazados).
  const unassigned = rows.filter((r) => !r.lead.sdr_id && (r.califica || r.route === 'aplicado'));
  const activeSdrs = sdrs.filter((r) => r.sdr_status === 'activo').length;

  const distribute = async () => {
    if (!window.confirm(`¿Repartir ${unassigned.length} lead(s) sin SDR entre los ${activeSdrs} SDR activos?`)) return;
    setBusy(true);
    setNotice(null);
    try {
      const n = await distributeLeads(launchId);
      setNotice(`Se repartieron ${n} lead(s).`);
      reload();
    } catch (e) {
      setNotice(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="toolbar">
        {picker}
        <div className="toolbar__right">
          <input className="field field--search" type="search" placeholder="Buscar lead…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>

      <State loading={loading} error={error}>
        <div className="kpis kpis--4">
          <Kpi label="Leads" value={rows.length.toLocaleString('es-AR')} hint={hasAvatar
            ? `${rows.filter((r) => r.segment === 'b2b').length} B2B · ${rows.filter((r) => r.segment === 'b2c').length} B2C`
            : `${rows.filter((r) => r.optin_at).length} optins`} />
          <Kpi label="Califican" value={rows.filter(CHIPS.califica.test).length} tone="ok" hint={hasAvatar
            ? `${rows.filter((r) => CHIPS.califica.test(r) && r.segment === 'b2b').length} B2B · ${rows.filter((r) => CHIPS.califica.test(r) && r.segment === 'b2c').length} B2C`
            : undefined} />
          <Kpi label="Aplicaron" value={rows.filter(CHIPS.aplico.test).length} />
          <Kpi
            label="Sin SDR"
            value={unassigned.length}
            tone={unassigned.length ? 'warn' : undefined}
            hint={
              unassigned.length && activeSdrs ? (
                <button className="link link--btn" disabled={busy} onClick={distribute}>Repartir entre {activeSdrs} SDR activos</button>
              ) : !activeSdrs ? 'No hay SDR activos' : 'Todos asignados'
            }
          />
        </div>
        {notice && <p className="muted" style={{ marginBottom: 16 }}>{notice}</p>}

        <div className="toolbar">
          <div className="chips">
            {(Object.keys(CHIPS) as Chip[]).map((c) => (
              <button key={c} className={`chip${chip === c ? ' is-active' : ''}`} onClick={() => setChip(c)}>
                {CHIPS[c].label} <span className="muted">{rows.filter(CHIPS[c].test).length}</span>
              </button>
            ))}
            {prioCount > 0 && (
              <button type="button" className={`chip${prio ? ' is-active' : ''}`} onClick={() => setPrio((p) => !p)} title="Leads que agendaron en el calendario prioritario de GoHighLevel. El detalle y el checklist están en Agendas.">
                Agenda prioritaria <span className="muted">{prioCount}</span>
              </button>
            )}
          </div>
          <div className="filters">
            <Selector className="field field--select" value={sdr} onChange={(e) => setSdr(e.target.value)} aria-label="SDR">
              <option value="all">Todos los SDR</option>
              <option value="none">Sin SDR</option>
              {sdrs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Selector>
            <Selector className="field field--select" value={closer} onChange={(e) => setCloser(e.target.value)} aria-label="Closer">
              <option value="all">Todos los closers</option>
              <option value="none">Sin closer</option>
              {closers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Selector>
            {hasAvatar && (
              <>
                <Selector className="field field--select" value={segment} onChange={(e) => setSegment(e.target.value)} aria-label="Segmento">
                  <option value="all">Segmento: todos</option>
                  <option value="b2b">B2B</option>
                  <option value="b2c">B2C</option>
                  <option value="none">Sin segmento</option>
                </Selector>
                <Selector className="field field--select" value={landing} onChange={(e) => { setLanding(e.target.value); setVariant('all'); }} aria-label="Landing">
                  <option value="all">Landing: todas</option>
                  {landings.map(([k]) => <option key={k} value={k}>{landingShort(k)}</option>)}
                  <option value="none">Sin landing</option>
                </Selector>
                <Selector className="field field--select" value={variant} onChange={(e) => setVariant(e.target.value)} aria-label="Versión">
                  <option value="all">Versión: todas</option>
                  {variants.filter((v) => landing === 'all' || v.landing === landing).map((v) => (
                    <option key={v.variant} value={v.variant}>{landingShort(v.landing)} · {v.variant}</option>
                  ))}
                </Selector>
                <button type="button" className={`chip${crossed ? ' is-active' : ''}`} onClick={() => setCrossed((c) => !c)} title="Leads cuyo segmento no coincide con el avatar de su landing (un B2B que entró por Lite o un B2C que entró por OS).">
                  Cruzados <span className="muted">{rows.filter((r) => isCrossed(r, variants)).length}</span>
                </button>
              </>
            )}
            <Selector className="field field--select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
              <option value="all">Todos los estados</option>
              <option value="none">Sin estado</option>
              {POST_CLASS_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Selector>
          </div>
        </div>

        <State loading={false} error={null} empty={!filtered.length} emptyState={rows.length ? { title: 'Ningún lead coincide', text: 'Probá con otros filtros.' } : { title: 'Todavía no hay leads', text: 'Llegan solos desde la landing (optin, grupo y aplicación).' }}>
          <LeadTable rows={filtered} reps={reps} variants={variants} linkTo={(r) => `/admin/leads/${r.id}`} badge={(r) => <PriorityBadge a={prioOf(r)} />} />
        </State>
      </State>
    </>
  );
}
