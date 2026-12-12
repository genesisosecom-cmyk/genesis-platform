import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Kpi, Pill, State } from '../ui';
import { SegmentBadge } from '../../crm/segment';
import { Check, Copy } from '../../components/Icons';
import {
  callStart, connectFathom, disconnectFathom, externals, fetchCalls, fetchLeadsFor, fetchStatus, fmtDuration, summaryPreview, syncFathom,
  type FathomCall, type FathomStatus,
} from './api';

async function load() {
  const [calls, status] = await Promise.all([fetchCalls(), fetchStatus()]);
  const leads = await fetchLeadsFor([...new Set(calls.flatMap((c) => (c.lead_id ? [c.lead_id] : [])))]);
  return { calls, status, leads };
}

type Range = '7' | '30' | 'todo';

/**
 * Banco de llamadas: todas las grabaciones de Fathom de la cuenta vinculada. Llegan solas cuando
 * termina una llamada (webhook de Fathom); al vincular la key se traen las del último mes.
 */
export default function CallsPage() {
  const { data, loading, error, reload } = useAsync(load, []);
  useLiveReload(['fathom_calls'], reload, { delayMs: 2000 });
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<Range>('todo');
  const [onlyLeads, setOnlyLeads] = useState(false);
  const status = data?.status;

  // Mientras se sincroniza, el estado se vuelve a pedir cada 4 s.
  useEffect(() => {
    if (status?.estado !== 'sincronizando') return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [status?.estado, reload]);

  const calls = data?.calls ?? [];
  const q = query.trim().toLowerCase();
  const since = range === 'todo' ? 0 : Date.now() - Number(range) * 86_400_000;
  const rows = calls.filter((c) =>
    (!since || Date.parse(callStart(c)) >= since) &&
    (!onlyLeads || c.lead_id) &&
    (!q || `${c.title} ${c.meeting_title ?? ''} ${c.recorded_by_name ?? ''} ${(c.invitees ?? []).map((i) => `${i.name ?? ''} ${i.email ?? ''}`).join(' ')} ${c.summary_md ?? ''}`.toLowerCase().includes(q)),
  );
  const week = calls.filter((c) => Date.parse(callStart(c)) >= Date.now() - 7 * 86_400_000);
  const totalSec = rows.reduce((t, c) => t + (c.duration_sec ?? 0), 0);

  return (
    <>
      <div className="toolbar">
        <p className="muted">Las grabaciones de Fathom llegan solas cuando termina cada llamada, con el resumen, la transcripción y las tareas.</p>
        <div className="toolbar__right">
          <input className="field field--search" type="search" placeholder="Buscar por título, persona o tema…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>

      <State loading={loading} error={error}>
        {status && <Connection status={status} onChange={reload} />}

        {status?.conectado && (
          <div className="kpis kpis--4">
            <Kpi label="Llamadas en el banco" value={calls.length} />
            <Kpi label="Últimos 7 días" value={week.length} />
            <Kpi label="Con lead de la plataforma" value={calls.filter((c) => c.lead_id).length} hint="Cruzadas por el email del invitado" />
            <Kpi label="Horas grabadas" value={(totalSec / 3600).toLocaleString('es-AR', { maximumFractionDigits: 1 })} hint="De las llamadas filtradas" />
          </div>
        )}

        {(calls.length > 0 || status?.conectado) && (
          <div className="toolbar">
            <div className="chips">
              {([['todo', 'Todas'], ['7', 'Últimos 7 días'], ['30', 'Últimos 30 días']] as [Range, string][]).map(([k, label]) => (
                <button key={k} className={`chip${range === k ? ' is-active' : ''}`} onClick={() => setRange(k)}>{label}</button>
              ))}
              <button className={`chip${onlyLeads ? ' is-active' : ''}`} onClick={() => setOnlyLeads((v) => !v)}>Solo con lead</button>
            </div>
          </div>
        )}

        <State
          loading={false}
          error={null}
          empty={!rows.length}
          emptyState={calls.length
            ? { title: 'Ninguna llamada coincide', text: 'Probá con otra búsqueda o rango.' }
            : { title: 'Todavía no hay llamadas', text: status?.conectado ? 'Se están trayendo las del último mes. Las nuevas llegan solas al terminar cada llamada.' : 'Vinculá la API key de Fathom para empezar.' }}
        >
          <div className="calls-grid">
            {rows.map((c) => <CallCard key={c.id} c={c} lead={c.lead_id ? data?.leads.get(c.lead_id) : undefined} />)}
          </div>
        </State>
      </State>
    </>
  );
}

function CallCard({ c, lead }: { c: FathomCall; lead?: import('../../crm/api').LeadRow }) {
  const ext = externals(c);
  const preview = summaryPreview(c.summary_md);
  const open = (c.action_items ?? []).filter((a) => !a.completed).length;
  return (
    <article className="glass call-card">
      <Link to={`/admin/llamadas/${c.id}`} className="call-card__main">
        <div className="call-card__head">
          <span className="call-card__date">{fmtDateTime(callStart(c))}</span>
          <span className="muted">{fmtDuration(c.duration_sec)}</span>
        </div>
        <h3 className="call-card__title">{c.title || c.meeting_title || 'Llamada sin título'}</h3>
        <div className="call-card__people">
          {ext.length ? ext.map((i) => i.name || i.email).join(', ') : <span className="muted">Sin invitados externos</span>}
          {c.recorded_by_name && <span className="muted"> · grabó {c.recorded_by_name}</span>}
        </div>
        {preview ? <p className="call-card__preview">{preview}</p> : <p className="call-card__preview muted">Fathom todavía no generó el resumen.</p>}
        <div className="call-card__tags">
          {lead && (
            <span className="call-card__lead">
              <Pill tone="accent">Lead: {lead.lead.full_name || lead.lead.email}</Pill>
              <SegmentBadge row={lead} />
              {lead.califica && <Pill tone="ok">Califica</Pill>}
            </span>
          )}
          {open > 0 && <Pill tone="warn">{open} tarea{open === 1 ? '' : 's'}</Pill>}
          {(c.highlights ?? []).length > 0 && <Pill tone="muted">{c.highlights.length} destacado{c.highlights.length === 1 ? '' : 's'}</Pill>}
          {c.meeting_type && <Pill tone="muted">{c.meeting_type}</Pill>}
        </div>
      </Link>
      {(c.share_url || c.url) && (
        <div className="call-card__foot">
          <a className="call-card__fathom" href={c.share_url ?? c.url ?? undefined} target="_blank" rel="noreferrer">Ver en Fathom ↗</a>
          <CopyLink url={(c.share_url ?? c.url)!} />
        </div>
      )}
    </article>
  );
}

/** Botón chico para copiar el link de Fathom de la llamada. */
function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      window.prompt('Copiá el link de Fathom:', url);
    }
  };
  return (
    <button type="button" className={`call-card__copy${done ? ' is-done' : ''}`} onClick={copy}
      title={done ? 'Link copiado' : 'Copiar link de Fathom'} aria-label={done ? 'Link copiado' : 'Copiar link de Fathom'}>
      {done ? <Check width={15} height={15} /> : <Copy width={15} height={15} />}
    </button>
  );
}

function Connection({ status, onChange }: { status: FathomStatus; onChange: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setKey('');
      setReplacing(false);
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (key.trim()) run(() => connectFathom(key.trim()));
  };

  if (!status.conectado || replacing) {
    return (
      <section className="glass panel fathom-connect">
        <h2 className="panel__title">{replacing ? 'Cambiar la API key de Fathom' : 'Vincular Fathom'}</h2>
        <ol className="fathom-connect__steps">
          <li>En Fathom, entrá a <a href="https://fathom.video/customize#api-access-header" target="_blank" rel="noreferrer">Settings → API Access</a>.</li>
          <li>Tocá <strong>Generate API Key</strong>, ponele un nombre (por ejemplo «Plataforma Génesis») y copiala.</li>
          <li>Pegala acá abajo. Se traen solas las llamadas del último mes y desde ahí cada llamada nueva llega al terminar.</li>
        </ol>
        <form className="fathom-connect__form" onSubmit={submit}>
          <input className="field" type="password" autoComplete="off" placeholder="API key de Fathom" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn btn--primary" disabled={busy || key.trim().length < 10}>{busy ? 'Vinculando…' : 'Vincular'}</button>
          {replacing && <button type="button" className="btn btn--ghost" onClick={() => setReplacing(false)}>Cancelar</button>}
        </form>
        <p className="muted">La key queda guardada en el servidor, fuera del alcance del navegador, y no se vuelve a mostrar.</p>
        {err && <p className="state--error">{err}</p>}
      </section>
    );
  }

  const syncing = status.estado === 'sincronizando';
  return (
    <section className="glass panel fathom-status">
      <div className="fathom-status__info">
        <strong>Fathom vinculado</strong>
        {status.cuenta && <span> · {status.nombre ? `${status.nombre} (${status.cuenta})` : status.cuenta}</span>}
        <span className="muted"> · key …{status.key_final}</span>
        <div className="muted">
          {syncing
            ? `Trayendo llamadas… ${status.traidas ?? 0} hasta ahora`
            : status.estado === 'error'
              ? null
              : `Última sincronización: ${status.ultima_sync ? fmtDateTime(status.ultima_sync) : '—'}`}
          {status.vinculado_por && ` · vinculó ${status.vinculado_por} el ${fmtDateTime(status.vinculado_el)}`}
        </div>
        {status.estado === 'error' && <p className="state--error">No se pudieron traer las llamadas: {status.error}</p>}
        {!status.webhook && <p className="state--error">No se pudo crear el webhook en Fathom: las llamadas nuevas no van a llegar solas.</p>}
      </div>
      <div className="fathom-status__actions">
        <button className="btn btn--ghost" disabled={busy || syncing} onClick={() => run(syncFathom)} title="Vuelve a pedir las llamadas desde la última sincronización, por si alguna no llegó.">
          {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
        </button>
        <button className="btn btn--ghost" disabled={busy} onClick={() => setReplacing(true)}>Cambiar key</button>
        <button
          className="btn btn--ghost"
          disabled={busy}
          onClick={() => window.confirm('¿Desvincular Fathom? Las llamadas que ya están en el banco quedan; las nuevas dejan de llegar.') && run(disconnectFathom)}
        >
          Desvincular
        </button>
      </div>
      {err && <p className="state--error">{err}</p>}
    </section>
  );
}
