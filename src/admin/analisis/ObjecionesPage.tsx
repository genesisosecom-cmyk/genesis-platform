import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Kpi, Pill, State } from '../ui';
import { BarRank } from '../charts';
import {
  HANDLED_LABEL, HANDLED_TONE, MATRIX_LABEL, PERIODS, PROGRAMS, TYPE_LABEL,
  addDays, analyzeCall, closerOf, dayStart, fetchAnalyses, fetchInsights, fetchWeeklyReports, fmtDay, periodDays, runWeek, saleGroup, scoreTone, todayAr, weekStartOf,
  type CallAnalysisRow, type Insight, type Period, type SaleInfo, type WeeklyReport,
} from './api';
import { Selector } from '@/admin/campos/Selector';
import { Fecha } from '@/admin/campos/Fecha';

type Tab = 'resumen' | 'objeciones' | 'desempeno' | 'llamadas';
const TABS: [Tab, string][] = [['resumen', 'Resumen semanal'], ['objeciones', 'Objeciones y frases'], ['desempeno', 'Desempeño de closers'], ['llamadas', 'Llamadas analizadas']];

/**
 * Banco de objeciones: lo que dicen los leads en las llamadas de venta (con sus palabras), qué
 * objeciones aparecen y cómo se manejan, y cómo sigue cada closer el script. Lo arma la IA con
 * las grabaciones de Fathom; el resumen de la semana sale solo los viernes a las 23:00.
 */
export default function ObjecionesPage() {
  const [tab, setTab] = useState<Tab>(() => (TABS.find(([k]) => `#${k}` === window.location.hash)?.[0] ?? 'resumen'));
  const [period, setPeriod] = useState<Period>('semana');
  const [custom, setCustom] = useState(() => ({ from: addDays(todayAr(), -13), to: todayAr() }));
  const days = periodDays(period, custom);
  const from = dayStart(days.from);
  const to = dayStart(addDays(days.to, 1));

  const { data, loading, error, reload } = useAsync(
    () => Promise.all([fetchAnalyses(from, to), fetchInsights(from, to), fetchWeeklyReports()]).then(([analyses, insights, reports]) => ({ analyses, insights, reports })),
    [from, to],
  );
  useLiveReload(['call_analyses', 'call_weekly_reports'], reload, { delayMs: 2500 });

  const goTab = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', `#${t}`);
  };

  const analyses = data?.analyses ?? [];
  const sales = analyses.filter((a) => a.status === 'listo' && a.call_type !== 'otra');
  const queued = analyses.filter((a) => a.status === 'pendiente' || a.status === 'procesando').length;
  const objections = (data?.insights ?? []).filter((i) => i.kind === 'objecion');
  const scores = sales.map((a) => a.score).filter((n): n is number => n !== null);

  return (
    <>
      <div className="toolbar">
        <p className="muted">La IA analiza cada llamada de Fathom contra los scripts B2B y B2C. El resumen de la semana sale solo los viernes a las 23:00.</p>
        <div className="toolbar__right">
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>

      {tab !== 'resumen' && (
        <div className="toolbar">
          <div className="chips">
            {PERIODS.map(([k, label]) => (
              <button key={k} className={`chip${period === k ? ' is-active' : ''}`} onClick={() => setPeriod(k)}>{label}</button>
            ))}
          </div>
          {period === 'rango' ? (
            <div className="toolbar__right">
              <Fecha className="field" type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="Desde" />
              <Fecha className="field" type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="Hasta" />
            </div>
          ) : (
            <span className="muted">{fmtDay(days.from)} al {fmtDay(days.to)}</span>
          )}
        </div>
      )}

      <State loading={loading && !data} error={error}>
        {tab !== 'resumen' && (
          <div className="kpis kpis--4">
            <Kpi label="Llamadas de venta analizadas" value={sales.length} hint={queued ? `${queued} en cola` : undefined} />
            <Kpi label="Objeciones detectadas" value={objections.length} />
            <Kpi
              label="Bien manejadas"
              value={objections.length ? `${Math.round((objections.filter((o) => o.handled === 'bien').length / objections.length) * 100)}%` : '—'}
              tone={objections.length && objections.filter((o) => o.handled === 'bien').length / objections.length < 0.5 ? 'warn' : undefined}
            />
            <Kpi label="Puntaje promedio del método" value={scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : '—'} hint="0 a 100, contra el script" />
          </div>
        )}

        <div className="seg asistencia-tabs" role="tablist" aria-label="Vista">
          {TABS.map(([k, label]) => (
            <a key={k} href={`#${k}`} role="tab" aria-selected={tab === k} className={`seg__opt${tab === k ? ' is-on' : ''}`} onClick={(e) => { e.preventDefault(); goTab(k); }}>
              {label}
            </a>
          ))}
        </div>

        {data && tab === 'resumen' && <WeeklyTab reports={data.reports} onChange={reload} />}
        {data && tab === 'objeciones' && <ObjectionsTab insights={data.insights} />}
        {data && tab === 'desempeno' && <PerformanceTab rows={sales} />}
        {data && tab === 'llamadas' && <CallsTab rows={analyses} onChange={reload} />}
      </State>
    </>
  );
}

// ---------- Resumen semanal ----------

function WeeklyTab({ reports, onChange }: { reports: WeeklyReport[]; onChange: () => void }) {
  const current = weekStartOf(Date.now());
  const weeks = useMemo(() => {
    const set = new Set(reports.map((r) => r.week_start));
    set.add(current);
    return [...set].sort().reverse();
  }, [reports, current]);
  const [week, setWeek] = useState(() => reports.find((r) => r.status === 'listo')?.week_start ?? current);
  const r = reports.find((x) => x.week_start === week);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const run = async (force: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await runWeek(week, force);
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const working = r?.status === 'pendiente' || r?.status === 'procesando';
  const rep = r?.report;

  return (
    <div className="stack">
      <section className="glass panel">
        <div className="analisis-week">
          <label className="analisis-week__pick">
            <span className="muted">Semana</span>
            <Selector className="field" value={week} onChange={(e) => setWeek(e.target.value)}>
              {weeks.map((w) => <option key={w} value={w}>Sábado {fmtDay(w)} al viernes {fmtDay(addDays(w, 6))}{w === current ? ' (en curso)' : ''}</option>)}
            </Selector>
          </label>
          <div className="analisis-week__actions">
            {r?.status === 'listo' && rep && (
              <button className="btn btn--ghost" onClick={() => { navigator.clipboard.writeText(reportText(r)); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
                {copied ? 'Copiado' : 'Copiar para marketing'}
              </button>
            )}
            <button className="btn btn--primary" disabled={busy || working} onClick={() => run(false)}>
              {working ? 'Armando…' : r ? 'Actualizar resumen' : 'Armar resumen ahora'}
            </button>
            {r && <button className="btn btn--ghost" disabled={busy || working} onClick={() => window.confirm('¿Volver a analizar todas las llamadas de la semana? Cuesta lo mismo que la primera vez.') && run(true)}>Re-analizar todo</button>}
          </div>
        </div>
        <p className="muted">
          {working
            ? 'Analizando las llamadas de la semana y armando el resumen. Tarda 1 a 2 minutos por llamada; esta página se actualiza sola.'
            : r?.status === 'listo'
              ? `${r.calls_count} llamadas de venta · armado el ${fmtDateTime(r.generated_at)}${r.requested_by_name ? ` · ${r.requested_by_name}` : ''}`
              : r?.status === 'error'
                ? null
                : 'Todavía no se armó. Sale solo el viernes a las 23:00, o armalo ahora con lo que haya.'}
        </p>
        {r?.status === 'error' && <p className="state--error">No se pudo armar: {r.error}</p>}
        {err && <p className="state--error">{err}</p>}
      </section>

      {r?.status === 'listo' && !rep && <section className="glass panel"><p className="muted">No hubo llamadas de venta analizadas esa semana.</p></section>}

      {rep && r?.stats && (
        <>
          <section className="glass panel">
            <h2 className="panel__title">La semana</h2>
            <p>{rep.resumen_equipo}</p>
            <div className="kpis kpis--4">
              <Kpi label="Llamadas de venta" value={r.stats.llamadas} hint={`${r.stats.b2b} B2B · ${r.stats.b2c} B2C`} />
              <Kpi label="Cerradas" value={r.stats.cerradas} hint="Según lo que cargó el closer" />
              <Kpi label="Objeciones" value={r.stats.objeciones.reduce((a, o) => a + o.veces, 0)} />
              <Kpi label="Objeción más repetida" value={r.stats.objeciones[0]?.codigo ?? '—'} hint={r.stats.objeciones[0]?.etiqueta} />
            </div>
            {rep.conclusiones.length > 0 && <ul className="analisis-list">{rep.conclusiones.map((c, i) => <li key={i}>{c}</li>)}</ul>}
          </section>

          <section className="glass panel">
            <h2 className="panel__title">Objeciones clave</h2>
            <div className="analisis-cards">
              {rep.objeciones_clave.map((o, i) => {
                const st = r.stats!.objeciones.find((x) => x.codigo === o.codigo);
                return (
                  <div key={i} className="analisis-card">
                    <div><strong>{o.codigo}</strong> · {o.etiqueta}{st && <span className="muted"> · {st.veces} veces</span>}</div>
                    <p><span className="muted">Por qué aparece:</span> {o.por_que_aparece}</p>
                    <p><span className="muted">Cómo responder:</span> {o.como_responder}</p>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="glass panel">
            <h2 className="panel__title">Cada closer</h2>
            <div className="analisis-cards">
              {rep.por_closer.map((c, i) => {
                const st = r.stats!.por_closer[c.closer];
                return (
                  <div key={i} className="analisis-card">
                    <div className="analisis-card__head">
                      <strong>{c.closer}</strong>
                      {st && <span className="muted">{st.llamadas} llamadas · {st.cerradas} cerradas{st.habla_equipo_pct !== null ? ` · habló el ${st.habla_equipo_pct}%` : ''}</span>}
                      {st?.puntaje_promedio != null && <Pill tone={scoreTone(st.puntaje_promedio)}>{st.puntaje_promedio}/100</Pill>}
                    </div>
                    <p>{c.resumen}</p>
                    <ListBlock title="Fortalezas" items={c.fortalezas} />
                    <ListBlock title="A mejorar" items={c.a_mejorar} />
                    <ListBlock title="Preguntas que más faltaron" items={c.preguntas_que_mas_faltaron} />
                    <p><span className="muted">Foco para la semana que viene:</span> {c.foco_semana_que_viene}</p>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="glass panel">
            <h2 className="panel__title">Para marketing</h2>
            <div className="analisis-cards">
              {rep.marketing.angulos.map((a, i) => (
                <div key={i} className="analisis-card"><strong>{a.angulo}</strong><p className="muted">{a.evidencia}</p></div>
              ))}
            </div>
            <h3 className="analisis-sub">Ideas de contenido</h3>
            <ul className="analisis-list">
              {rep.marketing.ideas_contenido.map((x, i) => <li key={i}><Pill tone="accent">{x.formato}</Pill> {x.idea} <span className="muted">· gancho: «{x.gancho}»</span></li>)}
            </ul>
            <h3 className="analisis-sub">Frases de leads para el copy</h3>
            <ul className="analisis-quotes">{rep.marketing.frases_para_copy.map((q, i) => <li key={i}>«{q}»</li>)}</ul>
            <ListBlock title="Objeciones para romper con contenido" items={rep.marketing.objeciones_a_romper_en_contenido} />
          </section>

          <section className="glass panel">
            <h2 className="panel__title">Acciones para la semana que viene</h2>
            <ul className="analisis-list">{rep.acciones_semana_que_viene.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </section>
        </>
      )}
    </div>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return (
    <>
      <h3 className="analisis-sub">{title}</h3>
      <ul className="analisis-list">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </>
  );
}

function reportText(r: WeeklyReport) {
  const rep = r.report!;
  const lines = [
    `Llamadas de venta · semana del ${fmtDay(r.week_start)} al ${fmtDay(r.week_end)}`,
    '', rep.resumen_equipo, '',
    'Ángulos:', ...rep.marketing.angulos.map((a) => `• ${a.angulo}: ${a.evidencia}`), '',
    'Ideas de contenido:', ...rep.marketing.ideas_contenido.map((x) => `• [${x.formato}] ${x.idea} (gancho: «${x.gancho}»)`), '',
    'Frases de leads:', ...rep.marketing.frases_para_copy.map((q) => `• «${q}»`), '',
    'Objeciones para romper con contenido:', ...rep.marketing.objeciones_a_romper_en_contenido.map((q) => `• ${q}`),
  ];
  return lines.join('\n');
}

// ---------- Objeciones y frases ----------

/** Programa normalizado (el closer lo escribe a mano). */
function programKey(p: string | null) {
  if (!p) return null;
  if (/lite/i.test(p)) return 'Genesis Lite';
  if (/campus/i.test(p)) return 'Campus';
  if (/\bos\b/i.test(p)) return 'Genesis OS';
  return p;
}

type Who = 'todos' | 'compro' | 'no_compro' | `p:${string}`;
const WHO: [Who, string][] = [['todos', 'Todos los leads'], ['compro', 'Compraron'], ...PROGRAMS.map((p) => [`p:${p}`, `Compraron ${p}`] as [Who, string]), ['no_compro', 'No compraron']];
const matchesWho = (who: Who, s: SaleInfo | null) =>
  who === 'todos' ? true
    : who === 'compro' ? saleGroup(s) === 'compro'
      : who === 'no_compro' ? saleGroup(s) === 'no_compro'
        : saleGroup(s) === 'compro' && programKey(s?.program ?? null) === who.slice(2);

function ObjectionsTab({ insights }: { insights: Insight[] }) {
  const [who, setWho] = useState<Who>('todos');
  const [open, setOpen] = useState<string | null>(null);
  const rows = insights.filter((i) => matchesWho(who, i.call.sales_call));
  const objections = rows.filter((i) => i.kind === 'objecion');

  const groups = useMemo(() => {
    const m = new Map<string, { code: string; label: string; items: Insight[] }>();
    for (const o of objections) {
      const code = o.code || 'NUEVA';
      const key = code === 'NUEVA' ? `NUEVA · ${(o.label ?? '').toLowerCase()}` : code;
      const g = m.get(key) ?? { code, label: o.label ?? '', items: [] };
      g.items.push(o);
      m.set(key, g);
    }
    return [...m.entries()].sort((a, b) => b[1].items.length - a[1].items.length);
  }, [objections]);

  const count = (f: (i: Insight) => string | null) => {
    const m = new Map<string, number>();
    for (const o of objections) {
      const k = f(o);
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  };

  return (
    <div className="stack">
      <div className="chips">
        {WHO.map(([k, label]) => <button key={k} className={`chip${who === k ? ' is-active' : ''}`} onClick={() => setWho(k)}>{label}</button>)}
      </div>
      {who !== 'todos' && <p className="muted">Según el resultado y el programa que cargó el closer en la cita. Las llamadas sin resultado cargado no entran en este filtro.</p>}

      <div className="two-col two-col--top">
        <section className="glass panel">
          <h2 className="panel__title">Por tipo (Matriz)</h2>
          <BarRank rows={count((o) => (o.matrix ? MATRIX_LABEL[o.matrix] : null))} />
        </section>
        <section className="glass panel">
          <h2 className="panel__title">Por tema</h2>
          <BarRank rows={count((o) => o.theme)} />
        </section>
      </div>

      <section className="glass panel">
        <h2 className="panel__title">Ranking de objeciones</h2>
        {!groups.length ? <p className="muted">No hay objeciones en este período con este filtro.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Objeción</th><th>Veces</th><th>Bien</th><th>Mal</th><th>No se trató</th><th>En ventas cerradas</th></tr>
              </thead>
              <tbody>
                {groups.map(([key, g]) => {
                  const n = (h: string) => g.items.filter((i) => i.handled === h).length;
                  return (
                    <ObjectionRow key={key} open={open === key} onToggle={() => setOpen(open === key ? null : key)} code={g.code} label={g.label} items={g.items}
                      cells={[g.items.length, n('bien'), n('mal'), n('no_se_trato'), g.items.filter((i) => saleGroup(i.call.sales_call) === 'compro').length]} />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="two-col two-col--top">
        <Quotes title="Dolores, con sus palabras" items={rows.filter((i) => i.kind === 'dolor')} />
        <Quotes title="Deseos, con sus palabras" items={rows.filter((i) => i.kind === 'deseo')} />
      </div>
    </div>
  );
}

function ObjectionRow({ code, label, items, cells, open, onToggle }: { code: string; label: string; items: Insight[]; cells: number[]; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="analisis-row" onClick={onToggle}>
        <td><strong>{code}</strong> <span className="muted">{label}</span> <span className="muted">{open ? '▴' : '▾'}</span></td>
        {cells.map((c, i) => <td key={i}>{c}</td>)}
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <ul className="analisis-quotes">
              {items.map((o) => (
                <li key={o.id}>
                  «{o.quote}»
                  <div className="muted">
                    <Link to={`/admin/llamadas/${o.call.id}`}>{o.call.title || 'Llamada'}</Link>
                    {o.at && ` · min ${o.at}`} · {o.call.closer?.name ?? o.call.recorded_by_name ?? 'Sin closer'}
                    {o.matrix && ` · ${MATRIX_LABEL[o.matrix]}`}
                    {' '}{o.handled && <Pill tone={HANDLED_TONE[o.handled]}>{HANDLED_LABEL[o.handled]}</Pill>}
                  </div>
                  {o.note && <div className="muted">{o.note}</div>}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function Quotes({ title, items }: { title: string; items: Insight[] }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText([...new Set(items.map((i) => i.quote))].join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="glass panel">
      <div className="analisis-card__head">
        <h2 className="panel__title">{title} <span className="muted">{items.length}</span></h2>
        {items.length > 0 && <button className="btn btn--ghost btn--sm" onClick={copy}>{copied ? 'Copiadas' : 'Copiar frases'}</button>}
      </div>
      {!items.length ? <p className="muted">Sin frases en este período.</p> : (
        <ul className="analisis-quotes analisis-quotes--scroll">
          {items.map((i) => (
            <li key={i.id}>«{i.quote}» <div className="muted">{i.label && `${i.label} · `}<Link to={`/admin/llamadas/${i.call.id}`}>{i.call.title || 'Llamada'}</Link>{i.at && ` · min ${i.at}`}</div></li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Desempeño ----------

const top = (xs: string[], n = 5) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x.trim(), (m.get(x.trim()) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
};

function PerformanceTab({ rows }: { rows: CallAnalysisRow[] }) {
  const closers = useMemo(() => {
    const m = new Map<string, CallAnalysisRow[]>();
    for (const r of rows) {
      const k = closerOf(r);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [rows]);

  if (!rows.length) return <section className="glass panel"><p className="muted">No hay llamadas de venta analizadas en este período.</p></section>;
  return (
    <div className="analisis-cards">
      {closers.map(([name, list]) => {
        const sc = list.map((r) => r.score).filter((n): n is number => n !== null);
        const avg = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
        const talk = list.map((r) => r.closer_talk_pct).filter((n): n is number => n !== null);
        const a = list.map((r) => r.analysis!).filter(Boolean);
        const weakBlocks = top(a.flatMap((x) => x.desempeno.bloques.filter((b) => b.estado !== 'bien').map((b) => `${b.bloque} (${b.estado === 'falto' ? 'faltó' : 'mal'})`)));
        return (
          <section key={name} className="glass panel analisis-card">
            <div className="analisis-card__head">
              <h2 className="panel__title">{name}</h2>
              <Pill tone={scoreTone(avg)}>{avg ?? '—'}/100</Pill>
            </div>
            <p className="muted">
              {list.length} llamadas · {list.filter((r) => r.call.sales_call?.result === 'cerro').length} cerradas
              {talk.length > 0 && ` · habló el ${Math.round(talk.reduce((x, y) => x + Number(y), 0) / talk.length)}% en los primeros 30 min`}
            </p>
            <Freq title="Bloques del script que más fallan" rows={weakBlocks} />
            <Freq title="Preguntas que más faltaron" rows={top(a.flatMap((x) => x.desempeno.preguntas_faltantes))} />
            <ListBlock title="Reglas rotas" items={[...new Set(a.flatMap((x) => x.desempeno.reglas_rotas))].slice(0, 5)} />
            <ListBlock title="A mejorar (últimas llamadas)" items={a.slice(0, 3).flatMap((x) => x.desempeno.a_mejorar).slice(0, 6)} />
            <h3 className="analisis-sub">Llamadas</h3>
            <ul className="analisis-list">
              {list.map((r) => (
                <li key={r.fathom_call_id}>
                  <Link to={`/admin/llamadas/${r.fathom_call_id}`}>{r.call.title || 'Llamada'}</Link>
                  <span className="muted"> · {r.call.recording_start_time ? fmtDateTime(r.call.recording_start_time) : ''} · {r.call_type ? TYPE_LABEL[r.call_type] : ''}</span>{' '}
                  <Pill tone={scoreTone(r.score)}>{r.score ?? '—'}</Pill>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Freq({ title, rows }: { title: string; rows: [string, number][] }) {
  if (!rows.length) return null;
  return (
    <>
      <h3 className="analisis-sub">{title}</h3>
      <ul className="analisis-list">{rows.map(([t, n]) => <li key={t}>{t}{n > 1 && <span className="muted"> · {n} veces</span>}</li>)}</ul>
    </>
  );
}

// ---------- Llamadas ----------

const STATUS: Record<CallAnalysisRow['status'], [string, 'ok' | 'warn' | 'bad' | 'muted' | 'accent']> = {
  listo: ['Analizada', 'ok'], pendiente: ['En cola', 'muted'], procesando: ['Analizando…', 'accent'], error: ['Error', 'bad'], omitida: ['Muy corta', 'muted'],
};

function CallsTab({ rows, onChange }: { rows: CallAnalysisRow[]; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setErr(null), [rows]);
  const again = async (id: string) => {
    setBusy(id);
    setErr(null);
    try {
      await analyzeCall(id);
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  if (!rows.length) return <section className="glass panel"><p className="muted">No hay llamadas en análisis en este período. Se ponen en cola el viernes, o desde «Resumen semanal» → «Armar resumen ahora».</p></section>;
  return (
    <section className="glass panel">
      {err && <p className="state--error">{err}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Llamada</th><th>Closer</th><th>Tipo</th><th>Resultado</th><th>Puntaje</th><th>Objeciones</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fathom_call_id}>
                <td><Link to={`/admin/llamadas/${r.fathom_call_id}`}>{r.call.title || 'Llamada'}</Link><div className="muted">{r.call.recording_start_time ? fmtDateTime(r.call.recording_start_time) : ''}</div></td>
                <td>{closerOf(r)}</td>
                <td>{r.call_type ? TYPE_LABEL[r.call_type] : '—'}</td>
                <td>{r.call.sales_call?.result === 'cerro' ? `Cerró${r.call.sales_call.program ? ` · ${r.call.sales_call.program}` : ''}` : r.call.sales_call?.result === 'no_cerro' ? 'No cerró' : r.call.sales_call?.result === 'seguimiento' ? 'Seguimiento' : <span className="muted">Sin cargar</span>}</td>
                <td>{r.score !== null ? <Pill tone={scoreTone(r.score)}>{r.score}</Pill> : '—'}</td>
                <td>{r.analysis?.objeciones.length ?? '—'}</td>
                <td><Pill tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Pill>{r.error && <div className="muted" title={r.error}>{r.error.slice(0, 60)}</div>}</td>
                <td>{(r.status === 'listo' || r.status === 'error') && <button className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => again(r.fathom_call_id)}>{busy === r.fathom_call_id ? '…' : r.status === 'listo' ? 'Re-analizar' : 'Analizar'}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
