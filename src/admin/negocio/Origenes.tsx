import { LANDING, plata, plataTotal, porMoneda, type Resumen } from './api';
import { SIN_IDENTIFICAR, detalleOrigen, nombreOrigen } from './origen';

type Fila = Resumen['origenes'][number];
interface Grupo { clave: string; o: Fila | null; meta: Resumen['origenes_meta'][number] | null; filas: Fila[]; ventas: number }

/** Una fila por anuncio (por su id: el mismo nombre en dos cuentas son dos), con lo que Meta se atribuye al lado. */
export function agrupar(r: Pick<Resumen, 'origenes' | 'origenes_meta'>): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const o of r.origenes) {
    const clave = o.ad_id ?? [o.de, o.fuente, o.campana, o.anuncio].join('|');
    const g = m.get(clave) ?? { clave, o, meta: null, filas: [], ventas: 0 };
    g.filas.push(o);
    g.ventas += o.ventas;
    m.set(clave, g);
  }
  for (const x of r.origenes_meta) {
    const g = m.get(x.ad_id) ?? { clave: x.ad_id, o: null, meta: null, filas: [], ventas: 0 };
    g.meta = x;
    m.set(x.ad_id, g);
  }
  // Primero los anuncios, después lo que tiene nombre y al final lo que no se pudo identificar.
  const orden = (g: Grupo) => (!g.o || g.o.de === 'anuncio' ? 0 : nombreOrigen(g.o) === SIN_IDENTIFICAR ? 2 : 1);
  return [...m.values()].sort((a, b) => orden(a) - orden(b) || b.ventas - a.ventas || (b.meta?.compras ?? 0) - (a.meta?.compras ?? 0));
}

const ventas = (n: number) => `${n} ${n === 1 ? 'venta' : 'ventas'}`;
const donde = (f: Fila) => `${f.landing ? LANDING[f.landing] ?? f.landing : 'Link directo de Whop'}${f.titular ? `, versión ${f.titular.slice(1)}` : ''}`;

export function Origenes({ r }: { r: Resumen }) {
  const grupos = agrupar(r);
  if (!grupos.length) return null;
  const total = grupos.reduce((s, g) => s + g.ventas, 0);
  const con = grupos.filter((g) => g.o?.de === 'anuncio').reduce((s, g) => s + g.ventas, 0);
  const segunMeta = r.origenes_meta.reduce((s, x) => s + x.compras, 0);
  return (
    <section className="glass panel neg__sec">
      <div className="panel__head"><h2 className="panel__title">De dónde vienen las ventas</h2><span className="muted">Primera compra de cada persona</span></div>
      <p className="neg__origen">{con === total ? 'Todas las ventas tienen su anuncio.' : `${con} de ${ventas(total)} ${con === 1 ? 'tiene' : 'tienen'} su anuncio identificado.`}</p>
      <div className="neg__tabla"><table className="table">
        <thead><tr><th>Anuncio</th><th>Landing y titular</th><th>Ventas</th><th>Según Meta</th><th>Ingresos</th></tr></thead>
        <tbody>
          {grupos.map((g) => {
            const o = g.o ?? { de: 'anuncio' as const, fuente: 'meta', ...g.meta! };
            return (
              <tr key={g.clave}>
                <td data-l="Anuncio"><div><strong>{nombreOrigen(o)}</strong><span className="neg__sub">{detalleOrigen(o)}</span></div></td>
                <td data-l="Landing y titular"><div>{g.filas.length ? g.filas.map((f, i) => <span key={i} className="neg__donde">{donde(f)}{g.filas.length > 1 && <span className="muted"> · {f.ventas}</span>}</span>) : <span className="muted">—</span>}</div></td>
                <td data-l="Ventas"><strong>{g.ventas}</strong></td>
                <td data-l="Según Meta">{o.de === 'anuncio' ? g.meta?.compras ?? 0 : <span className="muted">—</span>}</td>
                <td data-l="Ingresos">{g.filas.length ? plataTotal(porMoneda(g.filas, (f) => f.neto)) : plata(0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      {segunMeta !== con && (
        <p className="muted neg__nota">
          Meta se atribuye {ventas(segunMeta)} y acá hay {con} con su anuncio. {segunMeta > con && con < total ? 'Puede estar contando alguna de las que quedaron sin identificar, pero no dice cuál, así que no se la sumamos a ningún anuncio. ' : ''}
          La columna Ventas son las cobradas en Whop.
        </p>
      )}
    </section>
  );
}
