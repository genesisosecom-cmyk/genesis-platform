import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { useFunnels } from '../../funnels/FunnelContext';
import { fetchSalesReps } from '../../crm/api';
import { WhatsAppButton } from '../../crm/components';
import { Kpi, Modal, Pill, State } from '../ui';
import { readZoomReport, type ZoomReport } from './zoomCsv';
import {
  fetchAttendanceReport,
  fetchAttendanceUpload,
  loadAttendance,
  setAttendanceExcluded,
  setAttendanceLead,
  suggestMatches,
  toCsv,
  type AttendanceRow,
} from './api';

type Tab = 'sin_agenda' | 'no_vinieron' | 'asistentes';
const TABS: [Tab, string][] = [
  ['sin_agenda', 'Asistieron y no agendaron'],
  ['no_vinieron', 'Registrados que no vinieron'],
  ['asistentes', 'Todos los que vinieron'],
];

const MATCH_LABEL: Record<NonNullable<AttendanceRow['matched_by']>, { label: string; tone: 'ok' | 'muted' | 'accent' | 'warn'; title: string }> = {
  email: { label: 'Registrado', tone: 'ok', title: 'Mismo email que un registrado de esta clase' },
  cita: { label: 'Por la agenda', tone: 'accent', title: 'Mismo email que una cita de GHL' },
  otro_ciclo: { label: 'Otra clase', tone: 'muted', title: 'Es un lead de otra clase: no se registró en esta' },
  manual: { label: 'Cruzado a mano', tone: 'accent', title: 'Cruzado a mano desde este módulo' },
};

/**
 * Módulo Asistencia: se carga el reporte de participantes de Zoom de la clase y se cruza con los
 * registrados del ciclo y con las agendas de GHL. Muestra quién vino y no agendó (para el
 * seguimiento) y quién se registró y no vino.
 */
export default function AsistenciaPage() {
  const { launch, funnelOf, loading: lLoading, error: lError } = useFunnels();
  const isWebinar = launch ? funnelOf(launch.id)?.kind !== 'evergreen' : false;
  return (
    <State loading={lLoading} error={lError} empty={!launch || !isWebinar} emptyState={{ title: 'Elegí una clase', text: 'La asistencia es de los ciclos de webinar: elegí uno arriba.' }}>
      {launch && isWebinar && <Asistencia key={launch.id} launchId={launch.id} launchName={launch.name} />}
    </State>
  );
}

function Asistencia({ launchId, launchName }: { launchId: string; launchName: string }) {
  const { data, loading, error, reload } = useAsync(
    () => Promise.all([fetchAttendanceReport(launchId), fetchAttendanceUpload(launchId), fetchSalesReps()]),
    [launchId],
  );
  useLiveReload([{ table: 'webinar_attendance', filter: `launch_id=eq.${launchId}` }, 'ghl_appointments'], reload, { delayMs: 2000 });

  const [tab, setTab] = useState<Tab>('sin_agenda');
  const [query, setQuery] = useState('');
  const [onlyQualified, setOnlyQualified] = useState(false);
  const [min30, setMin30] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<ZoomReport | null>(null);
  const [matching, setMatching] = useState<AttendanceRow | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const rows = data?.[0] ?? [];
  const upload = data?.[1] ?? null;
  const reps = data?.[2] ?? [];
  const repName = (id: string | null) => (id ? reps.find((r) => r.id === id)?.name ?? null : null);

  const attended = rows.filter((r) => r.kind === 'asistio' && !r.excluded);
  const hidden = rows.filter((r) => r.kind === 'asistio' && r.excluded);
  const noShows = rows.filter((r) => r.kind === 'no_asistio');
  const noBooking = attended.filter((r) => !r.appt_id);
  const unmatched = attended.filter((r) => !r.lead_id);
  const registeredCount = noShows.length + attended.filter((r) => r.registered).length;
  const avgMin = attended.length ? Math.round(attended.reduce((s, r) => s + (r.minutes ?? 0), 0) / attended.length) : 0;

  const q = query.trim().toLowerCase();
  const list = useMemo(() => {
    let base: AttendanceRow[] =
      tab === 'sin_agenda' ? noBooking : tab === 'no_vinieron' ? noShows : showHidden ? [...attended, ...hidden] : attended;
    if (onlyQualified) base = base.filter((r) => r.califica);
    if (min30 && tab !== 'no_vinieron') base = base.filter((r) => (r.minutes ?? 0) >= 30);
    if (q) base = base.filter((r) => `${r.name ?? ''} ${r.email ?? ''} ${r.zoom_email ?? ''} ${r.zoom_name ?? ''} ${r.phone ?? ''}`.toLowerCase().includes(q));
    return [...base].sort((a, b) =>
      tab === 'no_vinieron'
        ? Number(Boolean(b.califica)) - Number(Boolean(a.califica)) || (b.optin_at ?? '').localeCompare(a.optin_at ?? '')
        : (b.minutes ?? 0) - (a.minutes ?? 0),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, tab, q, onlyQualified, min30, showHidden]);

  const pickFile = async (file: File | null) => {
    if (!file) return;
    setErr(null);
    try {
      setPreview(readZoomReport(await file.text(), file.name));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const confirmUpload = async () => {
    if (!preview) return;
    setBusy('upload');
    setErr(null);
    try {
      await loadAttendance(launchId, preview.meta, preview.people);
      setPreview(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const download = () => {
    const blob = new Blob([`﻿${toCsv(list)}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${launchId}-${tab}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div className="toolbar">
        <p className="muted">
          {upload
            ? <>Lista de Zoom de <strong>{launchName}</strong>{upload.started_at ? ` · ${fmtDateTime(upload.started_at)}` : ''}{upload.duration_min ? ` · ${upload.duration_min} min` : ''}. Cargada {fmtDateTime(upload.uploaded_at)}{upload.uploaded_by ? ` por ${upload.uploaded_by}` : ''}.</>
            : <>Cargá el reporte de participantes de Zoom de <strong>{launchName}</strong> (CSV) para ver quién vino y quién no.</>}
        </p>
        <div className="toolbar__right">
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
          <button className={`btn ${upload ? 'btn--ghost' : 'btn--primary'}`} onClick={() => fileInput.current?.click()}>
            {upload ? 'Cargar otra lista' : 'Cargar lista de Zoom'}
          </button>
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>
      {err && <p className="state--error">{err}</p>}

      <State
        loading={loading}
        error={error}
        empty={!upload}
        emptyState={{ title: 'Todavía no hay lista de esta clase', text: 'En Zoom: Informes › Uso › la clase › Participantes › Exportar. Subí ese CSV acá.', action: { label: 'Cargar lista de Zoom', onClick: () => fileInput.current?.click() } }}
      >
        <div className="kpis kpis--4">
          <Kpi label="Asistieron" value={attended.length} hint={`De ${registeredCount} registrados · ${avgMin} min en promedio`} />
          <Kpi label="Asistieron y no agendaron" value={noBooking.length} tone={noBooking.length ? 'warn' : 'ok'} hint={`${noBooking.filter((r) => r.califica).length} califican · ${attended.length - noBooking.length} ya agendaron`} />
          <Kpi label="Registrados que no vinieron" value={noShows.length} hint={`${noShows.filter((r) => r.califica).length} califican · ${noShows.filter((r) => r.appt_id).length} igual agendaron`} />
          <Kpi label="Asistentes sin cruzar" value={unmatched.length} tone={unmatched.length ? 'warn' : 'ok'} hint={`${attended.filter((r) => r.lead_id && !r.registered).length} son de otra clase`} />
        </div>

        <div className="toolbar">
          <div className="chips">
            <div className="seg" role="tablist" aria-label="Lista">
              {TABS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={`seg__opt${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>
                  {label} <span className="muted">{k === 'sin_agenda' ? noBooking.length : k === 'no_vinieron' ? noShows.length : attended.length}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="filters">
            <input className="field field--search" type="search" placeholder="Buscar por nombre, email o teléfono…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="button" className={`chip${onlyQualified ? ' is-active' : ''}`} onClick={() => setOnlyQualified((v) => !v)}>Solo califican</button>
            {tab !== 'no_vinieron' && <button type="button" className={`chip${min30 ? ' is-active' : ''}`} onClick={() => setMin30((v) => !v)}>30 min o más</button>}
            {tab === 'asistentes' && hidden.length > 0 && <button type="button" className={`chip${showHidden ? ' is-active' : ''}`} onClick={() => setShowHidden((v) => !v)}>Ver ocultos ({hidden.length})</button>}
            <button type="button" className="btn btn--ghost btn--sm" onClick={download} disabled={!list.length}>Descargar CSV</button>
          </div>
        </div>

        <State loading={false} error={null} empty={!list.length} emptyState={{ title: 'Nadie en esta lista', text: 'Probá con otra pestaña o sacá algún filtro.' }}>
          <div className="glass table-wrap">
            <table className="table asistencia-table">
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>WhatsApp</th>
                  <th>Califica</th>
                  <th>{tab === 'no_vinieron' ? 'Se registró' : 'En la clase'}</th>
                  <th>Agenda</th>
                  <th>SDR</th>
                  {tab !== 'no_vinieron' && <th>Cruce</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <Row
                    key={r.attendance_id ?? r.lead_launch_id ?? r.email}
                    r={r}
                    tab={tab}
                    sdr={repName(r.sdr_id)}
                    suggestions={r.kind === 'asistio' && !r.lead_id ? suggestMatches(r, noShows) : []}
                    busy={busy}
                    onMatch={(leadId) => r.attendance_id && run(`${r.attendance_id}:match`, () => setAttendanceLead(r.attendance_id!, leadId))}
                    onPick={() => setMatching(r)}
                    onHide={(v) => r.attendance_id && run(`${r.attendance_id}:hide`, () => setAttendanceExcluded(r.attendance_id!, v))}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginTop: 10 }}>
            «Agendó» = tiene una cita de GHL que no está cancelada (por lead, email o teléfono). Los minutos suman cada vez que entró a Zoom. El host y el equipo quedan ocultos.
          </p>
        </State>
      </State>

      {preview && (
        <Modal title="Cargar lista de Zoom" onClose={() => setPreview(null)}>
          <p>
            <strong>{preview.meta.topic ?? preview.meta.file_name}</strong>
            {preview.meta.started_at ? ` · ${fmtDateTime(preview.meta.started_at)}` : ''}
            {preview.meta.duration_min ? ` · ${preview.meta.duration_min} min` : ''}
          </p>
          <p className="muted">
            {preview.meta.rows_in_file} filas en el archivo, {preview.people.length} personas distintas por email.
            {preview.withoutEmail.length > 0 && ` ${preview.withoutEmail.length} sin email no se pueden cruzar (${preview.withoutEmail.slice(0, 5).join(', ')}${preview.withoutEmail.length > 5 ? '…' : ''}).`}
          </p>
          <p className="muted">Se guarda como la asistencia de <strong>{launchName}</strong>{upload ? ' y reemplaza la lista anterior (lo que cruzaste u ocultaste a mano se mantiene)' : ''}.</p>
          <div className="asistencia-modal-actions">
            <button className="btn btn--ghost" onClick={() => setPreview(null)}>Cancelar</button>
            <button className="btn btn--primary" disabled={busy === 'upload'} onClick={confirmUpload}>{busy === 'upload' ? 'Cargando…' : 'Cargar'}</button>
          </div>
          {err && <p className="state--error">{err}</p>}
        </Modal>
      )}

      {matching && (
        <MatchModal
          row={matching}
          candidates={noShows}
          onClose={() => setMatching(null)}
          onPick={(leadId) => {
            const id = matching.attendance_id;
            setMatching(null);
            if (id) run(`${id}:match`, () => setAttendanceLead(id, leadId));
          }}
        />
      )}
    </>
  );
}

function Row({ r, tab, sdr, suggestions, busy, onMatch, onPick, onHide }: {
  r: AttendanceRow;
  tab: Tab;
  sdr: string | null;
  suggestions: AttendanceRow[];
  busy: string | null;
  onMatch: (leadId: string | null) => void;
  onPick: () => void;
  onHide: (hide: boolean) => void;
}) {
  const id = r.attendance_id;
  const zoomDiff = r.zoom_email && r.email && r.zoom_email !== r.email.toLowerCase();
  const match = r.matched_by ? MATCH_LABEL[r.matched_by] : null;
  return (
    <tr className={r.excluded ? 'is-off' : undefined}>
      <td>
        <div className="cell-main">
          {r.lead_launch_id ? <Link to={`/admin/leads/${r.lead_launch_id}`}>{r.name || r.email || '—'}</Link> : <span>{r.name || r.zoom_name || '—'}</span>}
        </div>
        <div className="cell-sub">{r.email ?? r.zoom_email ?? '—'}</div>
        {zoomDiff && <div className="cell-sub" title="Email con el que entró a Zoom">Zoom: {r.zoom_email}</div>}
      </td>
      <td><WhatsAppButton phone={r.phone} small /></td>
      <td>
        {r.califica == null ? <span className="muted">—</span> : r.califica ? <Pill tone="ok">Califica</Pill> : <span className="muted">No</span>}
        {r.inversion_meta && <div className="cell-sub">{r.inversion_meta}</div>}
      </td>
      <td>
        {tab === 'no_vinieron' ? (
          <span className="cell-sub">{r.optin_at ? fmtDateTime(r.optin_at) : '—'}</span>
        ) : (
          <>
            <div className="cell-main">{r.minutes ?? 0} min</div>
            {(r.joins ?? 1) > 1 && <div className="cell-sub">Entró {r.joins} veces</div>}
          </>
        )}
      </td>
      <td>
        {r.appt_id ? (
          <>
            <Pill tone="accent">Agendó</Pill>
            <div className="cell-sub">{r.appt_start ? fmtDateTime(r.appt_start) : '—'}</div>
          </>
        ) : <span className="muted">Sin agenda</span>}
      </td>
      <td>{sdr ?? <span className="muted">—</span>}</td>
      {tab !== 'no_vinieron' && (
        <td>
          {match ? <span title={match.title}><Pill tone={match.tone}>{match.label}</Pill></span> : <Pill tone="warn">Sin cruzar</Pill>}
          {r.excluded && <div className="cell-sub">Oculto · {r.excluded_reason ?? ''}</div>}
          <div className="asistencia-actions">
            {!r.lead_id && suggestions.map((s) => (
              <button key={s.lead_id} type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:match`} title={s.email ?? ''} onClick={() => s.lead_id && onMatch(s.lead_id)}>
                ¿Es {s.name || s.email}?
              </button>
            ))}
            {!r.lead_id && <button type="button" className="btn btn--ghost btn--sm" onClick={onPick}>Cruzar…</button>}
            {r.matched_by === 'manual' && <button type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:match`} onClick={() => onMatch(null)}>Deshacer cruce</button>}
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:hide`} onClick={() => onHide(!r.excluded)} title={r.excluded ? 'Volver a contarlo' : 'Equipo, prueba o datos falsos: no cuenta'}>
              {r.excluded ? 'Mostrar' : 'Ocultar'}
            </button>
          </div>
        </td>
      )}
    </tr>
  );
}

function MatchModal({ row, candidates, onClose, onPick }: { row: AttendanceRow; candidates: AttendanceRow[]; onClose: () => void; onPick: (leadId: string) => void }) {
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const list = candidates
    .filter((c) => !s || `${c.name ?? ''} ${c.email ?? ''} ${c.phone ?? ''}`.toLowerCase().includes(s))
    .slice(0, 30);
  return (
    <Modal title={`Cruzar a ${row.zoom_name || row.zoom_email}`} onClose={onClose}>
      <p className="muted">Entró a Zoom con {row.zoom_email}. Elegí a qué registrado de esta clase corresponde.</p>
      <input className="field" type="search" autoFocus placeholder="Buscar registrado por nombre, email o teléfono…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="asistencia-pick">
        {list.map((c) => (
          <li key={c.lead_id}>
            <button type="button" className="btn btn--ghost" onClick={() => c.lead_id && onPick(c.lead_id)}>
              <span className="cell-main">{c.name || '—'}</span> <span className="cell-sub">{c.email} · {c.phone ?? 'sin teléfono'}</span>
            </button>
          </li>
        ))}
        {!list.length && <li className="muted">Nadie coincide.</li>}
      </ul>
    </Modal>
  );
}
