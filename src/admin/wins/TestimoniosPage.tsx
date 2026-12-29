// Galería de wins y casos de éxito para marketing: capturas de todos los clientes, con filtros,
// descarga y estadísticas (cuántos llegan a un resultado y en cuánto tiempo).
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDate, fmtMoney } from '../../lib/format';
import { fetchClients } from '../api';
import { Kpi, Pill, State } from '../ui';
import { BarRank } from '../charts';
import { WIN_KIND_LABEL, WIN_SOURCE_LABEL, fetchWins, signedUrls, stageOf, type WinKind } from './api';
import { Selector } from '@/admin/campos/Selector';

const load = () => Promise.all([fetchWins(), fetchClients()]);
const DAY = 86400000;

export default function TestimoniosPage() {
  const { data, loading, error, reload } = useAsync(load, []);
  useLiveReload(['client_wins', 'clients'], reload, { delayMs: 1200 });
  const [kind, setKind] = useState<WinKind | 'all'>('all');
  const [program, setProgram] = useState('all');
  const [consentOnly, setConsentOnly] = useState(false);
  const [withImages, setWithImages] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});

  const [wins = [], clients = []] = data ?? [];
  const clientById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const programs = [...new Set(clients.map((c) => c.program).filter((p): p is string => Boolean(p)))].sort();

  const filtered = wins.filter((w) => {
    const c = clientById.get(w.client_id);
    return (kind === 'all' || w.kind === kind)
      && (program === 'all' || c?.program === program)
      && (!consentOnly || c?.marketing_consent)
      && (!withImages || w.images.length > 0);
  });

  const paths = filtered.flatMap((w) => w.images.map((i) => i.path));
  const key = paths.join('|');
  useEffect(() => {
    let alive = true;
    signedUrls(paths).then((u) => alive && setUrls(u)).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const download = async (path: string) => {
    try {
      const u = await signedUrls([path], true);
      if (u[path]) window.location.href = u[path];
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  };

  // Estadísticas sobre los clientes (todos menos los de baja).
  const base = clients.filter((c) => c.status !== 'baja');
  const winsOf = (id: string) => wins.filter((w) => w.client_id === id);
  const withWin = base.filter((c) => winsOf(c.id).length > 0);
  const withCase = base.filter((c) => stageOf(winsOf(c.id)) === 'caso_exito');
  // Días desde que arrancó hasta su primer win (solo si tiene fecha de inicio).
  const daysToFirst = withWin
    .map((c) => {
      const start = c.start_date ?? c.created_at.slice(0, 10);
      const first = winsOf(c.id).map((w) => w.achieved_on).sort()[0];
      return Math.round((new Date(first).getTime() - new Date(start).getTime()) / DAY);
    })
    .filter((d) => d >= 0);
  const avgDays = daysToFirst.length ? Math.round(daysToFirst.reduce((s, d) => s + d, 0) / daysToFirst.length) : null;
  const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '—');
  const byProgram = programs.map((p) => {
    const cs = base.filter((c) => c.program === p);
    const n = cs.filter((c) => winsOf(c.id).length > 0).length;
    return { label: p, value: cs.length ? Math.round((n / cs.length) * 100) : 0, sub: <span className="muted">% · {n} de {cs.length}</span> };
  });

  return (
    <State loading={loading} error={error}>
      <div className="kpis kpis--4">
        <Kpi label="Clientes con al menos un win" value={withWin.length} hint={`${pct(withWin.length, base.length)} de ${base.length} clientes`} tone={withWin.length ? 'ok' : undefined} />
        <Kpi label="Casos de éxito" value={withCase.length} hint={pct(withCase.length, base.length)} />
        <Kpi label="Días hasta el primer win" value={avgDays ?? '—'} hint={avgDays != null ? `Promedio desde que arrancan · ${daysToFirst.length} clientes` : 'Todavía sin datos'} />
        <Kpi label="Con permiso para marketing" value={base.filter((c) => c.marketing_consent).length} hint={`${base.filter((c) => c.testimonial_recorded).length} con testimonio grabado`} />
      </div>

      {byProgram.length > 0 && (
        <section className="glass panel">
          <div className="panel__head">
            <h2 className="panel__title">Clientes con win por programa</h2>
            <span className="muted">% de los clientes del programa</span>
          </div>
          <BarRank rows={byProgram} total={0} />
        </section>
      )}

      <div className="toolbar">
        <div className="chips">
          {(['all', 'win', 'caso_exito'] as const).map((k) => (
            <button key={k} className={`chip${kind === k ? ' is-active' : ''}`} onClick={() => setKind(k)}>{k === 'all' ? 'Todos' : WIN_KIND_LABEL[k]}</button>
          ))}
        </div>
        <div className="toolbar__right">
          <Selector className="field field--select" value={program} onChange={(e) => setProgram(e.target.value)} aria-label="Programa">
            <option value="all">Todos los programas</option>
            {programs.map((p) => <option key={p} value={p}>{p}</option>)}
          </Selector>
          <label className="check"><input type="checkbox" checked={consentOnly} onChange={(e) => setConsentOnly(e.target.checked)} /> Solo con permiso</label>
          <label className="check"><input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> Solo con capturas</label>
        </div>
      </div>

      {!filtered.length ? (
        <p className="muted">{wins.length ? 'Ningún win coincide con los filtros.' : 'Todavía no hay wins cargados. Se cargan desde la ficha de cada cliente, en «Clientes y pagos».'}</p>
      ) : (
        <div className="wins-grid">
          {filtered.map((w) => {
            const c = clientById.get(w.client_id);
            return (
              <article key={w.id} className="glass wins-card">
                <header className="wins__head">
                  <Pill tone={w.kind === 'caso_exito' ? 'ok' : 'accent'}>{WIN_KIND_LABEL[w.kind]}</Pill>
                  {c?.marketing_consent ? <Pill tone="ok">Con permiso</Pill> : <Pill tone="warn">Sin permiso</Pill>}
                </header>
                <strong>{w.title}</strong>
                <span className="muted">
                  <Link className="link" to={`/admin/clientes/${w.client_id}`}>{c?.full_name ?? 'Cliente'}</Link>
                  {c?.program ? ` · ${c.program}` : ''} · {fmtDate(w.achieved_on)}{w.source ? ` · ${WIN_SOURCE_LABEL[w.source]}` : ''}
                </span>
                {w.amount != null && <span>{fmtMoney(Number(w.amount), w.currency)}</span>}
                {w.description && <p className="wins__desc">{w.description}</p>}
                {w.images.length > 0 && (
                  <div className="wins__thumbs">
                    {w.images.map((img) => (
                      <span key={img.id} className="wins__thumb">
                        <a href={urls[img.path]} target="_blank" rel="noreferrer" title="Abrir captura">
                          {urls[img.path] ? <img src={urls[img.path]} alt={`Captura de ${c?.full_name ?? 'cliente'}`} loading="lazy" /> : <span className="muted">…</span>}
                        </a>
                        <button type="button" className="wins__thumb-dl" onClick={() => download(img.path)} aria-label="Descargar captura" title="Descargar">↓</button>
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </State>
  );
}
