import { useState } from 'react';
import { relativeTime } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { TimeChart } from '../charts';
import { Kpi } from '../ui';
import { isoDay, type ContentPiece } from '../../funnels/api';
import {
  interactions, loadAccounts, NETWORKS, setAccountVisible, socialStatus, syncSocial, total,
  type Network, type SocialAccount, type SocialData, type SocialPost,
} from '../../funnels/social';
import { shortDate } from './PipelineView';
import Posts from './SocialPosts';
import PostDetail from './SocialPost';
import { Avatar, DAY, hours, inRange, n0, netLabel, pct, rangeStart, small } from './social-formato';

const PERIODS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [365, '1 año']] as const;

/** Publicaciones y métricas de Instagram y YouTube: totales, evolución y cada publicación. */
export default function SocialView({ data, pieces, onChanged, onOpenPiece }: { data: SocialData; pieces: ContentPiece[]; onChanged: () => void; onOpenPiece: (id: string) => void }) {
  const [net, setNet] = useState<Network | 'all'>('all');
  const [days, setDays] = useState<number>(30);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const shown = data.accounts.filter((a) => a.visible);

  const refresh = async () => {
    setBusy(true);
    setError(null);
    try { await syncSocial(); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (!shown.length || setup) return <Setup accounts={data.accounts} onChanged={onChanged} onDone={shown.length ? () => { setSetup(false); void refresh(); } : undefined} />;

  const accounts = shown.filter((a) => net === 'all' || a.platform === net);
  const ids = new Set(accounts.map((a) => a.id));
  const post = open ? data.posts.find((p) => p.id === open) ?? null : null;
  return (
    <>
      <div className="social__bar">
        <div className="seg pipe__seg" role="group" aria-label="Red">
          {[['all', 'Todo'] as const, ...NETWORKS].map(([k, l]) => <button key={k} type="button" aria-pressed={net === k} className={`seg__opt${net === k ? ' is-on' : ''}`} onClick={() => setNet(k)}>{l}</button>)}
        </div>
        <div className="seg pipe__seg" role="group" aria-label="Período">
          {PERIODS.map(([k, l]) => <button key={k} type="button" aria-pressed={days === k} className={`seg__opt${days === k ? ' is-on' : ''}`} onClick={() => setDays(k)}>{l}</button>)}
        </div>
        <div className="social__sync">
          <span className="muted">{data.sync?.ok_at ? `Actualizado ${relativeTime(data.sync.ok_at).toLowerCase()}` : 'Todavía sin actualizar'}</span>
          <button type="button" className="btn btn--ghost" onClick={() => setSetup(true)}>Cuentas</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void refresh()}>{busy ? 'Actualizando…' : 'Actualizar'}</button>
        </div>
      </div>
      {(error ?? data.sync?.error) && <p className="social__warn" role="alert">{error ?? data.sync?.error}</p>}
      {accounts.filter((a) => a.needs_reconnection).map((a) => <p key={a.id} className="social__warn">{netLabel(a.platform)} @{a.username} se desconectó de Zernio: sus números quedaron en la última lectura. Reconectala desde Zernio.</p>)}

      {!accounts.length ? <p className="muted">No hay ninguna cuenta de {netLabel(net as Network)} conectada.</p> : (
        <>
          <Totals data={data} accounts={accounts} posts={data.posts.filter((p) => ids.has(p.account_id))} days={days} />
          <Evolution data={data} accounts={accounts} days={days} />
          <Posts posts={data.posts.filter((p) => ids.has(p.account_id))} accounts={accounts} days={days} pieces={pieces} onOpen={setOpen} />
        </>
      )}
      {post && <PostDetail key={post.id} post={post} account={data.accounts.find((a) => a.id === post.account_id) ?? null} pieces={pieces} onClose={() => setOpen(null)} onChanged={onChanged} onOpenPiece={onOpenPiece} />}
    </>
  );
}

// ---------------------------------------------------------------- Conexión

/** Pasos para conectar y elegir qué cuentas se ven. La clave se carga en Supabase, nunca acá. */
function Setup({ accounts, onChanged, onDone }: { accounts: SocialAccount[]; onChanged: () => void; onDone?: () => void }) {
  const status = useAsync(socialStatus, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(null); try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const ready = status.data?.clave === true;
  return (
    <section className="glass panel social__setup">
      <h2 className="panel__title">{accounts.length ? 'Qué cuentas se ven' : 'Conectar las métricas'}</h2>
      {status.data && !ready && (
        <ol className="social__steps">
          <li>En Zernio, conectá el Instagram y el YouTube de Manu.</li>
          <li>En Zernio, creá una clave de solo lectura en API keys.</li>
          <li>En Supabase, proyecto genesis-platform, abrí Edge Functions y después Secrets. Guardala con el nombre <code>ZERNIO_API_KEY</code>.</li>
        </ol>
      )}
      {status.data && !ready && <button type="button" className="btn" onClick={status.reload}>Ya la cargué</button>}
      {ready && !accounts.length && <p className="muted">La clave está cargada. Traé las cuentas y elegí cuáles se ven.</p>}
      {accounts.length > 0 && (
        <ul className="social__accounts">
          {accounts.map((a) => (
            <li key={a.id}>
              <Avatar account={a} />
              <span><strong>@{a.username}</strong><small className="muted">{netLabel(a.platform)}{a.followers !== null ? ` · ${small(a.followers)} seguidores` : ''}</small></span>
              <label className="check"><input type="checkbox" checked={a.visible} disabled={busy} onChange={(e) => void run(() => setAccountVisible(a.id, e.target.checked))} /> Mostrar</label>
            </li>
          ))}
        </ul>
      )}
      {(error ?? status.error) && <p className="state--error" role="alert">{error ?? status.error}</p>}
      <div className="social__actions">
        {onDone && <button type="button" className="btn btn--primary" disabled={busy} onClick={onDone}>Ver métricas</button>}
        {ready && <button type="button" className={`btn${accounts.length ? ' btn--ghost' : ' btn--primary'}`} disabled={busy} onClick={() => void run(loadAccounts)}>{busy ? 'Buscando…' : accounts.length ? 'Buscar cuentas nuevas' : 'Traer cuentas'}</button>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Totales

function Totals({ data, accounts, posts, days }: { data: SocialData; accounts: SocialAccount[]; posts: SocialPost[]; days: number }) {
  const from = rangeStart(days);
  const now = posts.filter((p) => inRange(p, from, Infinity));
  // Se guarda un año: para «1 año» no hay período anterior con qué comparar.
  const before = days >= 365 ? null : posts.filter((p) => inRange(p, from - days * DAY, from));
  const sum = (list: SocialPost[], f: (p: SocialPost) => number | null) => total(list.map(f));
  const versus = (f: (p: SocialPost) => number | null) => {
    if (!before?.length) return 'De lo publicado en el período';
    const a = sum(now, f);
    const b = sum(before, f);
    return a === null || !b ? 'Sin período anterior' : `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}% contra los ${days} días previos`;
  };
  const onlyYt = accounts.every((a) => a.platform === 'youtube');
  const hasYt = accounts.some((a) => a.platform === 'youtube');
  const ids = new Set(accounts.map((a) => a.id));
  const start = isoDay(new Date(from));
  const range = data.days.filter((d) => ids.has(d.account_id) && d.day >= start);
  const watch = total(range.map((d) => d.watch_minutes));
  // Seguidores ganados: última lectura menos la primera de cada cuenta, dentro del período.
  const gained = total(accounts.map((a) => { const l = range.filter((d) => d.account_id === a.id && d.followers !== null); return l.length > 1 ? l.at(-1)!.followers! - l[0].followers! : null; }));
  const measured = range.filter((d) => d.followers !== null).map((d) => d.day).sort()[0];
  const since = measured && Date.parse(measured) - Date.parse(start) > DAY ? `desde el ${shortDate(`${measured}T12:00:00`)}` : 'en el período';
  const value = (v: number | null) => (v === null ? 'Sin dato' : n0(v));
  const rates = now.map((p) => p.engagement_rate).filter((v): v is number => v !== null);
  return (
    <div className="kpis kpis--4 social__kpis">
      <Kpi label={onlyYt ? 'Suscriptores' : 'Seguidores'} value={value(total(accounts.map((a) => a.followers)))} hint={gained === null ? 'Hoy' : `${gained >= 0 ? '+' : ''}${n0(gained)} ${since}`} />
      <Kpi label="Vistas" value={value(sum(now, (p) => p.views))} hint={versus((p) => p.views)} />
      <Kpi label="Interacciones" value={value(sum(now, interactions))} hint={versus(interactions)} />
      <Kpi label="Publicaciones" value={now.length} hint={before ? `${before.length} en los ${days} días previos` : 'En el último año'} />
      {!onlyYt && <Kpi label="Alcance" value={value(sum(now, (p) => p.reach))} hint={hasYt ? 'Solo Instagram' : versus((p) => p.reach)} />}
      {!onlyYt && <Kpi label="Guardados" value={value(sum(now, (p) => p.saves))} hint={hasYt ? 'Solo Instagram' : versus((p) => p.saves)} />}
      <Kpi label="Interacción promedio" value={rates.length ? pct(rates.reduce((a, b) => a + b, 0) / rates.length) : 'Sin dato'} hint="Por publicación" />
      {hasYt && <Kpi label="Horas vistas" value={watch === null ? 'Sin dato' : hours(watch)} hint={days > 90 ? 'Solo YouTube, últimos 90 días' : 'Solo YouTube, con 2 o 3 días de demora'} />}
    </div>
  );
}

// ---------------------------------------------------------------- Evolución

function Evolution({ data, accounts, days }: { data: SocialData; accounts: SocialAccount[]; days: number }) {
  const [metric, setMetric] = useState<'views' | 'followers'>('views');
  const start = isoDay(new Date(rangeStart(days)));
  // Las vistas por día existen desde que la cuenta se conectó a Zernio; antes no hay nada que graficar.
  const since = (a: SocialAccount) => (a.connected_at ? isoDay(new Date(a.connected_at)) : '');
  const rows = data.days.filter((d) => d.day >= start && accounts.some((a) => a.id === d.account_id && d.day >= since(a)));
  const keys = [...new Set(rows.map((r) => r.day))].sort();
  const series = accounts.map((a) => {
    const mine = new Map(rows.filter((r) => r.account_id === a.id).map((r) => [r.day, r[metric]]));
    return { name: `${netLabel(a.platform)} @${a.username}`, color: a.platform === 'youtube' ? 'var(--chart-1)' : 'var(--chart-2)', values: keys.map((k) => mine.get(k) ?? null) };
  });
  const points = Math.max(0, ...series.map((s) => s.values.filter((v) => v !== null).length));
  return (
    <section className="glass panel social__chart">
      <div className="panel__head">
        <h2 className="panel__title">Día por día</h2>
        <div className="chips">{([['views', 'Vistas'], ['followers', 'Seguidores']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={metric === k} className={`chip chip--sm${metric === k ? ' is-active' : ''}`} onClick={() => setMetric(k)}>{l}</button>)}</div>
      </div>
      {points > 1
        ? <TimeChart keys={keys} series={series} format={(v) => (v === null ? 'Sin dato' : n0(v))} height={220} label={metric === 'views' ? 'Vistas por día' : 'Seguidores por día'} />
        : <p className="muted">La curva se arma con lo que se mide cada día desde que la cuenta se conecta. Mañana ya hay dos puntos.</p>}
    </section>
  );
}
