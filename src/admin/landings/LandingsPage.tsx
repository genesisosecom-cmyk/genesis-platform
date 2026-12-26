import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Kpi, Pill, State } from '../ui';

/** Landings del low ticket (Fast Roadmap + Test Builder): cuál convierte mejor. */
type Row = { landing: string; visitas: number; oferta: number; clics: number; ventas: number; ingresos: number };
type Cell = { landing: string; titular: string | null; visitas: number; oferta: number; clics: number; ventas: number; ingresos: number };
type Sale = { id: number; whop_id: string; at: string; landing: string | null; titular: string | null; plan: string | null; amount: number | null; currency: string | null; email: string | null; utm: Record<string, string> };

const NAMES: Record<string, string> = { digital: 'Producto digital', producto: 'Página de producto', vsl: 'VSL', vsl2: 'VSL con galaxia', vsl3: 'VSL nueva (3 versiones)' };
// Los 3 titulares que se reparten en las landings. Mismo texto que TITULARES en el build de las landings (cerebro).
const TITULARES: [string, string][] = [
  ['t1', 'Tu marca lista para testear en menos de un día'],
  ['t2', 'Validá tu producto en 4 días y sabé por qué vendés o por qué no'],
  ['t3', 'Cómo validamos un producto en 4 días sin adivinar si va a ser ganador'],
];
// Las que reparten los 3 titulares viejos. Las anteriores (digital, producto) siguen en la tabla de arriba mientras tengan datos.
const LANDS = ['vsl', 'vsl2'];
// /lp/vsl3: cada versión es un titular propio con su link fijo (?t=1, ?t=2, ?t=3). Mismo texto que la portada.
const VERSIONES: [string, string][] = [
  ['t1', 'Armá tu testeo completo de ecommerce en menos de 24 horas con IA'],
  ['t2', '13 agentes de IA arman tu ecommerce con el método con el que facturé más de 5 millones de dólares'],
  ['t3', 'Arrancá tu ecommerce desde cero en menos de 14 días, sin pagar miles de dólares por una mentoría'],
];
const RANGES = [
  ['7', 'Últimos 7 días'],
  ['30', 'Últimos 30 días'],
  ['90', 'Últimos 90 días'],
] as const;

const ACCESS: Record<string, JSX.Element> = {
  activado: <Pill tone="ok">Activado</Pill>,
  pagado: <Pill tone="warn">Todavía no entró</Pill>,
  baja: <Pill tone="bad">Baja</Pill>,
};

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1).replace('.', ',')} %` : '—');
const usd = (n: number) => `USD ${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

async function load(days: number) {
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - days * 86400e3);
  const range = { desde: desde.toISOString(), hasta: new Date(hasta.getTime() + 60e3).toISOString() };
  const [r, s, m, v] = await Promise.all([
    supabase.rpc('lp_resumen', range),
    supabase.from('lp_sales').select('id, whop_id, at, landing, titular, plan, amount, currency, email, utm').gte('at', desde.toISOString()).order('at', { ascending: false }).limit(50),
    supabase.rpc('lp_matriz', range),
    // Ventas de /lp/vsl3 en el período, para separar por plan (49 y 78) en cada versión.
    supabase.from('lp_sales').select('titular, plan').eq('landing', 'vsl3').gte('at', desde.toISOString()).lt('at', range.hasta),
  ]);
  if (r.error) throw new Error(r.error.message);
  if (v.error) throw new Error(v.error.message);
  if (m.error) throw new Error(m.error.message);
  if (s.error) throw new Error(s.error.message);
  const sales = (s.data ?? []) as Sale[];
  // Acceso al campus de cada venta: lo activa el comprador en /activar con el código que viaja en el pago.
  const a = sales.length
    ? await supabase.from('whop_access').select('payment_id, status').in('payment_id', sales.map((x) => x.whop_id))
    : { data: [], error: null };
  if (a.error) throw new Error(a.error.message);
  const access = Object.fromEntries(((a.data ?? []) as { payment_id: string; status: string }[]).map((x) => [x.payment_id, x.status]));
  const rows = ((r.data ?? []) as Row[]).map((x) => ({ ...x, visitas: Number(x.visitas), oferta: Number(x.oferta), clics: Number(x.clics), ventas: Number(x.ventas), ingresos: Number(x.ingresos) }));
  const cells = ((m.data ?? []) as Cell[]).map((x) => ({ ...x, visitas: Number(x.visitas), oferta: Number(x.oferta), clics: Number(x.clics), ventas: Number(x.ventas), ingresos: Number(x.ingresos) }));
  return { rows, sales, access, cells, ventas3: (v.data ?? []) as { titular: string | null; plan: string | null }[] };
}

export default function LandingsPage() {
  const [days, setDays] = useState<string>('30');
  const { data, loading, error, reload } = useAsync(() => load(Number(days)), [days]);
  useLiveReload(['lp_sales', 'whop_access'], reload, { delayMs: 2000 });

  const rows = data?.rows ?? [];
  const sales = data?.sales ?? [];
  const access = data?.access ?? {};
  const tot = rows.reduce((a, r) => ({ visitas: a.visitas + r.visitas, clics: a.clics + r.clics, ventas: a.ventas + r.ventas, ingresos: a.ingresos + r.ingresos }), { visitas: 0, clics: 0, ventas: 0, ingresos: 0 });
  const direct = sales.filter((s) => !s.landing).length;
  // La que mejor convierte: más ventas por visita, con al menos una venta.
  const best = [...rows].filter((r) => r.ventas > 0).sort((a, b) => b.ventas / b.visitas - a.ventas / a.visitas)[0]?.landing;

  // Titulares × landings: solo las visitas que ya traen titular (las de antes de los titulares no cuentan acá).
  const cells = (data?.cells ?? []).filter((c) => c.titular && LANDS.includes(c.landing));
  const sum = (f: (c: Cell) => boolean) => cells.filter(f).reduce((a, c) => ({ visitas: a.visitas + c.visitas, clics: a.clics + c.clics, ventas: a.ventas + c.ventas }), { visitas: 0, clics: 0, ventas: 0 });
  const byT = Object.fromEntries(TITULARES.map(([t]) => [t, sum((c) => c.titular === t)]));
  const byL = Object.fromEntries(LANDS.map((l) => [l, sum((c) => c.landing === l)]));
  const all = sum(() => true);
  // El mejor de cada eje: más ventas por visita; mientras no haya ventas, más clics en comprar por visita.
  const top = (o: Record<string, { visitas: number; clics: number; ventas: number }>) => {
    const k = Object.keys(o).filter((x) => o[x].visitas > 0);
    const by = k.some((x) => o[x].ventas > 0) ? 'ventas' : 'clics';
    return { key: [...k].sort((a, b) => o[b][by] / o[b].visitas - o[a][by] / o[a].visitas)[0], by };
  };
  const bestT = top(byT);
  const bestL = top(byL);
  const cellOf = (t: string, l: string) => cells.find((c) => c.titular === t && c.landing === l) ?? { visitas: 0, clics: 0, ventas: 0 };
  // /lp/vsl3: una fila por versión, con sus propios números.
  const v3 = (data?.cells ?? []).filter((c) => c.landing === 'vsl3');
  const ventas3 = data?.ventas3 ?? [];
  const vRow = (t: string) => {
    const c = v3.find((x) => x.titular === t) ?? { visitas: 0, oferta: 0, clics: 0, ventas: 0, ingresos: 0 };
    const p = (plan: string) => ventas3.filter((x) => x.titular === t && x.plan === plan).length;
    return { ...c, base: p('base'), pro: p('pro') };
  };
  const sinVersion = v3.filter((c) => !c.titular).reduce((a, c) => a + c.visitas, 0);
  const vRows = VERSIONES.map(([t]) => vRow(t));
  const bestV = (() => {
    const k = VERSIONES.map(([t]) => t).filter((_, i) => vRows[i].visitas > 0);
    const by: 'ventas' | 'clics' = k.some((t) => vRows[VERSIONES.findIndex(([x]) => x === t)].ventas > 0) ? 'ventas' : 'clics';
    const val = (t: string) => { const r = vRows[VERSIONES.findIndex(([x]) => x === t)]; return r[by] / r.visitas; };
    return { key: [...k].sort((a, b) => val(b) - val(a))[0], by };
  })();
  const box = (x: { visitas: number; clics: number; ventas: number }) => (
    <>
      <strong>{pct(x.ventas, x.visitas)}</strong>
      <div className="muted" style={{ fontSize: 13 }}>{x.visitas} visitas · {x.clics} clics ({pct(x.clics, x.visitas)}) · {x.ventas} ventas</div>
    </>
  );

  return (
    <>
      <div className="toolbar">
        <p className="muted">Las landings del Fast Roadmap + Test Builder. Cada visita, llegada a la oferta y clic se cuenta una vez por persona; las ventas llegan del webhook de Whop con la landing de donde vino el comprador.</p>
        <div className="toolbar__right">
          <div className="seg" role="tablist" aria-label="Período">
            {RANGES.map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={days === k} className={`seg__opt${days === k ? ' is-on' : ''}`} onClick={() => setDays(k)}>{l}</button>
            ))}
          </div>
          <button className="btn btn--ghost" onClick={reload}>Actualizar</button>
        </div>
      </div>

      <State loading={loading} error={error}>
        <div className="kpis kpis--4">
          <Kpi label="Visitas" value={tot.visitas} />
          <Kpi label="Clics en comprar" value={tot.clics} hint={pct(tot.clics, tot.visitas)} />
          <Kpi label="Ventas" value={tot.ventas} hint={direct ? `${direct} más sin landing (link directo de Whop)` : `Conversión ${pct(tot.ventas, tot.visitas)}`} tone={tot.ventas ? 'ok' : undefined} />
          <Kpi label="Ingresos" value={usd(tot.ingresos)} />
        </div>

        <div className="glass table-wrap" style={{ marginTop: 16 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Landing</th>
                <th>Visitas</th>
                <th>Llegaron a la oferta</th>
                <th>Clics en comprar</th>
                <th>Ventas</th>
                <th>Conversión</th>
                <th>Ingresos</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.landing}>
                  <td>
                    <a href={`/lp/${r.landing}`} target="_blank" rel="noreferrer">{NAMES[r.landing] ?? r.landing}</a>{' '}
                    {best === r.landing && <Pill tone="ok">Convierte mejor</Pill>}
                  </td>
                  <td>{r.visitas}</td>
                  <td>{r.oferta} <span className="muted">{pct(r.oferta, r.visitas)}</span></td>
                  <td>{r.clics} <span className="muted">{pct(r.clics, r.visitas)}</span></td>
                  <td>{r.ventas}</td>
                  <td><strong>{pct(r.ventas, r.visitas)}</strong></td>
                  <td>{usd(r.ingresos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 style={{ margin: '28px 0 6px' }}>VSL nueva: las 3 versiones</h3>
        <p className="muted" style={{ marginBottom: 10 }}>
          Cada versión tiene su link fijo: /lp/vsl3?t=1, ?t=2 y ?t=3. El link sin número reparte una versión al azar y la deja fija para esa persona. Estos números son solo de /lp/vsl3: no se mezclan con /lp/vsl ni con /lp/vsl2.
        </p>
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Versión</th>
                <th>Visitas</th>
                <th>Llegaron a la oferta</th>
                <th>Clics al pago</th>
                <th>Ventas</th>
                <th>Conversión</th>
                <th>Ingresos</th>
              </tr>
            </thead>
            <tbody>
              {VERSIONES.map(([t, txt], i) => {
                const r = vRows[i];
                return (
                  <tr key={t}>
                    <td style={{ maxWidth: 320 }}>
                      <a href={`/lp/vsl3?t=${i + 1}`} target="_blank" rel="noreferrer" className="muted">Versión {i + 1}</a>{' '}
                      {bestV.key === t && <Pill tone="ok">{bestV.by === 'ventas' ? 'Convierte mejor' : 'Más clics'}</Pill>}
                      <div>{txt}</div>
                    </td>
                    <td>{r.visitas}</td>
                    <td>{r.oferta} <span className="muted">{pct(r.oferta, r.visitas)}</span></td>
                    <td>{r.clics} <span className="muted">{pct(r.clics, r.visitas)}</span></td>
                    <td>{r.ventas}{r.ventas > 0 && <div className="muted" style={{ fontSize: 13 }}>{r.base} de USD 49 · {r.pro} de USD 78</div>}</td>
                    <td><strong>{pct(r.ventas, r.visitas)}</strong></td>
                    <td>{usd(r.ingresos)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {sinVersion > 0 && <p className="muted" style={{ marginTop: 8 }}>{sinVersion} visitas de /lp/vsl3 llegaron sin versión y no entran en esta tabla.</p>}

        <h3 style={{ margin: '28px 0 6px' }}>Titulares × landings</h3>
        <p className="muted" style={{ marginBottom: 10 }}>
          Solo /lp/vsl y /lp/vsl2. Cada visitante recibe uno de los 3 titulares viejos al azar y lo mantiene en esas dos landings (con ?t=1, ?t=2 o ?t=3 en el link se fija uno). Cada celda es la conversión en ventas por visita; mientras no haya ventas, el mejor se marca por clics en comprar.
        </p>
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Titular</th>
                {LANDS.map((l) => <th key={l}>{NAMES[l]}</th>)}
                <th>Total del titular</th>
              </tr>
            </thead>
            <tbody>
              {TITULARES.map(([t, txt], i) => (
                <tr key={t}>
                  <td style={{ maxWidth: 280 }}>
                    <span className="muted">Titular {i + 1}</span>{' '}
                    {bestT.key === t && <Pill tone="ok">{bestT.by === 'ventas' ? 'Convierte mejor' : 'Más clics'}</Pill>}
                    <div>{txt}</div>
                  </td>
                  {LANDS.map((l) => <td key={l}>{box(cellOf(t, l))}</td>)}
                  <td>{box(byT[t])}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Total de la landing</strong></td>
                {LANDS.map((l) => (
                  <td key={l}>
                    {box(byL[l])}
                    {bestL.key === l && <div style={{ marginTop: 4 }}><Pill tone="ok">{bestL.by === 'ventas' ? 'Convierte mejor' : 'Más clics'}</Pill></div>}
                  </td>
                ))}
                <td>{box(all)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 style={{ margin: '28px 0 10px' }}>Últimas ventas</h3>
        {sales.length ? (
          <div className="glass table-wrap">
            <table className="table">
              <thead>
                <tr><th>Fecha</th><th>Landing</th><th>Titular</th><th>Plan</th><th>Monto</th><th>Email</th><th>Acceso al campus</th><th>Campaña</th></tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDateTime(s.at)}</td>
                    <td>{s.landing ? NAMES[s.landing] ?? s.landing : <span className="muted">Sin landing</span>}</td>
                    <td>{s.titular ? `${s.landing === 'vsl3' ? 'Versión' : 'Titular'} ${s.titular.slice(1)}` : <span className="muted">—</span>}</td>
                    <td>{s.plan === 'pro' ? 'USD 78 (completo)' : s.plan === 'base' ? 'USD 49' : '—'}</td>
                    <td>{s.amount != null ? `${s.currency ?? 'USD'} ${s.amount}` : '—'}</td>
                    <td>{s.email ?? '—'}</td>
                    <td>{ACCESS[access[s.whop_id] ?? ''] ?? <span className="muted">—</span>}</td>
                    <td className="muted">{[s.utm?.utm_campaign, s.utm?.utm_content].filter(Boolean).join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Todavía no hay ventas en este período.</p>
        )}
      </State>
    </>
  );
}
