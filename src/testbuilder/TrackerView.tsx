import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import { useCallback, useEffect, useState } from 'react';
import { breakEvenUsd, confirmTrackerSet, listTrackerDays, listTrackerSets, type TbTest } from './api';
import { metaClient } from './metaClient';
import { syncMetaToTracker } from './meta';
import { judgeAll, KPI, kpiFlags, VERDICT, type SetResult } from './tracker';

const WINDOWS = [{ d: 7, l: '7 días' }, { d: 14, l: '14 días' }, { d: 30, l: '30 días' }, { d: 0, l: 'Todo' }];
const usd = (v: number | null) => (v == null ? '—' : `USD ${v.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`);

/** El tracker del test: veredicto por conjunto con las reglas de Genesis. El alumno confirma ganador o no ganador. */
export default function TrackerView({ test, refreshKey }: { test: TbTest; refreshKey?: unknown }) {
  const [win, setWin] = useState(0);
  const [data, setData] = useState<{ be: number | null; res: ReturnType<typeof judgeAll> | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sync, setSync] = useState<{ busy: boolean; msg: string }>({ busy: false, msg: '' });
  const [metaOn, setMetaOn] = useState(false);

  useEffect(() => { metaClient().then((c) => c?.status()).then((s) => setMetaOn(Boolean(s?.connected && s.adAccount))).catch(() => {}); }, []);

  const load = useCallback(async () => {
    try {
      const from = win ? new Date(Date.now() - (win - 1) * 86_400_000).toISOString().slice(0, 10) : undefined;
      // Se traen todos los días: el veredicto se decide con la vida entera del conjunto y la ventana solo recorta lo que se ve.
      const [be, sets, rows] = await Promise.all([breakEvenUsd(test.id), listTrackerSets(test.id), listTrackerDays(test.id)]);
      setData({ be, res: be && sets.length ? judgeAll(sets, rows, be, new Date().toISOString().slice(0, 10), from) : null });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [test.id, win]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const pull = async () => {
    setSync({ busy: true, msg: '' });
    try {
      const r = await syncMetaToTracker(test, win || 30);
      setSync({ busy: false, msg: `Traje ${r.filas} filas de ${r.conjuntos} conjuntos${r.sin_nombre_genesis ? `. ${r.sin_nombre_genesis} filas eran de conjuntos sin el nombre de Genesis o de antes de este test` : ''}${r.conjuntos_con_nombre_repetido ? `. Hay dos conjuntos con el mismo código en la cuenta` : ''}.` });
      void load();
    } catch (e) {
      setSync({ busy: false, msg: e instanceof Error ? e.message : String(e) });
    }
  };

  const syncBar = metaOn ? (
    <div className="tbk__sync">
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => void pull()} disabled={sync.busy}>{sync.busy ? 'Trayendo…' : 'Traer de Meta'}</button>
      {sync.msg && <span className="muted">{sync.msg}</span>}
    </div>
  ) : null;

  const confirm = async (r: SetResult, v: 'ganador' | 'no_ganador') => {
    await confirmTrackerSet(test.id, r.set.code, r.set.confirmed === v ? null : v).catch((e) => setError(e.message));
    void load();
  };

  if (error) return <p className="ia__notice">No pude leer el tracker: {error}</p>;
  if (!data) return <p className="muted">Cargando el tracker…</p>;
  if (!data.be) return <p className="muted">El tracker decide con tu CPA de equilibrio en dólares, que sale de la Oferta. Cuando la Oferta lo guarde, aparece acá.</p>;
  if (!data.res) return <div className="tbk">{syncBar}<p className="muted">Todavía no hay conjuntos. {metaOn ? 'Tocá Traer de Meta cuando tengas conjuntos con el nombre de Genesis.' : 'Cuando cargues tu primer conjunto en Meta, pegale el reporte al Analista y lo anota.'}</p></div>;
  const { results, summary } = data.res;

  return (
    <div className="tbk">
      <VerTutorial t={TUTORIALES.analista} texto="Cómo leer tu tracker" />
      <div className="tbk__top">
        <span>Equilibrio <strong>{usd(data.be)}</strong></span>
        <span>Gasto en la ventana <strong>{usd(summary.gasto_total_usd)}</strong></span>
        <span>Prendidos <strong>{summary.prendidos}</strong></span>
        {summary.tasa_de_acierto != null && <span>Acierto <strong>{summary.tasa_de_acierto} %</strong></span>}
      </div>
      {syncBar}
      <div className="tbp__tabs tbk__win">
        {WINDOWS.map((w) => <button key={w.d} type="button" className={win === w.d ? 'is-on' : ''} onClick={() => setWin(w.d)}>{w.l}</button>)}
      </div>
      <ul className="tbk__list">
        {results.map((r) => {
          const v = VERDICT[r.verdict];
          const isOpen = open === r.set.code;
          return (
            <li key={r.set.code} className={`tbk__set${r.set.active ? '' : ' is-off'}`}>
              <button type="button" className="tbk__head" onClick={() => setOpen(isOpen ? null : r.set.code)} aria-expanded={isOpen}>
                <span className="tbk__code">{r.set.code}<small>{r.set.concept || r.set.name || ''}</small></span>
                <span className="tbk__nums">{usd(r.metrics.spend)} · {r.metrics.sales} ventas · CPA {usd(r.metrics.cpa)}</span>
                <span className={`tbk__chip is-${v.tone}`}>{v.label}</span>
              </button>
              <p className="tbk__reason">{r.set.active ? `Día ${r.day}. ` : 'Apagado. '}{r.reason}</p>
              {r.alerts.map((a) => <p key={a} className="tbk__alert">{a}</p>)}
              {isOpen && (
                <div className="tbk__body">
                  <Kpis r={r} />
                  {r.ads.length > 0 && (
                    <table className="tbk__ads">
                      <thead><tr><th>Anuncio</th><th>Gasto</th><th>Ventas</th><th>CPA</th><th>Hook</th></tr></thead>
                      <tbody>
                        {r.ads.map((a) => (
                          <tr key={a.code} title={a.hint ?? undefined}>
                            <td>{a.code}{a.winner ? ' ★' : ''}<small>{a.hint ?? a.name}</small></td>
                            <td>{usd(a.metrics.spend)}</td>
                            <td>{a.metrics.sales}</td>
                            <td>{usd(a.metrics.cpa)}</td>
                            <td>{a.metrics.hook == null ? '—' : `${Math.round(a.metrics.hook * 100)} %`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
              <div className="tbk__confirm">
                <span className="muted">¿Tu veredicto?</span>
                <button type="button" className={`btn btn--sm ${r.set.confirmed === 'ganador' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => confirm(r, 'ganador')}>Ganador</button>
                <button type="button" className={`btn btn--sm ${r.set.confirmed === 'no_ganador' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => confirm(r, 'no_ganador')}>No ganador</button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted tbk__foot">El tracker solo propone. Apagar y escalar lo hacés vos en el administrador de anuncios.</p>
    </div>
  );
}

function Kpis({ r }: { r: SetResult }) {
  const bad = new Set(kpiFlags(r.metrics).map((f) => f.key));
  const fmt = (key: keyof typeof KPI) => {
    const v = r.metrics[key];
    if (v == null) return '—';
    const f = KPI[key].fmt;
    return f === 'pct' ? `${Math.round(v * 1000) / 10} %` : f === 'usd' ? `USD ${v.toFixed(2)}` : v.toFixed(2);
  };
  return (
    <dl className="tbk__kpis">
      {(Object.keys(KPI) as (keyof typeof KPI)[]).map((k) => (
        <div key={k} className={bad.has(k) ? 'is-bad' : ''}><dt>{KPI[k].label}</dt><dd>{fmt(k)}</dd></div>
      ))}
    </dl>
  );
}
