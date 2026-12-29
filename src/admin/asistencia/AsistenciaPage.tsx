import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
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
import {
  GROUPS,
  PHASES,
  copyLines,
  defaultPhase,
  fetchFollowups,
  followupKey,
  groupOf,
  isGroup,
  normalizePhone,
  phaseOf,
  setClassMinutes,
  setFollowup,
  type Group,
  type Phase,
} from './followup';
import { Selector } from '@/admin/campos/Selector';

const TZ = 'America/Argentina/Buenos_Aires';
const hhmm = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '—';
/** «mié 16/12 10:00» */
function callLabel(iso: string) {
  const d = new Date(iso);
  const wd = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, weekday: 'short' }).format(d).replace('.', '');
  const dm = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(d);
  return `${wd} ${dm} ${hhmm(iso)}`;
}

const readHash = (): Group => {
  const h = window.location.hash.replace('#', '');
  return isGroup(h) ? h : 'no-agendaron';
};

type Save = { state: 'saving' | 'saved' | 'error'; msg?: string };

/**
 * Módulo Asistencia: seguimiento post-webinar. Se carga el reporte de participantes de Zoom de la
 * clase, se cruza con los registros del ciclo y con las citas de GHL, y el equipo marca la fase de
 * cada persona (se guarda sola y la ve todo el equipo).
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
  const { isAdmin } = useAuth();
  const { data, loading, error, reload } = useAsync(
    () => Promise.all([fetchAttendanceReport(launchId), fetchAttendanceUpload(launchId), fetchSalesReps(), fetchFollowups(launchId)]),
    [launchId],
  );
  useLiveReload(
    [{ table: 'webinar_attendance', filter: `launch_id=eq.${launchId}` }, { table: 'webinar_followup', filter: `launch_id=eq.${launchId}` }, 'ghl_appointments'],
    reload,
    { delayMs: 1500 },
  );

  const [tab, setTab] = useState<Group>(readHash);
  useEffect(() => {
    const on = () => setTab(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const goTab = (g: Group) => {
    window.history.replaceState(null, '', `#${g}`);
    setTab(g);
  };

  const [query, setQuery] = useState('');
  const [sdr, setSdr] = useState<string>('all');
  const [onlyQualified, setOnlyQualified] = useState(false);
  const [phaseFilter, setPhaseFilter] = useState<Phase | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [preview, setPreview] = useState<ZoomReport | null>(null);
  const [matching, setMatching] = useState<AttendanceRow | null>(null);
  const [editingMinutes, setEditingMinutes] = useState(false);
  // Fases cambiadas en esta pestaña (se ven al instante, antes de la recarga) y su estado de guardado.
  const [localPhase, setLocalPhase] = useState<Record<string, Phase>>({});
  const [saves, setSaves] = useState<Record<string, Save>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const rows = data?.[0] ?? [];
  const upload = data?.[1] ?? null;
  const reps = data?.[2] ?? [];
  const followups = data?.[3] ?? [];
  const repName = (id: string | null) => (id ? reps.find((r) => r.id === id)?.name ?? null : null);
  const classMinutes = upload?.class_minutes ?? upload?.duration_min ?? Math.max(60, ...rows.map((r) => r.minutes ?? 0));

  const saved = useMemo(() => new Map(followups.map((f) => [f.email, f.phase])), [followups]);
  const phaseOfRow = (r: AttendanceRow): Phase => {
    const k = followupKey(r);
    return localPhase[k] ?? saved.get(k) ?? defaultPhase(r);
  };
  const savedPhase = (r: AttendanceRow) => localPhase[followupKey(r)] ?? saved.get(followupKey(r));

  const attended = rows.filter((r) => r.kind === 'asistio' && !r.excluded);
  const hidden = rows.filter((r) => r.kind === 'asistio' && r.excluded);
  const noShows = rows.filter((r) => r.kind === 'no_asistio');
  const registeredCount = noShows.length + attended.filter((r) => r.registered).length;
  const attendedRegistered = attended.filter((r) => r.registered);
  const qualifiedTotal = noShows.filter((r) => r.califica).length + attendedRegistered.filter((r) => r.califica).length;
  const qualifiedAttended = attendedRegistered.filter((r) => r.califica).length;
  const classStart = upload?.started_at ? Date.parse(upload.started_at) : null;

  const inGroup = (g: Group) =>
    (g === 'no-asistieron' ? noShows : showHidden ? [...attended, ...hidden] : attended).filter((r) => groupOf(r, savedPhase(r)) === g);
  const counts = Object.fromEntries(GROUPS.map((g) => [g.key, inGroup(g.key).length])) as Record<Group, number>;

  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const tabRows = inGroup(tab);
  // Todo menos la fase: así los chips de fase muestran cuántos hay de cada una con el resto de los filtros.
  const filtered = tabRows
    .filter((r) => !onlyQualified || r.califica)
    .filter((r) => sdr === 'all' || (sdr === 'none' ? !r.sdr_id : r.sdr_id === sdr))
    .filter((r) => {
      if (!q) return true;
      const text = `${r.name ?? ''} ${r.email ?? ''} ${r.zoom_email ?? ''} ${r.zoom_name ?? ''}`.toLowerCase();
      return text.includes(q) || (qDigits.length >= 4 && (r.phone ?? '').replace(/\D/g, '').includes(qDigits));
    });
  const phaseCounts = Object.fromEntries(PHASES.map((p) => [p.key, filtered.filter((r) => phaseOfRow(r) === p.key).length])) as Record<Phase, number>;
  const list = filtered
    .filter((r) => !phaseFilter || phaseOfRow(r) === phaseFilter)
    .sort((a, b) =>
      tab === 'no-asistieron'
        ? Number(Boolean(b.califica)) - Number(Boolean(a.califica)) || (a.name ?? a.email ?? '').localeCompare(b.name ?? b.email ?? '', 'es', { sensitivity: 'base' })
        : (b.minutes ?? 0) - (a.minutes ?? 0),
    );

  const changePhase = async (r: AttendanceRow, phase: Phase) => {
    const k = followupKey(r);
    if (!k) return;
    setLocalPhase((m) => ({ ...m, [k]: phase }));
    setSaves((m) => ({ ...m, [k]: { state: 'saving' } }));
    try {
      await setFollowup(launchId, k, phase);
      setSaves((m) => ({ ...m, [k]: { state: 'saved' } }));
    } catch (e) {
      setSaves((m) => ({ ...m, [k]: { state: 'error', msg: (e as Error).message } }));
      setLocalPhase((m) => {
        const n = { ...m };
        delete n[k];
        return n;
      });
    }
  };

  const copy = async (what: 'emails' | 'phones') => {
    try {
      const n = await copyLines(
        what === 'emails' ? list.map((r) => r.email ?? r.zoom_email) : list.map((r) => normalizePhone(r.phone).phone),
      );
      setCopied(`${n} ${what === 'emails' ? 'emails' : 'teléfonos'} copiados`);
    } catch {
      setCopied('No se pudo copiar');
    }
    setTimeout(() => setCopied(null), 2500);
  };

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

  const group = GROUPS.find((g) => g.key === tab)!;
  const attendeeTab = tab !== 'no-asistieron';

  return (
    <>
      <div className="toolbar">
        <p className="muted">
          {upload
            ? <>Lista de Zoom de <strong>{launchName}</strong>{upload.started_at ? ` · ${fmtDateTime(upload.started_at)}` : ''}. Cargada {fmtDateTime(upload.uploaded_at)}{upload.uploaded_by ? ` por ${upload.uploaded_by}` : ''}.</>
            : <>Cargá el reporte de participantes de Zoom de <strong>{launchName}</strong> (CSV) para armar el seguimiento.</>}
        </p>
        <div className="toolbar__right">
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
          {isAdmin && (
            <button className={`btn ${upload ? 'btn--ghost' : 'btn--primary'}`} onClick={() => fileInput.current?.click()}>
              {upload ? 'Cargar otra lista' : 'Cargar lista de Zoom'}
            </button>
          )}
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
        <div className="kpis asistencia-kpis">
          <Kpi label="Registros en el CRM" value={registeredCount} hint="Se registraron en esta clase" />
          <Kpi label="Personas en el Zoom" value={attended.length} hint={`Únicas por email${hidden.length ? ` · ${hidden.length} no cuentan` : ''}`} />
          <Kpi label="Con registro · sin registro" value={`${attendedRegistered.length} · ${attended.length - attendedRegistered.length}`} hint="De los que entraron al Zoom" />
          <Kpi label="Calificados que asistieron" value={`${qualifiedAttended} de ${qualifiedTotal}`} hint={qualifiedTotal ? `${Math.round((qualifiedAttended / qualifiedTotal) * 100)}% de los calificados` : 'No hay calificados'} />
          <Kpi
            label="Duración de la clase"
            value={`${classMinutes} min`}
            hint={
              isAdmin ? (
                <button type="button" className="link-btn" onClick={() => setEditingMinutes(true)}>
                  {upload?.class_minutes ? 'Elegida a mano · cambiar' : 'Según Zoom · cambiar'}
                </button>
              ) : upload?.class_minutes ? 'Elegida a mano' : 'Según Zoom'
            }
          />
        </div>

        <div className="seg asistencia-tabs" role="tablist" aria-label="Grupo">
          {GROUPS.map((g) => (
            <a
              key={g.key}
              href={`#${g.key}`}
              role="tab"
              aria-selected={tab === g.key}
              className={`seg__opt${tab === g.key ? ' is-on' : ''}`}
              onClick={(e) => {
                e.preventDefault();
                goTab(g.key);
              }}
            >
              {g.label} <span className="muted">{counts[g.key]}</span>
            </a>
          ))}
        </div>
        <p className="muted asistencia-help">{group.help}</p>

        <div className="toolbar asistencia-filters">
          <div className="filters">
            <input className="field field--search" type="search" placeholder="Buscar por nombre, email o teléfono…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Selector className="field field--select" value={sdr} onChange={(e) => setSdr(e.target.value)} aria-label="SDR">
              <option value="all">Todos los SDR</option>
              {reps.filter((r) => r.sdr_status || rows.some((x) => x.sdr_id === r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              <option value="none">Sin SDR</option>
            </Selector>
            <label className="asistencia-check">
              <input type="checkbox" checked={onlyQualified} onChange={(e) => setOnlyQualified(e.target.checked)} /> Solo calificados
            </label>
            {attendeeTab && hidden.length > 0 && (
              <button type="button" className={`chip${showHidden ? ' is-active' : ''}`} onClick={() => setShowHidden((v) => !v)}>Ver los que no cuentan ({hidden.length})</button>
            )}
          </div>
        </div>

        <div className="chips asistencia-phases">
          <button type="button" className={`chip${!phaseFilter ? ' is-active' : ''}`} onClick={() => setPhaseFilter(null)}>
            Todas las fases <span className="muted">{filtered.length}</span>
          </button>
          {PHASES.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`chip phase-chip${phaseFilter === p.key ? ' is-active' : ''}`}
              style={{ ['--phase' as string]: p.color }}
              onClick={() => setPhaseFilter(phaseFilter === p.key ? null : p.key)}
            >
              <span className="phase-dot" /> {p.label} <span className="muted">{phaseCounts[p.key]}</span>
            </button>
          ))}
        </div>

        <div className="toolbar asistencia-tools">
          <span className="muted">{list.length} de {tabRows.length} visibles</span>
          <div className="filters">
            <button type="button" className="btn btn--ghost btn--sm" disabled={!list.length} onClick={() => copy('emails')}>Copiar emails</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!list.length} onClick={() => copy('phones')}>Copiar teléfonos</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={!list.length} onClick={download}>Descargar CSV</button>
            {copied && <span className="muted">{copied}</span>}
          </div>
        </div>

        <State loading={false} error={null} empty={!list.length} emptyState={{ title: 'Nadie en esta lista', text: 'Probá con otra pestaña o sacá algún filtro.' }}>
          <div className="glass table-wrap">
            <table className="table asistencia-table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Email</th>
                  <th>Teléfono</th>
                  <th>Fase</th>
                  <th>SDR</th>
                  {attendeeTab && <th>Minutos en la clase</th>}
                  {attendeeTab && <th>Entrada · salida</th>}
                  <th>Notas</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const k = followupKey(r);
                  return (
                    <Row
                      key={r.attendance_id ?? r.lead_launch_id ?? r.email}
                      r={r}
                      attendeeTab={attendeeTab}
                      phase={phaseOfRow(r)}
                      save={saves[k]}
                      canEdit={isAdmin}
                      onPhase={(p) => changePhase(r, p)}
                      sdr={repName(r.sdr_id)}
                      closer={repName(r.appt_closer_id)}
                      classMinutes={classMinutes}
                      classStart={classStart}
                      suggestions={r.kind === 'asistio' && !r.lead_id ? suggestMatches(r, noShows) : []}
                      busy={busy}
                      onMatch={(leadId) => r.attendance_id && run(`${r.attendance_id}:match`, () => setAttendanceLead(r.attendance_id!, leadId))}
                      onPick={() => setMatching(r)}
                      onHide={(v) => r.attendance_id && run(`${r.attendance_id}:hide`, () => setAttendanceExcluded(r.attendance_id!, v, v ? 'No cuenta' : undefined))}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginTop: 10 }}>
            La fase se guarda sola al elegirla y la ve todo el equipo. «Agendó» = tiene una cita de GHL que no está cancelada (por lead, email o teléfono). Los teléfonos se muestran en formato 549…; el dato del lead no cambia.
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
          <p className="muted">Se guarda como la asistencia de <strong>{launchName}</strong>{upload ? ' y reemplaza la lista anterior (lo que cruzaste a mano, lo que no cuenta y las fases se mantienen)' : ''}.</p>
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

      {editingMinutes && (
        <MinutesModal
          current={upload?.class_minutes ?? null}
          zoom={upload?.duration_min ?? null}
          onClose={() => setEditingMinutes(false)}
          onSave={(m) => {
            setEditingMinutes(false);
            run('minutes', () => setClassMinutes(launchId, m));
          }}
        />
      )}
    </>
  );
}

function Row({ r, attendeeTab, phase, save, canEdit, onPhase, sdr, closer, classMinutes, classStart, suggestions, busy, onMatch, onPick, onHide }: {
  r: AttendanceRow;
  attendeeTab: boolean;
  phase: Phase;
  save?: Save;
  canEdit: boolean;
  onPhase: (p: Phase) => void;
  sdr: string | null;
  closer: string | null;
  classMinutes: number;
  classStart: number | null;
  suggestions: AttendanceRow[];
  busy: string | null;
  onMatch: (leadId: string | null) => void;
  onPick: () => void;
  onHide: (hide: boolean) => void;
}) {
  const id = r.attendance_id;
  const attendee = r.kind === 'asistio';
  const mainEmail = attendee ? r.zoom_email ?? r.email : r.email;
  const regEmail = attendee && r.registered && r.email && r.email.toLowerCase() !== (r.zoom_email ?? '').toLowerCase() ? r.email : null;
  const tel = normalizePhone(r.phone);
  const p = phaseOf(phase);
  const pct = Math.min(100, Math.round(((r.minutes ?? 0) / Math.max(classMinutes, 1)) * 100));
  const callPrevia = Boolean(r.appt_id && r.appt_created_at && classStart && Date.parse(r.appt_created_at) < classStart);

  return (
    <tr className={r.excluded ? 'is-off' : undefined}>
      <td>
        <div className="cell-main">
          {r.lead_launch_id ? <Link to={`/admin/leads/${r.lead_launch_id}`}>{r.name || mainEmail || '—'}</Link> : <span>{r.name || r.zoom_name || '—'}</span>}
        </div>
        {attendee && r.zoom_name && r.name && r.zoom_name !== r.name && <div className="cell-sub" title="Nombre en Zoom">Zoom: {r.zoom_name}</div>}
      </td>
      <td>
        <div>{mainEmail ?? '—'}</div>
        {regEmail && <div className="cell-sub">registro: {regEmail}</div>}
      </td>
      <td>
        {tel.phone ? (
          <div className="asistencia-phone">
            <span>{tel.phone}</span>
            <WhatsAppButton phone={tel.phone} small />
          </div>
        ) : <span className="muted">—</span>}
        {tel.raro && <div className="cell-sub"><Pill tone="warn">Teléfono raro</Pill></div>}
      </td>
      <td>
        <Selector
          className="field field--select phase-select"
          style={{ ['--phase' as string]: p.color }}
          value={phase}
          disabled={!canEdit || save?.state === 'saving'}
          title={canEdit ? 'Se guarda solo' : 'Sin permiso para cambiar la fase'}
          onChange={(e) => onPhase(e.target.value as Phase)}
          aria-label="Fase"
        >
          {PHASES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </Selector>
        {save && (
          <div className={`cell-sub phase-save phase-save--${save.state}`}>
            {save.state === 'saving' ? 'Guardando…' : save.state === 'saved' ? 'Guardado' : `No se guardó: ${save.msg ?? 'error'}`}
          </div>
        )}
      </td>
      <td>{sdr ?? <span className="muted">—</span>}</td>
      {attendeeTab && (
        <td>
          <div className="cell-main">{r.minutes ?? 0} min</div>
          <div className="mins-bar" title={`${pct}% de la clase`}><span style={{ width: `${pct}%` }} /></div>
          {(r.joins ?? 1) > 1 && <div className="cell-sub">Entró {r.joins} veces</div>}
        </td>
      )}
      {attendeeTab && <td className="cell-sub">{hhmm(r.first_join)} · {hhmm(r.last_leave)}</td>}
      <td>
        <div className="asistencia-tags">
          {r.califica && <span title={r.inversion_meta ?? undefined}><Pill tone="ok">Calificado</Pill></span>}
          {attendee && !r.registered && <Pill tone="warn">Sin registro</Pill>}
          {attendee && !r.lead_id && suggestions.length > 0 && <Pill tone="warn">Coincidencia aproximada</Pill>}
          {r.excluded && <Pill tone="muted">No cuenta</Pill>}
          {r.appt_id && r.appt_start && <Pill tone="accent">Call {callLabel(r.appt_start)}{closer ? ` con ${closer.split(' ')[0]}` : ''}</Pill>}
          {callPrevia && <Pill tone="muted">Call previa</Pill>}
          {attendee && r.appt_id && !r.registered && <span title="Tiene una cita en GHL pero su email no está entre los registros de esta clase"><Pill tone="warn">Agendó sin estar en los registros</Pill></span>}
          {attendee && r.matched_by === 'otro_ciclo' && <span title="Es un lead de otra clase"><Pill tone="muted">De otra clase</Pill></span>}
        </div>
        {attendee && canEdit && (
          <div className="asistencia-actions">
            {!r.lead_id && suggestions.map((s) => (
              <button key={s.lead_id} type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:match`} title={`Confirmar: ${s.email ?? ''}`} onClick={() => s.lead_id && onMatch(s.lead_id)}>
                ¿Es {s.name || s.email}?
              </button>
            ))}
            {!r.lead_id && <button type="button" className="btn btn--ghost btn--sm" onClick={onPick}>Cruzar…</button>}
            {r.matched_by === 'manual' && <button type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:match`} onClick={() => onMatch(null)}>Deshacer cruce</button>}
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy === `${id}:hide`} onClick={() => onHide(!r.excluded)} title={r.excluded ? 'Volver a contarlo' : 'Prueba, equipo o datos basura'}>
              {r.excluded ? 'Sí cuenta' : 'No cuenta'}
            </button>
          </div>
        )}
      </td>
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

function MinutesModal({ current, zoom, onClose, onSave }: { current: number | null; zoom: number | null; onClose: () => void; onSave: (m: number | null) => void }) {
  const [v, setV] = useState(String(current ?? zoom ?? ''));
  const n = Number(v);
  const ok = Number.isInteger(n) && n > 0 && n <= 600;
  return (
    <Modal title="Duración de la clase" onClose={onClose}>
      <p className="muted">Se usa para la barra de minutos de cada persona.{zoom ? ` Según Zoom duró ${zoom} min.` : ''}</p>
      <input className="field" type="number" min={1} max={600} autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      <div className="asistencia-modal-actions">
        {current != null && <button className="btn btn--ghost" onClick={() => onSave(null)}>Volver a la de Zoom</button>}
        <button className="btn btn--ghost" onClick={onClose}>Cancelar</button>
        <button className="btn btn--primary" disabled={!ok} onClick={() => onSave(n)}>Guardar</button>
      </div>
    </Modal>
  );
}
