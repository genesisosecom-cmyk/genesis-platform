import { useLiveReload } from '../lib/realtime';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAsync } from '../lib/useAsync';
import { clientBalance, fetchClients, fetchPayments } from './api';
import { Kpi, Pill, State } from './ui';
import ProgressBar from '../components/ProgressBar';
import ClientFormModal, { STATUS_LABELS } from './ClientForm';
import { fmtDate, fmtMoney } from '../lib/format';
import type { ClientStatus } from '../lib/types';
import { WIN_STAGE_LABEL, fetchWins, stageOf } from './wins/api';
import { stageTone } from './wins/WinsPanel';
import { ACTIVITY_DAYS, activityText, activityTone, clientActivity, fetchActivityInputs, needsAttention, type ActivityLevel } from './activity';

const load = () => Promise.all([fetchClients(), fetchPayments(), fetchActivityInputs(), fetchWins()]);

export default function ClientsPage() {
  const { data, loading, error, reload } = useAsync(load, []);
  useLiveReload(['clients', 'payments', 'client_wins'], reload, { delayMs: 1500 });
  const navigate = useNavigate();
  const [status, setStatus] = useState<ClientStatus | 'all' | 'overdue'>('all');
  // Semáforo del campus: ?campus=rojo abre la lista filtrada (lo usa el aviso del menú).
  const [params, setParams] = useSearchParams();
  const campus = (params.get('campus') ?? 'all') as ActivityLevel | 'all' | 'atencion';
  const setCampus = (v: typeof campus) => setParams((p) => { const n = new URLSearchParams(p); if (v === 'all') n.delete('campus'); else n.set('campus', v); return n; }, { replace: true });
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const [clients = [], payments = [], byUser = new Map<string, string | null>(), wins = []] = data ?? [];
  const now = Date.now();
  const rows = clients.map((c) => ({ client: c, b: clientBalance(c, payments), a: clientActivity(c, byUser, now), stage: stageOf(wins.filter((w) => w.client_id === c.id)) }));
  // El semáforo se cuenta sobre los clientes activos: los pausados o de baja no tienen por qué entrar.
  const activeRows = rows.filter((r) => r.client.status === 'activo');
  const countLevel = (l: ActivityLevel) => activeRows.filter((r) => r.a.level === l).length;
  const attention = rows.filter((r) => needsAttention(r.client, r.a)).length;
  const matchesCampus = (r: (typeof rows)[number]) =>
    campus === 'all' || (campus === 'atencion' ? needsAttention(r.client, r.a) : r.a.level === campus && r.client.status === 'activo');
  const q = query.trim().toLowerCase();
  const filtered = rows.filter(matchesCampus).filter(
    ({ client: c, b }) =>
      (status === 'all' || (status === 'overdue' ? b.overdueCount > 0 : c.status === status)) &&
      (!q || `${c.full_name} ${c.email ?? ''} ${c.company ?? ''} ${c.program ?? ''} ${c.discord_channel ?? ''}`.toLowerCase().includes(q)),
  );

  // Los totales se agrupan por moneda para no mezclar USD con ARS.
  const byCurrency = (pick: (r: (typeof rows)[number]) => number) =>
    Object.entries(
      rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.client.currency]: (acc[r.client.currency] ?? 0) + pick(r) }), {}),
    )
      .filter(([, n]) => n > 0)
      .map(([cur, n]) => fmtMoney(n, cur))
      .join(' · ') || fmtMoney(0);

  return (
    <>
      <div className="kpis kpis--4">
        <Kpi label="Clientes activos" value={clients.filter((c) => c.status === 'activo').length} />
        <Kpi label="Facturado (contratos)" value={byCurrency((r) => r.b.total)} />
        <Kpi label="Cobrado" value={byCurrency((r) => r.b.paid)} tone="ok" />
        <Kpi label="Vencido" value={byCurrency((r) => r.b.overdueAmount)} tone={rows.some((r) => r.b.overdueCount) ? 'warn' : undefined} />
      </div>

      <div className="kpis kpis--4">
        <Kpi label="Activos en el campus" value={countLevel('verde')} tone="ok" hint={`Entraron en los últimos ${ACTIVITY_DAYS.green} días`} />
        <Kpi label="Bajando" value={countLevel('amarillo')} tone={countLevel('amarillo') ? 'warn' : undefined} hint={`${ACTIVITY_DAYS.green + 1} a ${ACTIVITY_DAYS.red - 1} días sin entrar`} />
        <Kpi label="Inactivos" value={countLevel('rojo') + countLevel('nunca')} tone={attention ? 'bad' : undefined} hint={`${ACTIVITY_DAYS.red} días o más${countLevel('nunca') ? ` · ${countLevel('nunca')} nunca entró` : ''}`} />
        <Kpi label="Sin usuario del campus" value={countLevel('sin_usuario')} hint="Clientes activos sin usuario vinculado" />
      </div>

      <div className="toolbar">
        <div className="chips" aria-label="Actividad en el campus">
          {([['all', 'Toda la actividad'], ['atencion', `Necesitan atención${attention ? ` (${attention})` : ''}`], ['verde', 'Activos'], ['amarillo', 'Bajando'], ['rojo', 'Inactivos'], ['nunca', 'Nunca entraron'], ['sin_usuario', 'Sin usuario']] as const).map(([k, label]) => (
            <button key={k} className={`chip${campus === k ? ' is-active' : ''}`} onClick={() => setCampus(k)}>{label}</button>
          ))}
        </div>
      </div>

      <div className="toolbar">
        <div className="chips">
          {(['all', 'overdue', 'activo', 'pausado', 'finalizado', 'baja'] as const).map((s) => (
            <button key={s} className={`chip${status === s ? ' is-active' : ''}`} onClick={() => setStatus(s)}>
              {s === 'all' ? 'Todos' : s === 'overdue' ? 'Con deuda' : STATUS_LABELS[s]}
            </button>
          ))}
        </div>
        <div className="toolbar__right">
          <input className="field field--search" type="search" placeholder="Buscar cliente…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn--primary" onClick={() => setCreating(true)}>+ Nuevo cliente</button>
        </div>
      </div>

      <State loading={loading} error={error} empty={!filtered.length} emptyState={clients.length ? { title: 'Ningún cliente coincide', text: 'Probá con otro filtro o búsqueda.' } : { title: 'Todavía no hay clientes', text: 'Cargá clientes con su plan de cuotas o se crean solos cuando el closer cierra una venta.', action: { label: 'Nuevo cliente', onClick: () => setCreating(true) } }}>
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr><th>Cliente</th><th>Estado</th><th>Campus</th><th>Resultados</th><th>Cuotas</th><th>Pagado</th><th>Próximo vencimiento</th><th>Deuda</th></tr>
            </thead>
            <tbody>
              {filtered.map(({ client: c, b, a, stage }) => (
                <tr key={c.id} className="table__row" onClick={() => navigate(`/admin/clientes/${c.id}`)}>
                  <td>
                    <div className="cell-main">{c.full_name}</div>
                    <div className="cell-sub">{[c.program, c.discord_channel, c.email].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td><Pill tone={c.status === 'activo' ? 'ok' : 'muted'}>{STATUS_LABELS[c.status]}</Pill></td>
                  <td title={a.last ? `Última actividad: ${new Date(a.last).toLocaleString('es-AR')}` : undefined}>
                    <Pill tone={c.status === 'activo' ? activityTone(a.level) : 'muted'}>{activityText(a)}</Pill>
                  </td>
                  <td><Pill tone={stageTone(stage)}>{WIN_STAGE_LABEL[stage]}</Pill></td>
                  <td>{b.paidCount}/{c.installments_count}</td>
                  <td className="cell-progress">
                    <span>{fmtMoney(b.paid, c.currency)} <span className="muted">/ {fmtMoney(b.total, c.currency)}</span></span>
                    <ProgressBar percent={b.percent} />
                  </td>
                  <td>{b.next ? `${fmtDate(b.next.due_date)} · ${fmtMoney(Number(b.next.amount), b.next.currency)}` : '—'}</td>
                  <td>{b.overdueCount ? <Pill tone="warn">{b.overdueCount} vencida{b.overdueCount > 1 ? 's' : ''} · {fmtMoney(b.overdueAmount, c.currency)}</Pill> : <Pill tone="ok">Al día</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>

      {creating && <ClientFormModal client={null} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); reload(); navigate(`/admin/clientes/${id}`); }} />}
    </>
  );
}
