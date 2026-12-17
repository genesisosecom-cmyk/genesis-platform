import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Kpi, Pill, State } from '../ui';

/** Landings del low ticket (Fast Roadmap + Test Builder): cuál convierte mejor. */
type Row = { landing: string; visitas: number; oferta: number; clics: number; ventas: number; ingresos: number };
type Sale = { id: number; whop_id: string; at: string; landing: string | null; plan: string | null; amount: number | null; currency: string | null; email: string | null; utm: Record<string, string> };

const NAMES: Record<string, string> = { digital: 'Producto digital', producto: 'Página de producto', vsl: 'VSL' };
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
  const [r, s] = await Promise.all([
    supabase.rpc('lp_resumen', { desde: desde.toISOString(), hasta: new Date(hasta.getTime() + 60e3).toISOString() }),
    supabase.from('lp_sales').select('id, whop_id, at, landing, plan, amount, currency, email, utm').gte('at', desde.toISOString()).order('at', { ascending: false }).limit(50),
  ]);
  if (r.error) throw new Error(r.error.message);
  if (s.error) throw new Error(s.error.message);
  const sales = (s.data ?? []) as Sale[];
  // Acceso al campus de cada venta: lo activa el comprador en /activar con el código que viaja en el pago.
  const a = sales.length
    ? await supabase.from('whop_access').select('payment_id, status').in('payment_id', sales.map((x) => x.whop_id))
    : { data: [], error: null };
  if (a.error) throw new Error(a.error.message);
  const access = Object.fromEntries(((a.data ?? []) as { payment_id: string; status: string }[]).map((x) => [x.payment_id, x.status]));
  const rows = ((r.data ?? []) as Row[]).map((x) => ({ ...x, visitas: Number(x.visitas), oferta: Number(x.oferta), clics: Number(x.clics), ventas: Number(x.ventas), ingresos: Number(x.ingresos) }));
  return { rows, sales, access };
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

  return (
    <>
      <div className="toolbar">
        <p className="muted">Las tres landings del Fast Roadmap + Test Builder. Cada visita, llegada a la oferta y clic se cuenta una vez por persona; las ventas llegan del webhook de Whop con la landing de donde vino el comprador.</p>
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

        <h3 style={{ margin: '28px 0 10px' }}>Últimas ventas</h3>
        {sales.length ? (
          <div className="glass table-wrap">
            <table className="table">
              <thead>
                <tr><th>Fecha</th><th>Landing</th><th>Plan</th><th>Monto</th><th>Email</th><th>Acceso al campus</th><th>Campaña</th></tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDateTime(s.at)}</td>
                    <td>{s.landing ? NAMES[s.landing] ?? s.landing : <span className="muted">Sin landing</span>}</td>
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
