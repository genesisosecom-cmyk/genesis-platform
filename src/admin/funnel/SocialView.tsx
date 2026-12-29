import { useMemo, useState } from 'react';
import { relativeTime } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { TimeChart } from '../charts';
import { Kpi, Modal, Pill } from '../ui';
import { isoDay, type ContentPiece } from '../../funnels/api';
import {
  interactions, linkPost, loadAccounts, NETWORKS, postKind, postTitle, setAccountVisible, socialStatus, syncSocial, total,
  type Network, type SocialAccount, type SocialData, type SocialPost,
} from '../../funnels/social';
import { shortDate } from './PipelineView';
import { Selector } from '@/admin/campos/Selector';

const PERIODS = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [365, '1 año']] as const;
type Sort = 'published' | 'views' | 'interactions' | 'comments' | 'saves' | 'shares';
const SORTS: [Sort, string][] = [['published', 'Más nuevas'], ['views', 'Más vistas'], ['interactions', 'Más interacciones'], ['comments', 'Más comentadas'], ['saves', 'Más guardadas'], ['shares', 'Más compartidas']];
const DAY = 86400000;
const PAGE = 24;

const n0 = (v: number) => v.toLocaleString('es-AR');
const small = (v: number) => (v < 10000 ? n0(v) : v.toLocaleString('es-AR', { notation: 'compact', maximumFractionDigits: 1 }));
const NoData = () => <span className="nodata">Sin dato</span>;
const show = (v: number | null, f: (v: number) => string = small) => (v === null ? <NoData /> : f(v));
const pct = (v: number) => `${v.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
const secs = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`; };
const hours = (min: number) => `${n0(Math.round(min / 60))} h`;
const netLabel = (n: Network) => NETWORKS.find(([k]) => k === n)![1];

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
          <Posts posts={data.posts.filter((p) => ids.has(p.account_id))} days={days} both={net === 'all' && new Set(accounts.map((a) => a.platform)).size > 1} pieces={pieces} onOpen={setOpen} />
        </>
      )}
      {post && <PostSheet post={post} account={data.accounts.find((a) => a.id === post.account_id) ?? null} pieces={pieces} onClose={() => setOpen(null)} onChanged={onChanged} onOpenPiece={onOpenPiece} />}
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

function Avatar({ account }: { account: SocialAccount }) {
  const [broken, setBroken] = useState(false);
  return account.picture_url && !broken
    ? <img className="social__avatar" src={account.picture_url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <span className="social__avatar" aria-hidden="true">{account.username.charAt(0).toUpperCase()}</span>;
}

// ---------------------------------------------------------------- Totales

const inRange = (p: SocialPost, from: number, to: number) => { const t = p.published_at ? Date.parse(p.published_at) : NaN; return t >= from && t < to; };
/** Comienzo del día de hace N-1 días: «7 días» es hoy y los 6 anteriores. */
const rangeStart = (days: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() - (days - 1) * DAY; };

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

// ---------------------------------------------------------------- Publicaciones

const value = (p: SocialPost, s: Sort) => (s === 'published' ? Date.parse(p.published_at ?? '') || 0 : s === 'interactions' ? interactions(p) : p[s]);

function Posts({ posts, days, both, pieces, onOpen }: { posts: SocialPost[]; days: number; both: boolean; pieces: ContentPiece[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<Sort>('published');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const list = useMemo(() => {
    const from = rangeStart(days);
    const text = q.trim().toLowerCase();
    // Sin dato va al final, no como si fuera un 0.
    return posts.filter((p) => inRange(p, from, Infinity) && (!text || p.body.toLowerCase().includes(text))).sort((a, b) => (value(b, sort) ?? -1) - (value(a, sort) ?? -1));
  }, [posts, days, sort, q]);
  const max = Math.max(1, ...list.map((p) => p.views ?? 0));
  const piece = (id: string | null) => (id ? pieces.find((p) => p.id === id) : undefined);
  return (
    <section>
      <div className="social__head">
        <h2 className="section-title">Publicaciones <span className="muted">{list.length}</span></h2>
        <input className="field field--search" type="search" placeholder="Buscar" aria-label="Buscar publicación" value={q} onChange={(e) => setQ(e.target.value)} />
        <Selector className="field field--select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Orden">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Selector>
      </div>
      {!list.length && <p className="muted">{q ? 'Ninguna publicación coincide.' : 'No se publicó nada en este período.'}</p>}
      <ul className="posts">
        {list.slice(0, limit).map((p) => (
          <li key={p.id}>
            <button type="button" className="post glass" onClick={() => onOpen(p.id)}>
              <Thumb post={p} />
              <span className="post__main">
                <span className="post__meta">{both && `${netLabel(p.platform)} · `}{postKind(p)}{p.published_at && ` · ${shortDate(p.published_at)}`}{piece(p.piece_id) && <Pill tone="accent">En el pipeline</Pill>}</span>
                <span className="post__title">{postTitle(p)}</span>
                <span className="post__bar" aria-hidden="true"><i style={{ width: `${((p.views ?? 0) / max) * 100}%` }} /></span>
              </span>
              <span className="post__nums">
                {p.sync_status === 'pending' && p.views === null ? <span className="post__wait">Esperando métricas</span> : <>
                  <span><b>{show(p.views)}</b>vistas</span>
                  <span><b>{show(p.likes)}</b>me gusta</span>
                  <span><b>{show(p.comments)}</b>coment.</span>
                  {p.platform === 'instagram' && <span><b>{show(p.saves)}</b>guard.</span>}
                  {p.platform === 'instagram' && <span className="post__wide"><b>{show(p.shares)}</b>compart.</span>}
                </>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > limit && <button type="button" className="btn btn--ghost posts__more" onClick={() => setLimit((l) => l + PAGE)}>Ver más ({list.length - limit})</button>}
    </section>
  );
}

/** La portada. Los links de Instagram vencen: si no abre, queda un cuadro con el tipo de publicación. */
function Thumb({ post }: { post: SocialPost }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`post__thumb post__thumb--${post.platform}`}>
      {post.thumbnail_url && !broken ? <img src={post.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span>{postKind(post)}</span>}
      {post.duration_s !== null && post.duration_s > 0 && <small>{Math.floor(post.duration_s / 60)}:{String(post.duration_s % 60).padStart(2, '0')}</small>}
    </span>
  );
}

/** Todas las métricas de una publicación, con lo que la red no informa dicho como tal. */
export function PostNumbers({ post: p }: { post: SocialPost }) {
  const ig = p.platform === 'instagram';
  const video = !ig || postKind(p) === 'Reel';
  const rows: [string, React.ReactNode][] = [
    ['Vistas', show(p.views, n0)],
    ['Me gusta', show(p.likes, n0)],
    ['Comentarios', show(p.comments, n0)],
    ...(ig ? [['Alcance', show(p.reach, n0)], ['Compartidos', show(p.shares, n0)], ['Guardados', show(p.saves, n0)]] as [string, React.ReactNode][] : []),
    ['Interacción', show(p.engagement_rate, pct)],
    ...(ig && p.follows !== null ? [['Seguidores que trajo', n0(p.follows)]] as [string, React.ReactNode][] : []),
    ...(ig && video ? [['Tiempo promedio visto', show(p.avg_watch_ms, secs)], ['Lo saltean', show(p.skip_rate, pct)]] as [string, React.ReactNode][] : []),
  ];
  return (
    <>
      <dl className="pnums">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="muted psheet__note">{p.metrics_at ? `Dato de ${relativeTime(p.metrics_at).toLowerCase()}.` : 'Todavía sin métricas.'}{!ig && ' YouTube no informa alcance, guardados ni compartidos por video a Zernio.'}</p>
    </>
  );
}

function PostSheet({ post, account, pieces, onClose, onChanged, onOpenPiece }: { post: SocialPost; account: SocialAccount | null; pieces: ContentPiece[]; onClose: () => void; onChanged: () => void; onOpenPiece: (id: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const linked = pieces.find((p) => p.id === post.piece_id) ?? null;
  const formats = post.platform === 'youtube' ? ['youtube', 'flywheel', 'short'] : ['reel', 'trial_reel', 'historias', 'post'];
  const link = async (id: string | null) => { setError(null); try { await linkPost(post.id, id); onChanged(); } catch (e) { setError((e as Error).message); } };
  return (
    <Modal title={`${netLabel(post.platform)} · ${postKind(post)}`} onClose={onClose}>
      <div className="psheet">
        <div className="social__post">
          <Thumb post={post} />
          <div><p className="social__caption">{post.body || postTitle(post)}</p><p className="muted psheet__note">{account ? `@${account.username}` : ''}{post.published_at ? ` · ${shortDate(post.published_at)}` : ''}</p></div>
        </div>
        <PostNumbers post={post} />
        {linked
          ? <p className="psheet__note">Es la pieza <button type="button" className="link link--btn" onClick={() => onOpenPiece(linked.id)}>{linked.title}</button> <button type="button" className="link link--btn" onClick={() => void link(null)}>Desunir</button></p>
          : (
            <label className="afield"><span className="afield__label">Unir con un video del pipeline</span>
              <Selector className="field field--select" value="" onChange={(e) => void link(e.target.value)}>
                <option value="">Elegir video</option>
                {pieces.filter((p) => p.status !== 'descartado' && formats.includes(p.format)).map((p) => <option key={p.id} value={p.id}>{p.title.slice(0, 80)}</option>)}
              </Selector>
            </label>
          )}
        {error && <p className="state--error" role="alert">{error}</p>}
        {post.url && <a className="btn btn--primary" href={post.url} target="_blank" rel="noopener noreferrer">Ver en {netLabel(post.platform)}</a>}
      </div>
    </Modal>
  );
}
