import { useCallback, useEffect, useRef, useState } from 'react';
import { BarList, BAD, GOOD, LineChart, SERIES_COLORS } from '../admin/metrics/charts';
import { BarRank, TimeChart } from '../admin/charts';
import { Kpi, Pill } from '../admin/ui';
import InfoTip from '../components/InfoTip';
import { fmtDateTime, fmtMoney, relativeTime } from '../lib/format';
import { change, disconnectStore, fetchStoreDashboard, rangeView, statusLabel, type Range, type StoreResponse } from './api';
import ConnectStore from './ConnectStore';

const RANGES: Range[] = [7, 30, 60];
const POLL_MS = 4000;

function Delta({ pct, range }: { pct: number | null; range: Range }) {
  if (pct === null) return <span className="muted">Sin datos de los {range} días anteriores</span>;
  const r = Math.round(pct);
  if (r === 0) return <span className="muted">= {range} días anteriores</span>;
  return (
    <span style={{ color: r > 0 ? GOOD : BAD }}>
      {r > 0 ? '▲' : '▼'} {Math.abs(r)}% <span className="muted">vs. {range} días anteriores</span>
    </span>
  );
}

/**
 * La tienda Shopify de un alumno: conexión y tablero.
 * Sin userId es la del usuario logueado (puede conectar); con userId la ve un admin.
 */
/** `admin`: dentro del panel (ficha del cliente), con los gráficos del panel. */
export default function StoreView({ userId, admin = false, conectar }: {
  userId?: string; admin?: boolean;
  /** La app de escritorio conecta la tienda sola: reemplaza a los pasos a mano. */
  conectar?: (listo: () => void) => React.ReactNode;
}) {
  const asAdmin = Boolean(userId);
  const [res, setRes] = useState<StoreResponse | null>(null);
  const [range, setRange] = useState<Range>(30);
  const [busy, setBusy] = useState(false);
  const [reconnect, setReconnect] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const alive = useRef(true);

  const load = useCallback(async (refresh = false) => {
    window.clearTimeout(timer.current);
    setBusy(true);
    const r = await fetchStoreDashboard(userId, refresh);
    if (!alive.current) return;
    setBusy(false);
    setRes(r);
    // La exportación de Shopify sigue en curso: volvemos a preguntar en unos segundos.
    if (r.ok && r.pending) timer.current = window.setTimeout(() => load(false), POLL_MS);
  }, [userId]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; window.clearTimeout(timer.current); };
  }, [load]);

  const disconnect = async () => {
    const msg = asAdmin
      ? '¿Desconectar la tienda de este alumno? Se borran las credenciales guardadas; va a tener que volver a conectarla.'
      : '¿Desconectar tu tienda? Se borran las credenciales guardadas. Para cortar el acceso del todo, desinstalá también la app en Shopify.';
    if (!window.confirm(msg)) return;
    setBusy(true);
    await disconnectStore(userId);
    setReconnect(false);
    await load();
  };

  if (!res) return <div className="state"><span className="spinner" /></div>;

  if (!res.conectada) {
    if (asAdmin) return <p className="muted">{res.error ?? 'Este alumno todavía no conectó su tienda Shopify.'}</p>;
    return (
      <>
        {res.error && <p className="state--error">{res.error}</p>}
        {conectar ? conectar(() => void load()) : <ConnectStore onConnected={() => load()} />}
      </>
    );
  }

  const t = res.tienda!;
  const d = res.dashboard ?? null;
  const broken = res.estado === 'error';
  const head = (
    <div className="store-head">
      <div>
        <span className="eyebrow">Tienda conectada</span>
        <h2 className="store-head__name">{t.nombre ?? t.dominio}</h2>
        <span className="muted">{t.dominio}{res.actualizado ? ` · actualizado ${relativeTime(res.actualizado).toLowerCase()}` : ''}</span>
      </div>
      <div className="filters" style={{ marginBottom: 0 }}>
        {!broken && <button className="btn btn--ghost btn--sm" onClick={() => load(true)} disabled={busy || res.pending}>{res.pending ? 'Actualizando…' : 'Actualizar'}</button>}
        {!asAdmin && <button className="btn btn--ghost btn--sm" onClick={() => setReconnect((v) => !v)}>{reconnect ? 'Cancelar' : 'Cambiar credenciales'}</button>}
        <button className="btn btn--ghost btn--sm btn--danger" onClick={disconnect} disabled={busy}>Desconectar</button>
      </div>
    </div>
  );

  if (reconnect && !asAdmin) {
    return (
      <>
        {head}
        <ConnectStore reconnectDomain={t.dominio} onConnected={() => { setReconnect(false); load(); }} />
      </>
    );
  }

  const warn = broken || (!res.ok && res.error) ? (
    <div className="glass panel store-warn">
      <strong>{broken ? 'La conexión con Shopify se cortó' : 'No se pudieron actualizar los datos'}</strong>
      <span className="muted">{res.error}</span>
      {broken && !asAdmin && <button className="btn btn--primary btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => setReconnect(true)}>Volver a conectar</button>}
    </div>
  ) : null;

  if (!d) {
    return (
      <>
        {head}
        {warn}
        {!warn && (
          <div className="glass panel store-loading">
            <span className="spinner" />
            <div>
              <strong>Trayendo tus pedidos de Shopify…</strong>
              <p className="muted">La primera vez puede tardar un par de minutos según cuántos pedidos tengas. Podés dejar esta página abierta.</p>
            </div>
          </div>
        )}
      </>
    );
  }

  const cur = d.moneda;
  const money = (v: number | null) => (v === null ? '—' : fmtMoney(v, cur));
  // Eje y tooltip del gráfico: corto para que entre (412,5k · 1,2M).
  const short = (v: number | null) => {
    if (v === null) return '—';
    const n = Math.abs(v);
    const f = (x: number, u: string) => `${x.toLocaleString('es-AR', { maximumFractionDigits: 1 })}${u}`;
    return n >= 1e6 ? f(v / 1e6, 'M') : n >= 1e4 ? f(v / 1e3, 'k') : Math.round(v).toLocaleString('es-AR');
  };
  const v = rangeView(d, range);
  const T = v.totals;
  const P = v.prev;
  const neto = T.ventas - T.reembolsos;

  return (
    <>
      {head}
      {warn}
      {d.solo_prueba && (
        <div className="glass panel store-info">
          <strong>Estás viendo pedidos de prueba</strong>
          <span className="muted">Tu tienda no tiene pedidos reales en los últimos 60 días, así que mostramos los de prueba. Cuando entre la primera venta real, el tablero pasa a mostrar solo las reales. Si tu tienda está en prueba gratis, Shopify no deja recibir pedidos reales hasta que elijas un plan.</span>
        </div>
      )}
      <div className="chips store-ranges" role="tablist">
        {RANGES.map((r) => (
          <button key={r} role="tab" aria-selected={r === range} className={`chip${r === range ? ' is-active' : ''}`} onClick={() => setRange(r)}>
            Últimos {r} días
          </button>
        ))}
        {res.pending && <span className="muted store-pending"><span className="spinner spinner--sm" /> Actualizando…</span>}
      </div>

      <div className="kpis">
        <Kpi label="Ventas" value={money(T.ventas)} hint={<Delta pct={P ? change(T.ventas, P.ventas) : null} range={range} />} />
        <Kpi label="Pedidos" value={T.pedidos.toLocaleString('es-AR')} hint={<Delta pct={P ? change(T.pedidos, P.pedidos) : null} range={range} />} />
        <Kpi label="Ticket promedio" value={money(T.ticket)} hint={<Delta pct={P ? change(T.ticket, P.ticket) : null} range={range} />} />
        <Kpi label="Unidades vendidas" value={T.unidades.toLocaleString('es-AR')} hint={<Delta pct={P ? change(T.unidades, P.unidades) : null} range={range} />} />
        <Kpi label="Reembolsado" value={money(T.reembolsos)} hint={`Neto: ${money(neto)}`} tone={T.reembolsos > 0 ? 'warn' : undefined} />
      </div>

      <section className="glass panel">
        <div className="panel__head">
          <h3 className="panel__title">
            Ventas por día{' '}
            <InfoTip text="Total de cada pedido (productos, envío e impuestos, con descuentos aplicados) según el día en que se hizo, en la zona horaria de tu tienda. No cuenta pedidos cancelados ni de prueba (salvo que la tienda todavía no tenga ninguno real). Los reembolsos se muestran aparte." />
          </h3>
          {T.cancelados > 0 && <span className="muted">{T.cancelados} cancelado{T.cancelados > 1 ? 's' : ''} en el período</span>}
        </div>
        {admin
          ? <TimeChart keys={v.days.map((x) => x.d)} series={[{ name: 'Ventas', values: v.days.map((x) => x.ventas) }]} format={short} label={`Ventas por día en ${cur}`} area />
          : <LineChart days={v.days.map((x) => x.d)} series={[{ name: 'Ventas', color: SERIES_COLORS[1], values: v.days.map((x) => x.ventas) }]} format={short} label={`Ventas por día en ${cur}`} />}
      </section>

      <div className="two-col">
        <section className="glass panel">
          <h3 className="panel__title">Productos más vendidos</h3>
          {admin ? (
            <>
              <p className="muted">Ingresos en {cur}</p>
              <BarRank rows={v.top.map((p) => ({ label: p.titulo, value: Math.round(p.ingresos), sub: <span className="muted"> · {p.unidades} u.</span> }))} />
            </>
          ) : (
            <BarList
              rows={v.top.map((p) => ({ label: p.titulo, value: Math.round(p.ingresos), sub: <span className="muted"> · {p.unidades} u.</span> }))}
              extra={`Ingresos en ${cur}`}
            />
          )}
        </section>
        <section className="glass panel">
          <h3 className="panel__title">Catálogo</h3>
          {d.activos !== null && <p><span className="kpi__value">{d.activos.toLocaleString('es-AR')}</span> <span className="muted">productos activos</span></p>}
          {d.stock_bajo === null ? (
            <p className="muted">No pudimos leer el inventario. Revisá que la app tenga el permiso read_inventory.</p>
          ) : d.stock_bajo.length ? (
            <>
              <span className="eyebrow">Poco stock (5 o menos)</span>
              <ul className="store-list">
                {d.stock_bajo.map((p) => (
                  <li key={p.titulo}><span>{p.titulo}</span><Pill tone={p.stock <= 0 ? 'warn' : 'muted'}>{p.stock <= 0 ? 'Sin stock' : `${p.stock} u.`}</Pill></li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">Ningún producto con poco stock.</p>
          )}
        </section>
      </div>

      <h3 className="section-title">Últimos pedidos</h3>
      {d.recientes.length ? (
        <div className="glass table-wrap">
          <table className="table">
            <thead><tr><th>Pedido</th><th>Fecha</th><th>Total</th><th>Pago</th><th>Envío</th></tr></thead>
            <tbody>
              {d.recientes.map((o) => (
                <tr key={o.nombre}>
                  <td>{o.nombre} {o.cancelado && <Pill tone="warn">Cancelado</Pill>}</td>
                  <td>{fmtDateTime(o.fecha)}</td>
                  <td>{money(o.total)}</td>
                  <td>{statusLabel(o.pago)}</td>
                  <td>{statusLabel(o.envio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No hubo pedidos en los últimos 60 días.</p>
      )}
      <p className="muted store-note">Shopify deja ver los pedidos de los últimos 60 días. Los datos se actualizan cada 30 minutos o cuando tocás «Actualizar».</p>
    </>
  );
}
