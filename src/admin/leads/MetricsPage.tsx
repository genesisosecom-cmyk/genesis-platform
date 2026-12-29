import { useEffect, useState } from 'react';
import { useAsync } from '../../lib/useAsync';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { State } from '../ui';
import { useLaunchPicker } from './LeadsPage';
import { Link } from 'react-router-dom';
import { useFunnels } from '../../funnels/FunnelContext';
import { EmptyState } from '../ui';
import TeamMetricsPanel from '../../crm/TeamMetricsPanel';
import { useLiveReload } from '../../lib/realtime';
import { rangeDates, todayAR, type RangeKey } from '../../crm/teamMetrics';
import { fetchAdsMetrics } from '../metrics/api';
import { fetchMeta, filterMeta, type Avatar, type MetaInsights, type MetaState } from '../metrics/meta';
import { fmt } from '../metrics/defs';
import { AVATAR_OPTIONS, AvatarNotice, CompareSection, type AvatarSel } from '../metrics/AvatarSection';
import { fetchLandingVariants, type LandingVariant } from '../../crm/segment';
import { AfterSection, AnswersSection, PautaSection, SalesSection, SectionTitle, SourcesSection } from '../metrics/sections';
import LandingTestsSection from '../metrics/LandingTestsSection';
import VslSection from '../metrics/VslSection';
import { AdsSection, MetaNotice, TrafficSection } from '../metrics/AdsSection';
import { Fecha } from '@/admin/campos/Fecha';

const RANGES: [RangeKey, string][] = [
  ['hoy', 'Hoy'],
  ['7dias', '7 días'],
  ['todo', 'Todo el lanzamiento'],
  ['custom', 'Personalizado'],
];

const SECTIONS: [string, string, string][] = [
  ['pauta', 'Cómo viene la pauta', 'Registros, visitas y conversión del período; con Meta conectado, también inversión y costos.'],
  ['trafico', 'Cómo baja el tráfico', 'De las impresiones a los que entran al grupo, solo pauta: qué % sigue en cada paso.'],
  ['anuncios', 'Anuncios', 'Como el Administrador de anuncios, pero con lo que pasa después del clic.'],
  ['versiones', 'Test de versiones', 'El test de landing que está corriendo (d1 contra d3), versión por versión. Los tests anteriores quedan en Configuración CRM.'],
  ['vsl', 'VSL de la landing', 'Reproducciones, play rate y retención del VSL (vTurb), cruzado con d1. Cada VSL en su período; compara contra el anterior y contra d3 (sin video).'],
  ['fuentes', 'De dónde vienen los opt-ins', 'Visitas y registros por fuente de tráfico.'],
  ['respuestas', 'Qué respondieron', 'Inversión diaria y país de los registros de pauta.'],
  ['despues', 'Después del registro', 'Cómo avanzan los registros con el equipo de ventas.'],
  ['ventas', 'Ventas', 'Ventas del lanzamiento por programa y cuotas por cobrar.'],
];

/** Pestañas del panel: cada una junta secciones del mismo tema (antes iban todas una abajo de la otra). */
type TabKey = 'pauta' | 'anuncios' | 'landing' | 'registros' | 'ventas';
const TABS: [TabKey, string, string[]][] = [
  ['pauta', 'Pauta', ['pauta', 'trafico']],
  ['anuncios', 'Anuncios', ['anuncios']],
  ['landing', 'Landing', ['versiones', 'vsl', 'fuentes']],
  ['registros', 'Registros y equipo', ['respuestas', 'despues']],
  ['ventas', 'Ventas', ['ventas']],
];
const tabOf = (hash: string): TabKey => {
  const id = hash.replace('#', '');
  return TABS.find(([k, , secs]) => k === id || secs.includes(id))?.[0] ?? 'pauta';
};

export default function MetricsPage() {
  const { launches, launchId, picker } = useLaunchPicker();
  const { funnelOf } = useFunnels();
  const funnel = funnelOf(launchId);
  const [range, setRange] = useState<RangeKey>('todo');
  const [custom, setCustom] = useState({ from: '', to: todayAR() });
  const { from, to } = rangeDates(range, custom);
  // Avatar (solo en ciclos con dos landings, p. ej. la clase del 15/12): aplica a todas las pestañas.
  const variantsQ = useAsync(() => (launchId ? fetchLandingVariants(launchId) : Promise.resolve([] as LandingVariant[])), [launchId]);
  const variants = variantsQ.data ?? [];
  const [avatarSel, setAvatarSel] = useState<AvatarSel>('todos');
  const sel: AvatarSel = variants.length ? avatarSel : 'todos';
  const [tab, setTab] = useState<TabKey>(() => tabOf(window.location.hash));
  // Enlaces viejos a una sección (#fuentes, #despues…) abren la pestaña que la tiene.
  useEffect(() => {
    const onHash = () => setTab(tabOf(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const pickTab = (k: TabKey) => {
    setTab(k);
    window.history.replaceState(null, '', `#${k}`);
  };
  // Landing, VSL, tests y ads son del webinar. Los otros funnels tienen su tablero en Contenido → Resultados.
  if (funnel && funnel.kind !== 'webinar') {
    return <EmptyState title={`Estas métricas son del funnel de webinars`} text={<>Para {funnel.name}, mirá <Link className="link" to="/admin/piezas?v=resultados">Contenido → Resultados</Link> (por pieza, por palabra y por subavatar) o el <Link className="link" to="/admin/resumen/funnels">resumen por funnel</Link>.</>} />;
  }
  return (
    <State loading={launches.loading} error={launches.error} empty={!launchId}>
      {launchId && (
        <>
          <div className="toolbar mx__filters">
            <div className="filters" style={{ marginBottom: 0 }}>
              {picker}
              <div className="seg tm__range">
                {RANGES.map(([k, label]) => (
                  <button key={k} type="button" className={`seg__opt${range === k ? ' is-on' : ''}`} onClick={() => setRange(k)}>{label}</button>
                ))}
              </div>
              {variants.length > 0 && (
                <div className="seg" role="group" aria-label="Avatar">
                  {AVATAR_OPTIONS.map(([k, label]) => (
                    <button key={k} type="button" className={`seg__opt${sel === k ? ' is-on' : ''}`} onClick={() => setAvatarSel(k)}>{label}</button>
                  ))}
                </div>
              )}
              {range === 'custom' && (
                <div className="tm__dates">
                  <Fecha className="field" type="date" aria-label="Desde" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
                  <span className="muted">a</span>
                  <Fecha className="field" type="date" aria-label="Hasta" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
                </div>
              )}
            </div>
            <nav className="tabs mx__tabs" aria-label="Secciones de métricas">
              {TABS.map(([k, label]) => (
                <button key={k} type="button" className={`tabs__link tabs__btn${tab === k ? ' active' : ''}`} aria-pressed={tab === k} onClick={() => pickTab(k)}>{label}</button>
              ))}
            </nav>
          </div>
          <LaunchMetrics tab={tab} key={`${launchId}|${from}|${to}|${sel}`} launchId={launchId} from={from} to={to} avatar={sel} variants={variants} />
        </>
      )}
    </State>
  );
}

function LaunchMetrics({ tab, launchId, from, to, avatar, variants }: { tab: TabKey; launchId: string; from: string | null; to: string | null; avatar: AvatarSel; variants: LandingVariant[] }) {
  const only: Avatar | null = avatar === 'lite' || avatar === 'os' ? avatar : null;
  const ads = useAsync(() => fetchAdsMetrics(launchId, from, to, only), [launchId, from, to, only]);
  useLiveReload([{ table: 'lead_launches', filter: `launch_id=eq.${launchId}` }, 'sales_calls', 'payments'], ads.reload, { delayMs: 5000 });
  const m = ads.data;
  const [meta, setMeta] = useState<MetaState | null>(null);
  const [tick, setTick] = useState(0);
  // Meta usa el rango ya resuelto por la base (sin rango = del primer día con datos a hoy).
  useEffect(() => {
    if (!m) return;
    let cancel = false;
    fetchMeta(launchId, m.desde, m.hasta, tick > 0)
      .then((r) => !cancel && setMeta(r))
      .catch((e) => !cancel && setMeta({ kind: 'error', error: (e as Error).message }));
    return () => {
      cancel = true;
    };
  }, [launchId, m?.desde, m?.hasta, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cuenta publicitaria: 'todas' (juntas, en dólares) o una sola (en su moneda). `meta` siempre es
  // de todas: lo usan comparar avatares y el test de versiones, que cruzan con todos los registros.
  const [cp, setCp] = useState('todas');
  const [metaCp, setMetaCp] = useState<MetaState | null>(null);
  useEffect(() => {
    if (!m || cp === 'todas') return;
    let cancel = false;
    setMetaCp(null);
    fetchMeta(launchId, m.desde, m.hasta, tick > 0, cp)
      .then((r) => !cancel && setMetaCp(r))
      .catch((e) => !cancel && setMetaCp({ kind: 'error', error: (e as Error).message }));
    return () => {
      cancel = true;
    };
  }, [launchId, m?.desde, m?.hasta, tick, cp]); // eslint-disable-line react-hooks/exhaustive-deps
  const metaSel: MetaState | null = cp === 'todas' ? meta : metaCp;

  // Con un avatar elegido, todo lo de Meta se recorta a las campañas de ese avatar (mismo cálculo que el total).
  const metaView: MetaState | null = metaSel && only && metaSel.kind === 'ok' && metaSel.data.avatares ? { kind: 'ok', data: filterMeta(metaSel.data, only) } : metaSel;
  const metaState: MetaState = metaView ?? { kind: 'error', error: 'Cargando datos de Meta…' };
  const refreshMeta = () => setTick((t) => t + 1);
  const all = meta?.kind === 'ok' ? meta.data : null;
  return (
    <State loading={ads.loading} error={ads.error}>
      {m && (
        <div className={`mx${ads.loading ? ' is-loading' : ''}`}>
          <div className="mx__meta muted">
            <span>Del {fmtDate(m.desde)} al {fmtDate(m.hasta)} · actualizado {fmtDateTime(m.generado)}{m.no_cuentan ? ` · ${m.no_cuentan} marcados «No cuentan» quedan afuera` : ''}</span>
            <button className="btn btn--ghost btn--sm" onClick={() => { ads.reload(); setTick((t) => t + 1); }}>Actualizar</button>
          </div>
          {meta && meta.kind !== 'ok' && <MetaNotice meta={meta} />}
          {all && (all.cuentas?.length ?? 0) > 1 && <AccountPicker all={all} cp={cp} setCp={setCp} />}
          {cp !== 'todas' && metaCp && metaCp.kind !== 'ok' && <MetaNotice meta={metaCp} />}
          {variants.length > 0 && <AvatarNotice meta={meta} onSaved={refreshMeta} />}
          {only && <p className="muted mx__note">Mostrando solo {only === 'lite' ? 'B2C · Lite: campañas «| B2C» y registros de /lite' : 'B2B · OS: campañas «| B2B» y registros de /os'}. El equipo (SDR y closers) todavía muestra todo el ciclo.</p>}
          {avatar === 'comparar' && (
            <section className="mx__section">
              <SectionTitle id="comparar" tip="B2C · Lite contra B2B · OS: gasto, CPL, CPL calificado, costo por agenda, CPA, caja y ROAS de cada avatar, y cómo trae cada landing a su avatar. Las pestañas de abajo muestran el total.">Comparar avatares</SectionTitle>
              <CompareSection launchId={launchId} from={from} to={to} total={m} meta={meta} onSaved={refreshMeta} variants={variants} />
            </section>
          )}

          {/* Todas las pestañas quedan montadas (solo se ocultan): así no se pierden filtros ni se vuelve a pedir nada al cambiar. */}
          <TabPanel k="pauta" tab={tab}>
            <Section id="pauta"><PautaSection m={m} meta={metaState} /></Section>
            <Section id="trafico">{metaView ? <TrafficSection meta={metaView} /> : <p className="muted">Cargando Meta…</p>}</Section>
          </TabPanel>
          <TabPanel k="anuncios" tab={tab}>
            <Section id="anuncios">{metaView ? <AdsSection meta={metaView} /> : <p className="muted">Cargando Meta…</p>}</Section>
          </TabPanel>
          <TabPanel k="landing" tab={tab}>
            <Section id="versiones"><LandingTestsSection launchId={launchId} from={from} to={to} meta={meta} variants={variants} avatar={only} /></Section>
            <Section id="vsl"><VslSection launchId={launchId} /></Section>
            <Section id="fuentes"><SourcesSection m={m} /></Section>
          </TabPanel>
          <TabPanel k="registros" tab={tab}>
            <Section id="respuestas"><AnswersSection m={m} /></Section>
            <Section id="despues"><AfterSection m={m} team={<TeamMetricsPanel launchId={launchId} fixedRange={{ from: m.desde, to: m.hasta }} />} /></Section>
          </TabPanel>
          <TabPanel k="ventas" tab={tab}>
            <Section id="ventas"><SalesSection m={m} /></Section>
          </TabPanel>
        </div>
      )}
    </State>
  );
}

/** Selector de cuenta publicitaria: todas juntas (en dólares, con el USDC) o una sola (en su moneda). */
function AccountPicker({ all, cp, setCp }: { all: MetaInsights; cp: string; setCp: (v: string) => void }) {
  const cuentas = all.cuentas ?? [];
  const enPesos = cuentas.filter((c) => c.moneda !== 'USD');
  return (
    <div className="mx__cp">
      <div className="filters" style={{ marginBottom: 0 }}>
        <span className="muted">Cuenta publicitaria</span>
        <div className="seg" role="group" aria-label="Cuenta publicitaria">
          <button type="button" className={`seg__opt${cp === 'todas' ? ' is-on' : ''}`} onClick={() => setCp('todas')}>Todas · USD</button>
          {cuentas.map((c) => (
            <button key={c.id} type="button" className={`seg__opt${cp === c.id ? ' is-on' : ''}`} onClick={() => setCp(c.id)}>{c.nombre || c.id} · {c.moneda}</button>
          ))}
        </div>
      </div>
      <p className="muted mx__note">
        {cp === 'todas'
          ? <>Todas las cuentas juntas, en dólares.{enPesos.map((c) => <span key={c.id}> {c.nombre || c.id} se pasa a dólares con el USDC: US$ 1 = {fmt(c.cotizacion ?? null, 'ars2')}{all.usdc ? ` (${fmtDateTime(all.usdc.at)})` : ''}.</span>)}</>
          : <>Solo esta cuenta, en su moneda: inversión, costos y anuncios con los registros que vinieron de sus anuncios. Comparar avatares y el test de versiones siguen con todas las cuentas.</>}
      </p>
      {all.cuentas_con_error?.map((c) => (
        <p key={c.id} className="text-warn mx__note">No se pudo leer la cuenta {c.nombre || c.id}: {c.error}. Mientras tanto, el total no la incluye.</p>
      ))}
    </div>
  );
}

function TabPanel({ k, tab, children }: { k: TabKey; tab: TabKey; children: React.ReactNode }) {
  return <div className="mx__tab" role="tabpanel" hidden={k !== tab}>{children}</div>;
}

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  const [, label, tip] = SECTIONS.find((s) => s[0] === id)!;
  return (
    <section className="mx__section" aria-labelledby={id}>
      <SectionTitle id={id} tip={tip}>{label}</SectionTitle>
      {children}
    </section>
  );
}
