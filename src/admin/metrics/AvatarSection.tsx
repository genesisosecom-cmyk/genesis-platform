/**
 * Métricas por avatar (ciclos con dos landings, p. ej. la clase del 15/12):
 *   · AvatarNotice: aviso fijo de gasto sin avatar asignado (con la forma de corregirlo) y de cruzados.
 *   · CompareSection: B2C · Lite contra B2B · OS lado a lado, la tabla landing × segmento y por versión,
 *     y el avatar de cada campaña (corregible a mano).
 * El gasto va al avatar de la campaña; los registros, ventas y caja, al de la landing del lead.
 * Cada columna sale del mismo cálculo que el total (crm_ads_metrics con p_avatar y filterMeta).
 */
import { useState, type ReactNode } from 'react';
import { useAsync } from '../../lib/useAsync';
import { State } from '../ui';
import { WithTip } from '../../components/InfoTip';
import { fmt, type Fmt } from './defs';
import { BarsChart } from '../charts';
import { fetchAdsMetrics, type AdsMetrics, type AvatarRow } from './api';
import { variantTip, type LandingVariant } from '../../crm/segment';
import { AVATAR_LABEL, filterMeta, saveCampaignAvatar, type Avatar, type MetaInsights, type MetaState } from './meta';
import { Selector } from '@/admin/campos/Selector';

export type AvatarSel = 'todos' | 'lite' | 'os' | 'comparar';
export const AVATAR_OPTIONS: [AvatarSel, string][] = [
  ['todos', 'Todos'],
  ['lite', 'B2C (Lite)'],
  ['os', 'B2B (OS)'],
  ['comparar', 'Comparar'],
];

// ---------- Aviso de gasto sin avatar ----------

export function AvatarNotice({ meta, onSaved }: { meta: MetaState | null; onSaved: () => void }) {
  if (meta?.kind !== 'ok' || !meta.data.avatares) return null;
  const { sin_avatar, cruzados } = meta.data.avatares;
  const spend = sin_avatar.reduce((s, c) => s + c.spend, 0);
  if (!sin_avatar.length && !cruzados.length) return null;
  return (
    <div className="glass panel mx__avatar-notice" role="alert">
      {sin_avatar.length > 0 && (
        <>
          <strong>{fmt(spend, 'usd')} de gasto sin avatar asignado.</strong>{' '}
          <span className="muted">
            Estas campañas no terminan en «| B2C» ni «| B2B»: su gasto no suma a ningún avatar (queda en «Común / sin avatar»). Asignales uno:
          </span>
          <ul className="mx__avatar-list">
            {sin_avatar.map((c) => <CampaignAvatarRow key={c.id} id={c.id} nombre={c.nombre} spend={c.spend} avatar={null} onSaved={onSaved} />)}
          </ul>
        </>
      )}
      {cruzados.length > 0 && (
        <p className="muted" style={{ margin: sin_avatar.length ? '8px 0 0' : 0 }}>
          {cruzados.length} registro(s) de pauta llegaron a la landing del otro avatar (el anuncio es de una campaña B2C y la landing es OS, o al revés).
          Revisá el link de esos anuncios.
        </p>
      )}
    </div>
  );
}

function CampaignAvatarRow({ id, nombre, spend, avatar, fuente, onSaved }: { id: string; nombre: string; spend: number; avatar: Avatar | null; fuente?: 'nombre' | 'manual' | null; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await saveCampaignAvatar(id, nombre, value === 'auto' ? null : (value as Avatar));
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="mx__avatar-row">
      <span className="mx__avatar-name" title={id}>{nombre || id}</span>
      <span className="muted">{fmt(spend, 'usd')}</span>
      <Selector className="field field--select field--sm" disabled={busy} value={fuente === 'manual' ? avatar ?? '' : ''} onChange={(e) => e.target.value && save(e.target.value)} aria-label={`Avatar de ${nombre}`}>
        <option value="">{avatar ? `${AVATAR_LABEL[avatar]}${fuente === 'nombre' ? ' (por el nombre)' : ''}` : 'Asignar avatar…'}</option>
        <option value="lite">B2C · Lite</option>
        <option value="os">B2B · OS</option>
        <option value="comun">Común (las dos landings, reminder, remarketing)</option>
        {fuente === 'manual' && <option value="auto">Volver al del nombre</option>}
      </Selector>
      {error && <span className="state--error">{error}</span>}
    </li>
  );
}

// ---------- Comparar ----------

interface Col { key: 'lite' | 'os' | 'sin' | 'total'; label: ReactNode; m: AdsMetrics | null; spend: number | null; spendShare?: number; lpv?: number | null }

const sumBy = <T,>(rows: T[] | undefined, f: (r: T) => number) => (rows ?? []).reduce((s, r) => s + (Number(f(r)) || 0), 0);
const div = (a: number | null | undefined, b: number | null | undefined, k = 1) => (a !== null && a !== undefined && b ? (a / b) * k : null);

function numbers(c: Col, commonSpend: number) {
  const m = c.m;
  const spend = c.spend;
  const regs = m?.resumen.optins_pauta ?? null;
  const calif = m?.resumen.calificados_pauta ?? null;
  const agendaron = m?.embudo.pasos.agendaron ?? null;
  const ventas = m ? sumBy(m.ventas.por_programa, (r) => r.ventas) : null;
  const vendido = m ? sumBy(m.ventas.por_programa, (r) => r.vendido) : null;
  const cobrado = m ? sumBy(m.ventas.por_programa, (r) => r.cobrado) : null;
  // Gasto común prorrateado por registros de pauta (propuesta de la decisión pendiente #7: solo en el ROAS).
  const prorrateado = spend !== null && c.spendShare !== undefined ? spend + commonSpend * c.spendShare : null;
  return {
    spend, regs, cpl: div(spend, regs), calif, cpl_calif: div(spend, calif),
    // Sobre las visitas que mide Meta; sin Meta, sobre las que cuenta la landing.
    conversion: c.lpv ? div(regs, c.lpv, 100) : m?.resumen.conversion_landing ?? null, pct_calif: m?.resumen.pct_calificados_pauta ?? null,
    agendaron, costo_agenda: div(spend, agendaron), ventas, cpa: div(spend, ventas),
    vendido, cobrado, roas: div(cobrado, spend), roas_vendido: div(vendido, spend), roas_prorrateado: div(cobrado, prorrateado),
  };
}
type Nums = ReturnType<typeof numbers>;

const ROWS: { key: keyof Nums; label: string; fmt: Fmt; up?: boolean; tip: string }[] = [
  { key: 'spend', label: 'Gasto', fmt: 'usd', tip: 'Gasto de las campañas de ese avatar (por el final del nombre: «| B2C» / «| B2B», o asignado a mano).' },
  { key: 'regs', label: 'Registros de pauta', fmt: 'num', up: true, tip: 'Registros de pauta de la landing de ese avatar.' },
  { key: 'cpl', label: 'CPL', fmt: 'usd2', up: false, tip: 'Gasto del avatar ÷ registros de pauta de su landing.' },
  { key: 'calif', label: 'Calificados de pauta', fmt: 'num', up: true, tip: 'Lite: ahorro de USD 1.000 o más · OS: 100 USD/día o más en Meta.' },
  { key: 'pct_calif', label: '% calificados', fmt: 'pct', up: true, tip: 'Calificados de pauta ÷ registros de pauta.' },
  { key: 'cpl_calif', label: 'CPL calificado', fmt: 'usd2', up: false, tip: 'Gasto del avatar ÷ calificados de pauta.' },
  { key: 'conversion', label: 'Conversión de la landing', fmt: 'pct', up: true, tip: 'Registros de pauta ÷ visitas a la landing que mide Meta en las campañas de ese avatar (sin Meta, las que cuenta la landing).' },
  { key: 'agendaron', label: 'Agendaron', fmt: 'num', up: true, tip: 'Registros de esa landing con una call agendada.' },
  { key: 'costo_agenda', label: 'Costo por agenda', fmt: 'usd2', up: false, tip: 'Gasto ÷ agendados.' },
  { key: 'ventas', label: 'Ventas', fmt: 'num', up: true, tip: 'Calls cerradas de leads de esa landing (en el período).' },
  { key: 'cpa', label: 'CPA', fmt: 'usd2', up: false, tip: 'Gasto ÷ ventas.' },
  { key: 'vendido', label: 'Vendido', fmt: 'usd', up: true, tip: 'Total de los contratos cerrados.' },
  { key: 'cobrado', label: 'Cobrado', fmt: 'usd', up: true, tip: 'Pagos cobrados de esas ventas.' },
  { key: 'roas', label: 'ROAS', fmt: 'x', up: true, tip: 'Cobrado ÷ gasto del avatar (sin el gasto común).' },
  { key: 'roas_prorrateado', label: 'ROAS con común prorrateado', fmt: 'x', up: true, tip: 'Cobrado ÷ (gasto del avatar + gasto común repartido según los registros de pauta de cada avatar). Decisión pendiente: si el común se prorratea.' },
  { key: 'roas_vendido', label: 'ROAS sobre vendido', fmt: 'x', up: true, tip: 'Vendido ÷ gasto del avatar.' },
];

export function CompareSection({ launchId, from, to, total, meta, onSaved, variants = [] }: { launchId: string; from: string | null; to: string | null; total: AdsMetrics; meta: MetaState | null; onSaved: () => void; variants?: LandingVariant[] }) {
  const q = useAsync(() => Promise.all([fetchAdsMetrics(launchId, from, to, 'lite'), fetchAdsMetrics(launchId, from, to, 'os')]), [launchId, from, to]);
  const raw: MetaInsights | null = meta?.kind === 'ok' ? meta.data : null;
  const spendOf = (a: Avatar | 'sin') => (raw ? filterMeta(raw, a).total.spend : null);
  const lpvOf = (a: Avatar | 'sin') => (raw ? filterMeta(raw, a).total.lpv : null);
  const [lite, os] = q.data ?? [null, null];
  const regs = (m: AdsMetrics | null) => m?.resumen.optins_pauta ?? 0;
  const both = regs(lite) + regs(os);
  const commonSpend = spendOf('sin') ?? 0;
  const sinM = lite && os ? subtract(total, lite, os) : null;
  const cols: Col[] = [
    { key: 'lite', label: AVATAR_LABEL.lite, m: lite, spend: spendOf('lite'), spendShare: both ? regs(lite) / both : 0, lpv: lpvOf('lite') },
    { key: 'os', label: AVATAR_LABEL.os, m: os, spend: spendOf('os'), spendShare: both ? regs(os) / both : 0, lpv: lpvOf('os') },
    { key: 'sin', label: <WithTip tip="Gasto de campañas comunes o sin avatar, y registros sin landing (que no entraron por /lite ni /os).">Común / sin avatar</WithTip>, m: sinM, spend: raw ? commonSpend : null },
    { key: 'total', label: 'Total', m: total, spend: raw ? raw.total.spend : null, lpv: raw ? raw.total.lpv : null },
  ];
  const nums = cols.map((c) => numbers(c, commonSpend));

  return (
    <State loading={q.loading} error={q.error}>
      <div className="vz-split" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        {([['Volumen', ['regs', 'calif', 'agendaron', 'ventas'], 'num'], ['Costos', ['cpl', 'cpl_calif', 'costo_agenda', 'cpa'], 'usd2'], ['Tasas', ['pct_calif', 'conversion'], 'pct']] as [string, (keyof Nums)[], Fmt][]).map(([title, keys, f]) => (
          <section key={title} className="glass panel">
            <h3 className="panel__title">{title}: B2C contra B2B</h3>
            <BarsChart categories={keys.map((k) => ROWS.find((r) => r.key === k)!.label)} height={220}
              series={[{ name: AVATAR_LABEL.lite, values: keys.map((k) => round2(nums[0][k])) }, { name: AVATAR_LABEL.os, values: keys.map((k) => round2(nums[1][k])) }]}
              format={(v) => fmt(v, f)} label={`${title} de B2C contra B2B`} />
          </section>
        ))}
      </div>
      <div className="glass panel">
        <h3 className="panel__title"><WithTip tip="El gasto va al avatar de la campaña; registros, ventas y caja, al de la landing por la que entró el lead. Resaltado: el avatar que rinde mejor en cada fila.">B2C contra B2B</WithTip></h3>
        {!raw && <p className="muted mx__note">Sin datos de Meta: el gasto y los costos no se pueden calcular.</p>}
        <div className="table-wrap">
          <table className="table mx__cmp">
            <thead>
              <tr>
                <th />
                {cols.map((c) => <th key={c.key}>{c.label}</th>)}
                <th><WithTip tip="B2B · OS menos B2C · Lite.">Diferencia</WithTip></th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => {
                const a = nums[0][r.key];
                const b = nums[1][r.key];
                const best = r.up === undefined || a === null || b === null || a === b ? null : (r.up ? (a > b ? 0 : 1) : (a < b ? 0 : 1));
                return (
                  <tr key={r.key}>
                    <td><WithTip tip={r.tip}>{r.label}</WithTip></td>
                    {nums.map((n, i) => (
                      <td key={cols[i].key} className={best === i ? 'is-best' : undefined}>
                        {cols[i].key === 'sin' && !['spend', 'regs', 'calif', 'agendaron', 'ventas', 'vendido', 'cobrado'].includes(r.key) ? <span className="muted">—</span> : fmt(n[r.key], r.fmt)}
                      </td>
                    ))}
                    <td className="muted">{a !== null && b !== null ? fmt(b - a, r.fmt === 'pct' ? 'pct' : r.fmt) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted mx__note">B2C + B2B + Común / sin avatar = Total. Los ciclos anteriores al 15/12 no tienen avatar.</p>
      </div>

      {total.avatares && <LandingSegmentTables rows={total.avatares} variants={variants} />}

      {raw && <CampaignAvatars meta={raw} onSaved={onSaved} />}
    </State>
  );
}

const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

/** «Común / sin avatar» = total − Lite − OS, en los números que se suman. */
function subtract(t: AdsMetrics, a: AdsMetrics, b: AdsMetrics): AdsMetrics {
  const r = (k: keyof AdsMetrics['resumen']) => (Number(t.resumen[k] ?? 0) - Number(a.resumen[k] ?? 0) - Number(b.resumen[k] ?? 0));
  const p = (m: AdsMetrics) => m.ventas.por_programa;
  const sum = (m: AdsMetrics, f: (x: AdsMetrics['ventas']['por_programa'][number]) => number) => sumBy(p(m), f);
  return {
    ...t,
    resumen: { ...t.resumen, optins_pauta: r('optins_pauta'), calificados_pauta: r('calificados_pauta'), conversion_landing: null, pct_calificados_pauta: null },
    embudo: { ...t.embudo, pasos: { ...t.embudo.pasos, agendaron: t.embudo.pasos.agendaron - a.embudo.pasos.agendaron - b.embudo.pasos.agendaron } },
    ventas: {
      ...t.ventas,
      por_programa: [{
        programa: 'Sin landing',
        ventas: sum(t, (x) => x.ventas) - sum(a, (x) => x.ventas) - sum(b, (x) => x.ventas),
        vendido: sum(t, (x) => x.vendido) - sum(a, (x) => x.vendido) - sum(b, (x) => x.vendido),
        cobrado: sum(t, (x) => x.cobrado) - sum(a, (x) => x.cobrado) - sum(b, (x) => x.cobrado),
      }],
    },
  };
}

// ---------- Landing × segmento y por versión ----------

function LandingSegmentTables({ rows, variants }: { rows: AvatarRow[]; variants: LandingVariant[] }) {
  const landings = rows.filter((r) => r.variant === null);
  const versions = rows.filter((r) => r.variant !== null);
  const tot = landings.reduce((t, r) => ({
    visitas: t.visitas + r.visitas, registros: t.registros + r.registros, b2b: t.b2b + r.b2b, b2c: t.b2c + r.b2c,
    aplicaron: t.aplicaron + r.aplicaron, agendaron: t.agendaron + r.agendaron, cerraron: t.cerraron + r.cerraron, cobrado: t.cobrado + r.cobrado,
  }), { visitas: 0, registros: 0, b2b: 0, b2c: 0, aplicaron: 0, agendaron: 0, cerraron: 0, cobrado: 0 });
  const own = (r: AvatarRow) => (r.target_segment === 'b2b' ? r.b2b : r.target_segment === 'b2c' ? r.b2c : null);
  const head = (
    <tr>
      <th>Landing</th><th>Visitas</th><th>Registros</th><th>% conv.</th><th>B2B</th><th>B2C</th>
      <th><WithTip tip="Qué parte de los registros es del avatar para el que está pensada la landing (Lite → B2C · OS → B2B).">% de su avatar</WithTip></th>
      <th>Aplicaron</th><th>Agendaron</th><th>Cerraron</th><th>Caja</th>
    </tr>
  );
  const cells = (r: { visitas: number; registros: number; b2b: number; b2c: number; aplicaron: number; agendaron: number; cerraron: number; cobrado: number }, pctOwn: number | null) => (
    <>
      <td>{fmt(r.visitas, 'num')}</td>
      <td>{fmt(r.registros, 'num')}</td>
      <td>{fmt(div(r.registros, r.visitas, 100), 'pct')}</td>
      <td>{fmt(r.b2b, 'num')}</td>
      <td>{fmt(r.b2c, 'num')}</td>
      <td>{pctOwn === null ? '—' : fmt(pctOwn, 'pct')}</td>
      <td>{fmt(r.aplicaron, 'num')}</td>
      <td>{fmt(r.agendaron, 'num')}</td>
      <td>{fmt(r.cerraron, 'num')}</td>
      <td>{fmt(r.cobrado, 'usd')}</td>
    </>
  );
  return (
    <>
      <div className="glass panel">
        <h3 className="panel__title"><WithTip tip="Si cada landing trae a su avatar y cuánto rinde cada una. Todos los registros (pauta y orgánico).">Landing × segmento</WithTip></h3>
        <div className="table-wrap">
          <table className="table mx__cmp">
            <thead>{head}</thead>
            <tbody>
              {landings.map((r) => (
                <tr key={r.landing}>
                  <td>{r.landing_name}</td>
                  {cells(r, own(r) === null ? null : div(own(r), r.registros, 100))}
                </tr>
              ))}
              <tr className="mx__total"><td>Total</td>{cells(tot, null)}</tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="glass panel">
        <h3 className="panel__title"><WithTip tip="Cada versión se compara solo contra las de su misma landing. Si la landing quedó con una sola versión, esa es la ganadora. Pasá el cursor por la versión para ver el titular y la bajada.">Por versión</WithTip></h3>
        <div className="table-wrap">
          <table className="table mx__cmp">
            <thead>{head}</thead>
            <tbody>
              {landings.map((l) => (
                <VersionGroup key={l.landing} landing={l} rows={versions.filter((v) => v.landing === l.landing)} cells={cells} own={own} variants={variants} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function VersionGroup({ landing, rows, cells, own, variants }: {
  variants: LandingVariant[];
  landing: AvatarRow;
  rows: AvatarRow[];
  cells: (r: AvatarRow, pctOwn: number | null) => ReactNode;
  own: (r: AvatarRow) => number | null;
}) {
  const cat = (code: string | null) => variants.find((v) => v.landing === landing.landing && v.variant === code) ?? null;
  // Si en el catálogo queda una sola versión activa de esta landing, ganó: no se recalcula entre las que salieron.
  const activas = variants.filter((v) => v.landing === landing.landing && v.active);
  const decided = activas.length === 1 && variants.some((v) => v.landing === landing.landing && !v.active) ? activas[0].variant : null;
  const best = decided ?? rows.filter((r) => r.visitas > 0 && cat(r.variant)?.active !== false).sort((a, b) => (div(b.registros, b.visitas) ?? 0) - (div(a.registros, a.visitas) ?? 0))[0]?.variant;
  return (
    <>
      <tr className="mx__group-row"><td colSpan={11}><strong>{landing.landing_name}</strong>{decided ? <span className="muted"> · ganó {decided}, la landing muestra solo esa versión</span> : null}</td></tr>
      {rows.map((r) => (
        <tr key={`${r.landing}-${r.variant}`}>
          <td title={cat(r.variant) ? variantTip(cat(r.variant)!) : [r.titular, r.bajada].filter(Boolean).join('\n\n') || undefined} className={best === r.variant && rows.length > 1 ? 'is-best' : undefined}>
            {r.variant === '—' ? 'Sin versión' : r.variant}{cat(r.variant)?.active === false ? <span className="muted"> · salió</span> : null}
          </td>
          {cells(r, own(r) === null ? null : div(own(r), r.registros, 100))}
        </tr>
      ))}
    </>
  );
}

// ---------- Avatar de cada campaña ----------

function CampaignAvatars({ meta, onSaved }: { meta: MetaInsights; onSaved: () => void }) {
  const camps = meta.campanas.filter((c) => c.spend > 0 || c.entrega === 'Activo').sort((a, b) => b.spend - a.spend);
  if (!camps.length) return null;
  return (
    <div className="glass panel">
      <h3 className="panel__title"><WithTip tip="El avatar sale del final del nombre («| B2C» → Lite, «| B2B» → OS). Si una campaña se nombró mal, asignalo a mano: gana sobre el nombre.">Avatar de cada campaña</WithTip></h3>
      <ul className="mx__avatar-list">
        {camps.map((c) => <CampaignAvatarRow key={c.id} id={c.id} nombre={c.nombre} spend={c.spend} avatar={c.avatar ?? null} fuente={c.avatar_fuente} onSaved={onSaved} />)}
      </ul>
    </div>
  );
}
