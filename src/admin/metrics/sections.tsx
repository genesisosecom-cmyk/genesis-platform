import { useMemo, useState, type ReactNode } from 'react';
import InfoTip, { WithTip } from '../../components/InfoTip';
import { fmtDate } from '../../lib/format';
import { INVESTMENT_LEVELS } from '../../crm/model';
import type { AdsMetrics, Summary } from './api';
import { FUNNEL_STEPS, SUMMARY, SUMMARY_KEY, fmt, trend, type Def } from './defs';
import { TrendArrow } from './charts';
import { BarRank, FunnelSteps, TimeChart } from '../charts';
import { derive, type MetaState } from './meta';

/** Título de sección con su ⓘ. */
export function SectionTitle({ id, children, tip }: { id: string; children: ReactNode; tip?: string }) {
  return <h2 className="section-title mx__title" id={id}><WithTip tip={tip}>{children}</WithTip></h2>;
}

/** Tarjeta de un número con ⓘ y flecha de hoy contra ayer. */
export function Stat({ def, value, today, yesterday, sub }: { def: Def; value: unknown; today?: unknown; yesterday?: unknown; sub?: ReactNode }) {
  return (
    <div className="glass kpi mx__stat">
      <span className="eyebrow with-tip">{def.label}<InfoTip text={def.tip} /></span>
      <span className="kpi__value">{fmt(value, def.fmt)}</span>
      <span className="mx__stat-foot">
        {today !== undefined && <TrendArrow t={trend(def, today, yesterday)} />}
        {sub && <span className="muted kpi__hint">{sub}</span>}
      </span>
    </div>
  );
}

// ---------- Métricas de Meta para «Cómo viene la pauta» ----------

const META_DEFS: Def[] = [
  { key: 'spend', label: 'Inversión', fmt: 'usd', tip: 'Lo gastado en Meta Ads en el período.' },
  { key: 'cpl', label: 'CPL', fmt: 'usd2', tip: 'Inversión sobre opt-ins de pauta (costo por registro).', up: false },
  { key: 'cpl_calificado', label: 'CPL calificado', fmt: 'usd2', tip: 'Inversión sobre calificados de pauta.', up: false },
  { key: 'cpm', label: 'CPM', fmt: 'usd2', tip: 'Inversión por cada 1.000 impresiones.', up: false },
  { key: 'ctr', label: 'CTR del link', fmt: 'pct', tip: 'Clics al link sobre impresiones.', up: true },
  { key: 'clic_landing', label: 'Clic → landing', fmt: 'pct', tip: 'Visitas a la landing (Meta) sobre clics al link.', up: true },
  { key: 'conversion', label: 'Conversión de la landing', fmt: 'pct', tip: 'Opt-ins de pauta sobre visitas a la landing que mide Meta.', up: true },
  { key: 'impressions', label: 'Impresiones', fmt: 'num', tip: 'Veces que se mostraron los anuncios.' },
  { key: 'reach', label: 'Alcance', fmt: 'num', tip: 'Personas distintas que vieron los anuncios.' },
  { key: 'frequency', label: 'Frecuencia', fmt: 'x', tip: 'Veces promedio que cada persona vio los anuncios.' },
  { key: 'clicks', label: 'Clics al link', fmt: 'num', tip: 'Clics en el link del anuncio.', up: true },
  { key: 'lpv', label: 'Visitas a la landing (Meta)', fmt: 'num', tip: 'Cargas de la landing que registra el píxel de Meta (landing_page_view).', up: true },
];

/** Bloques de la lista de «Cómo viene la pauta» (los que no van en grande). */
const KV_GROUPS: [string, string[]][] = [
  ['Registros y visitas', ['optins', 'optins_sin_anuncio', 'calificados', 'visitas_pauta', 'visitas', 'calificados_por_visita']],
  ['Grupo de WhatsApp', ['grupo', 'pct_grupo', 'grupo_pauta']],
  ['Contacto del equipo', ['tasa_contacto', 'pickup', 'pct_contestaron', 'calificacion_real']],
];

/** Una fila por día con todo junto: lo de la base + lo de Meta. */
function dailyRows(m: AdsMetrics, meta: MetaState) {
  const md = meta.kind === 'ok' ? new Map(meta.data.por_dia.map((d) => [d.dia, d])) : null;
  return m.por_dia.map((d) => {
    const x = md?.get(d.dia);
    const der = x ? derive({ ...x, optins: d.optins_pauta ?? 0, calificados: d.calificados_pauta ?? 0 }) : null;
    return { ...d, ...(x ?? {}), ...(der ?? {}) } as Record<string, unknown> & { dia: string };
  });
}

export function PautaSection({ m, meta }: { m: AdsMetrics; meta: MetaState }) {
  const rows = useMemo(() => dailyRows(m, meta), [m, meta]);
  const today = rows.find((r) => r.dia === m.hoy);
  const yest = rows.find((r) => r.dia === shift(m.hoy, -1));
  const defs = SUMMARY.filter((d) => SUMMARY_KEY.includes(d.key));
  const rest = SUMMARY.filter((d) => !SUMMARY_KEY.includes(d.key));
  const metaOk = meta.kind === 'ok' ? meta.data : null;
  const metaTotal = metaOk ? { ...metaOk.total, ...derive({ ...metaOk.total, optins: m.resumen.optins_pauta ?? 0, calificados: m.resumen.calificados_pauta ?? 0 }) } : null;
  const chartDefs = [...SUMMARY, ...(metaOk ? META_DEFS : [])];
  const [metric, setMetric] = useState('optins_pauta');
  const chartDef = chartDefs.find((d) => d.key === metric) ?? SUMMARY[1];
  const cols = [...SUMMARY, ...(metaOk ? META_DEFS.filter((d) => ['spend', 'cpl', 'cpl_calificado', 'cpm', 'ctr', 'clicks', 'lpv'].includes(d.key)) : [])];

  const val = (d: Def) => (m.resumen as Record<string, unknown>)[d.key];
  const metaVal = (d: Def) => (metaTotal as Record<string, unknown> | null)?.[d.key];
  const kvRow = (d: Def, v: unknown) => (
    <div key={d.key} className="kv__row">
      <dt><WithTip tip={d.tip}>{d.label}</WithTip></dt>
      <dd>{fmt(v, d.fmt)} <TrendArrow t={trend(d, today?.[d.key], yest?.[d.key])} /></dd>
    </div>
  );
  // El resto de los números, agrupados por tema (son los mismos que antes iban en una sola lista).
  const grouped = KV_GROUPS.flatMap(([, keys]) => keys);
  const groups = [...KV_GROUPS, ['Otros', rest.map((d) => d.key).filter((k) => !grouped.includes(k))] as [string, string[]]]
    .map(([title, keys]) => [title, rest.filter((d) => keys.includes(d.key))] as const)
    .filter(([, ds]) => ds.length);

  return (
    <>
      <div className="mx__group">
        <span className="eyebrow mx__group-title">Resultados</span>
        <div className="mx__stats">
          {defs.map((d) => (
            <Stat key={d.key} def={d} value={val(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} />
          ))}
        </div>
      </div>
      {metaTotal && (
        <div className="mx__group">
          <span className="eyebrow mx__group-title">Inversión en Meta</span>
          <div className="mx__stats mx__stats--3">
            {META_DEFS.slice(0, 3).map((d) => (
              <Stat key={d.key} def={d} value={metaVal(d)} today={today?.[d.key]} yesterday={yest?.[d.key]} />
            ))}
          </div>
        </div>
      )}
      <div className="mx__blocks">
        {groups.map(([title, ds]) => (
          <div key={title} className="glass panel mx__block">
            <h3 className="panel__title">{title}</h3>
            <dl className="kv">{ds.map((d) => kvRow(d, val(d)))}</dl>
          </div>
        ))}
        {metaTotal && metaOk && (
          <div className="glass panel mx__block mx__block--wide">
            <h3 className="panel__title">Meta Ads</h3>
            <dl className="kv mx__kvcols">
              {META_DEFS.slice(3).map((d) => kvRow(d, metaVal(d)))}
              <div className="kv__row">
                <dt><WithTip tip="Anuncios de las campañas activas según su estado de entrega en Meta (los de campañas pausadas no se cuentan).">Anuncios</WithTip></dt>
                <dd>{metaOk.estados.activos} activos · {metaOk.estados.en_revision} en revisión · {metaOk.estados.rechazados} rechazados{metaOk.estados.con_problemas ? ` · ${metaOk.estados.con_problemas} con problemas` : ''}</dd>
              </div>
            </dl>
          </div>
        )}
      </div>
      <div className="glass panel">
        <div className="panel__head">
          <h3 className="panel__title"><WithTip tip={chartDef.tip}>Día por día</WithTip></h3>
          <select className="field field--select mx__select" value={metric} onChange={(e) => setMetric(e.target.value)} aria-label="Métrica del gráfico">
            {chartDefs.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </div>
        <TimeChart keys={rows.map((r) => r.dia)} label={`${chartDef.label} por día`} area
          series={[{ name: chartDef.label, values: rows.map((r) => (r[chartDef.key] === null || r[chartDef.key] === undefined ? null : Number(r[chartDef.key]))) }]}
          format={(v) => fmt(v, chartDef.fmt)} />
        <DayTable rows={rows} cols={cols} />
      </div>
    </>
  );
}

function DayTable({ rows, cols }: { rows: (Record<string, unknown> & { dia: string })[]; cols: Def[] }) {
  return (
    <div className="table-wrap mx__daytable">
      <table className="table table--num">
        <thead>
          <tr>
            <th>Día</th>
            {cols.map((c) => <th key={c.key}><WithTip tip={c.tip}>{c.label}</WithTip></th>)}
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.dia}>
              <td className="mx__day">{shortDate(r.dia)}</td>
              {cols.map((c) => <td key={c.key}>{fmt(r[c.key], c.fmt)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const shortDate = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  return `${WEEKDAY[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
};

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

// ---------- De dónde vienen ----------

export function SourcesSection({ m }: { m: AdsMetrics }) {
  const tips = {
    visitas: 'Visitas a la landing de esta fuente.',
    optins: 'Registros de esta fuente.',
    conv: 'Opt-ins sobre visitas de esta fuente.',
    cal: 'Registros de esta fuente que invierten 100 dólares por día o más.',
    grupo: 'Registros de esta fuente que entraron al grupo de WhatsApp.',
  };
  if (!m.fuentes.length) return <div className="state muted">Sin datos en el rango.</div>;
  return (
    <div className="glass table-wrap">
      <table className="table table--num">
        <thead>
          <tr>
            <th>Fuente</th>
            <th><WithTip tip={tips.visitas}>Visitas</WithTip></th>
            <th><WithTip tip={tips.optins}>Opt-ins</WithTip></th>
            <th><WithTip tip={tips.conv}>Conversión</WithTip></th>
            <th><WithTip tip={tips.cal}>Calificados</WithTip></th>
            <th><WithTip tip={tips.grupo}>Entraron al grupo</WithTip></th>
          </tr>
        </thead>
        <tbody>
          {m.fuentes.map((f) => (
            <tr key={f.fuente}>
              <td>{f.fuente}</td>
              <td>{fmt(f.visitas, 'num')}</td>
              <td>{fmt(f.optins, 'num')}</td>
              <td>{fmt(f.visitas ? (f.optins / f.visitas) * 100 : null, 'pct')}</td>
              <td>{fmt(f.calificados, 'num')}</td>
              <td>{fmt(f.grupo, 'num')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Qué respondieron ----------

export function AnswersSection({ m }: { m: AdsMetrics }) {
  const inv = [...m.respuestas_pauta.inversion].sort((a, b) => rank(a.opcion) - rank(b.opcion));
  const sub = (c: number) => <span className="muted"> · {c} califican</span>;
  const ahorro = [...(m.respuestas_pauta.ahorro ?? [])].sort((a, b) => rankAhorro(a.opcion) - rankAhorro(b.opcion));
  // Con avatar Lite no hay pregunta de inversión: se muestra solo el ahorro (y al revés en OS).
  const showInv = m.avatar !== 'lite' && inv.some((r) => r.opcion !== 'Sin dato');
  return (
    <div className="two-col two-col--top">
      {(showInv || !ahorro.length) && (
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Lo que respondieron los registros de pauta sobre su inversión diaria en Meta (landing OS). Califican: 100 dólares por día o más.">Inversión diaria en Meta</WithTip></h3>
          <BarRank rows={inv.filter((r) => !ahorro.length || r.opcion !== 'Sin dato').map((r) => ({ label: r.opcion, value: r.leads, sub: sub(r.califican) }))} />
        </section>
      )}
      {ahorro.length > 0 && (
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Lo que respondieron los registros de pauta de la landing Lite: cuánto tienen ahorrado para arrancar. Califican: USD 1.000 o más.">Ahorro para arrancar (Lite)</WithTip></h3>
          <BarRank rows={ahorro.map((r) => ({ label: r.opcion, value: r.leads, sub: sub(r.califican) }))} />
        </section>
      )}
      <section className="glass panel">
        <h3 className="panel__title"><WithTip tip="País según el prefijo del teléfono de los registros de pauta.">País</WithTip></h3>
        <BarRank rows={m.respuestas_pauta.paises.map((r) => ({ label: r.pais, value: r.leads, sub: sub(r.califican) }))} />
      </section>
    </div>
  );
}
const AHORRO_LEVELS = ['Más de USD 3.000', 'Entre USD 1.000 y 3.000', 'Entre USD 500 y 1.000', 'Menos de USD 500', 'No tengo ahorros'];
const rankAhorro = (o: string) => {
  const i = AHORRO_LEVELS.indexOf(o);
  return i === -1 ? 99 : i;
};
const rank = (o: string) => {
  const i = INVESTMENT_LEVELS.indexOf(o);
  return i === -1 ? 99 : i;
};

// ---------- Después del registro ----------

export function AfterSection({ m, team }: { m: AdsMetrics; team: ReactNode }) {
  const e = m.embudo;
  return (
    <>
      <div className="glass panel">
        <h3 className="panel__title"><WithTip tip="De los registros del período, cuántos avanzaron en cada paso del equipo de ventas.">Embudo del equipo</WithTip></h3>
        <FunnelSteps steps={FUNNEL_STEPS.map((d) => ({ key: d.key, name: d.label, value: e.pasos?.[d.key as keyof typeof e.pasos] ?? 0, label: <WithTip tip={d.tip}>{d.label}</WithTip> }))} />
      </div>
      <div className="two-col two-col--top">
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Dónde está cada lead según el tracker de la SDR (incluye los «No cuentan»).">Estado en el tracker</WithTip></h3>
          <BarRank rows={e.estados.map((r) => ({ label: r.estado, value: r.leads }))} />
          <p className="muted mx__note">
            <WithTip tip="Etapa del lead en la base (Nuevo o Próximo ciclo si la aplicación no pasó el filtro).">Stage</WithTip>:{' '}
            {e.stages.map((s) => `${s.stage} ${s.leads}`).join(' · ') || '—'}
          </p>
        </section>
        <section className="glass panel">
          <h3 className="panel__title"><WithTip tip="Cuántos intentos de contacto (dials) tiene cada lead.">Intentos de contacto</WithTip></h3>
          <BarRank rows={['0', '1', '2', '3', '4+'].map((k) => ({ label: k === '4+' ? '4 o más' : k, value: e.intentos.find((x) => x.intentos === k)?.leads ?? 0 }))} />
        </section>
      </div>
      <h3 className="section-title section-title--sm"><WithTip tip="Métricas de cada SDR y closer (mismo tablero que ven ellos).">Equipo de ventas</WithTip></h3>
      {team}
    </>
  );
}

// ---------- Ventas ----------

export function SalesSection({ m }: { m: AdsMetrics }) {
  const v = m.ventas;
  return (
    <>
      <div className="glass table-wrap">
        <table className="table table--num">
          <thead>
            <tr>
              <th><WithTip tip="Programa u oferta que se vendió en la call.">Programa</WithTip></th>
              <th><WithTip tip="Ventas cerradas en el período.">Ventas</WithTip></th>
              <th><WithTip tip="Monto total vendido (aunque se pague en cuotas).">Vendido</WithTip></th>
              <th><WithTip tip="Lo que ya se cobró de esas ventas.">Cobrado</WithTip></th>
            </tr>
          </thead>
          <tbody>
            {v.por_programa.length === 0 && <tr><td colSpan={4} className="muted">Sin ventas en el período.</td></tr>}
            {v.por_programa.map((p) => (
              <tr key={p.programa}><td>{p.programa}</td><td>{fmt(p.ventas, 'num')}</td><td>{fmt(p.vendido, 'usd')}</td><td>{fmt(p.cobrado, 'usd')}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="two-col two-col--top">
        <Quotas title="Cuotas vencidas" tip="Cuotas de ventas del lanzamiento que ya vencieron y no se cobraron (a hoy, sin importar el rango)." q={v.vencidas} warn />
        <Quotas title="Vencen en los próximos 7 días" tip="Cuotas sin cobrar que vencen desde hoy hasta dentro de 7 días." q={v.proximas_7_dias} />
      </div>
    </>
  );
}

function Quotas({ title, tip, q, warn }: { title: string; tip: string; q: AdsMetrics['ventas']['vencidas']; warn?: boolean }) {
  return (
    <section className="glass panel">
      <div className="panel__head">
        <h3 className="panel__title"><WithTip tip={tip}>{title}</WithTip></h3>
        <span className={warn && q.cuotas ? 'text-warn' : 'muted'}>{q.cuotas} · {fmt(q.monto, 'usd')}</span>
      </div>
      {q.detalle.length > 0 && (
        <ul className="mini-list">
          {q.detalle.map((d, i) => (
            <li key={i}><div className="mini-list__item"><span>{d.nombre || '—'} <span className="muted">· {d.programa ?? '—'}</span></span><span>{fmt(d.monto, 'usd')} · {fmtDate(d.vence)}</span></div></li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type { Summary };
