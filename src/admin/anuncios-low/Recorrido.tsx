/** Recorrido: del anuncio a la compra, de dónde viene la gente y cuánto miran el video de la página. */
import type { ReactNode } from 'react';
import { TimeChart } from '../charts';
import type { Datos } from './api';
import { retencion } from './lectura';
import { TRAMOS, fmt, tono, valor, type Clave, type Tono } from './metricas';
import { plural } from './piezas';
import { ORIGEN } from '../negocio/origen';

export function Recorrido({ d }: { d: Datos }) {
  return <><Pasos d={d} /><div className="ltk__dos"><Origenes d={d} /><Video d={d} /></div></>;
}

/** Los pasos del anuncio a la compra, cada uno con su fuente. */
function Pasos({ d }: { d: Datos }) {
  const s = d.actual;
  const v = (k: Clave) => valor(k, s, d);
  const t = (k: Clave) => tono(k, v(k), d);
  const primero = TRAMOS.find((x) => t(x.clave) === 'bad');
  const pasos: { label: string; n: number; tasa: ReactNode; tono?: Tono; nota: string }[] = [
    { label: 'Impresiones', n: s.impresiones, tasa: null, nota: 'Meta' },
    { label: 'Clicks en el link', n: s.clicks, tasa: `${fmt.pct(v('ctr'))} de las impresiones`, tono: t('ctr'), nota: 'Meta' },
    { label: 'Visitas a la página', n: s.visitas, tasa: `${fmt.pct(v('llegan'), 0)} de los clicks`, tono: t('llegan'), nota: `Meta. La página registró ${fmt.num(s.web_visitas)}` },
    { label: 'Vieron los planes', n: s.web_planes, tasa: `${fmt.pct(v('planes'), 0)} de las que registró la página`, nota: 'La página' },
    { label: 'Pagos iniciados', n: s.pagos_iniciados, tasa: `${fmt.pct(v('inician'))} de las visitas`, tono: t('inician'), nota: `Meta. La página registró ${fmt.num(s.web_pagos)}` },
    { label: 'Compras', n: s.ads_ventas, tasa: `${fmt.pct(v('compran'), 0)} de los pagos iniciados`, tono: t('compran'), nota: `Whop. Meta cuenta ${fmt.num(s.compras)}` },
  ];
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">Del anuncio a la compra</h2></div>
      {!s.impresiones ? <p className="muted">Sin anuncios con impresiones en este período.</p> : (
        <>
          {primero && (
            <p className="ltk__primero"><strong>El primer tramo flojo es {primero.tramo}.</strong> {fmt.pct(v(primero.clave))} {primero.que}, y la referencia es {fmt.pct(primero.ref, 0)}.</p>
          )}
          <ol className="ltk__pasos">
            {pasos.map((p) => (
              <li key={p.label}>
                <span className="ltk__paso">{p.label}</span>
                <strong>{fmt.num(p.n)}</strong>
                <span className={`ltk__tasa${p.tono ? ` is-${p.tono}` : ''}`}>{p.tasa}</span>
                <span className="muted ltk__fuente">{p.nota}</span>
              </li>
            ))}
          </ol>
          {d.rechazados.n > 0 && <p className="muted neg__nota">Whop rechazó {plural(d.rechazados.n, 'pago', 'pagos')} en el período, contando todas las fuentes. {d.rechazados.recuperados ? `${plural(d.rechazados.recuperados, 'terminó pagando', 'terminaron pagando')} después.` : ''}</p>}
        </>
      )}
    </section>
  );
}

function Origenes({ d }: { d: Datos }) {
  const total = d.origenes.reduce((s, o) => s + o.visitas, 0);
  const sin = d.origenes.filter((o) => o.origen !== 'anuncio').reduce((s, o) => s + o.visitas, 0);
  const max = Math.max(1, ...d.origenes.map((o) => o.visitas));
  const { revision, prueba, equipo } = d.afuera;
  const afuera = [revision && `${fmt.num(revision)} de los robots de revisión de Meta`, prueba && `${fmt.num(prueba)} de prueba`, equipo && `${fmt.num(equipo)} del equipo`].filter(Boolean);
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">De dónde viene la gente</h2></div>
      {!total && !d.origenes.length ? <p className="muted">Sin visitas en este período.</p> : (
        <>
          <p className="ltk__bajada">{sin ? `${fmt.num(sin)} de ${fmt.num(total)} visitas no traen el anuncio.` : 'Todas las visitas traen su anuncio.'}</p>
          <ul className="ltk__orig">
            {d.origenes.map((o) => (
              <li key={`${o.origen}${o.fuente ?? ''}`}>
                <span>{o.origen === 'anuncio' ? 'Anuncios' : ORIGEN[o.origen]}{o.fuente ? ` (${o.fuente})` : ''}</span>
                <strong>{fmt.num(o.visitas)}</strong>
                <span className="neg__barra" aria-hidden="true"><i style={{ width: `${(o.visitas / max) * 100}%` }} /></span>
                <small className="muted">{plural(o.pagos_iniciados, 'inició el pago', 'iniciaron el pago')} · {plural(o.ventas, 'venta', 'ventas')}{o.ventas > 0 && ` · ${fmt.usd(o.neto)} netos`}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      {afuera.length > 0 && <p className="muted neg__nota">Aparte, sin contar: {afuera.join(', ')}.</p>}
    </section>
  );
}

function Video({ d }: { d: Datos }) {
  const v = d.video;
  const curva = v?.curvas && v.duracion_seg ? retencion(v.curvas, v.duracion_seg) : [];
  const min = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const mitad = curva[Math.floor(curva.length / 2)];
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">Video de la página</h2></div>
      {!v ? (
        <p className="muted">{d.corridas.video && !d.corridas.video.ok ? `Todavía no se mide. ${d.corridas.video.detalle ?? ''}` : 'Sin reproducciones en este período.'}</p>
      ) : (
        <>
          <dl className="ltk__resumen ltk__vsl">
            <div><dt>Le dieron play</dt><dd>{fmt.pct(v.vistas ? v.plays / v.vistas : null, 0)}</dd></div>
            <div><dt>Llegó a la mitad</dt><dd>{fmt.pct(mitad?.siguen ?? null, 0)}</dd></div>
            <div><dt>Lo terminó</dt><dd>{fmt.pct(v.plays ? v.terminaron / v.plays : null, 0)}</dd></div>
          </dl>
          {curva.length > 0 && <TimeChart area byIndex height={200} keys={curva.map((c) => String(c.seg))} keyLabel={(k) => min(Number(k))} series={[{ name: 'Siguen mirando', values: curva.map((c) => c.siguen) }]} format={(n) => fmt.pct(n, 0)} label="Cuánta gente sigue mirando el video en cada momento" />}
          <p className="muted neg__nota">{plural(v.plays, 'reproducción', 'reproducciones')}, de todas las fuentes. Fuente: vTurb.</p>
        </>
      )}
    </section>
  );
}
