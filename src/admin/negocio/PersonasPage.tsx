import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { relativeTime } from '../../lib/format';
import { Pill, State } from '../ui';
import {
  ALERTA, ALERTAS, CONEXION, CONEXIONES, LANDING, bajarCsv, fecha, fetchPersonas, ltvTexto, nombreDe, osLabel, pasoLabel, planLabel, tiposDe,
  type AlertaTipo, type ConexionId, type Persona, type Tipo,
} from './api';
import { ORIGEN } from './origen';
import './negocio.css';
import { Selector } from '@/admin/campos/Selector';

const TIPOS: [Tipo | 'todas', string][] = [['todas', 'Todas'], ['low', 'Low ticket'], ['mentoria', 'Mentoría'], ['sin_pago', 'Sin pago registrado'], ['intento', 'No pudo pagar'], ['equipo', 'Equipo']];
const TIPOS_LOW: [Tipo, string][] = [['low', 'Compraron'], ['intento', 'No pudieron pagar']];
const ORDEN = { pago: 'Último pago', ltv: 'LTV', actividad: 'Última actividad', alta: 'Más nuevas', nombre: 'Nombre' } as const;
const ESTADOS: [string, string][] = [['', 'Cualquier estado'], ['activado', 'Activa'], ['pagado', 'Pagó, sin activar'], ['baja', 'Baja'], ['base', 'Plan base'], ['pro', 'Plan completo'], ['sin_app', 'Sin la app'], ['con_test', 'Con un test']];
const POR_PAGINA = 60;

/** Sin mayúsculas ni acentos, para que "sofia" encuentre a Sofía. */
const plano = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Todas las palabras tienen que estar; un teléfono coincide con o sin espacios y guiones. */
function coincide(p: Persona, q: string) {
  if (!q) return true;
  const texto = plano(`${p.nombre ?? ''} ${p.email ?? ''} ${p.tel ?? ''}`);
  if (q.split(/\s+/).every((w) => texto.includes(w))) return true;
  const digitos = q.replace(/\D/g, '');
  return digitos.length >= 5 && /^[\d\s()+.-]+$/.test(q) && (p.tel ?? '').replace(/\D/g, '').includes(digitos);
}
const SIGLA: Record<(typeof CONEXIONES)[number], string> = { claude: 'Cl', shopify: 'Sh', meta: 'Me', fabrica: 'Fa', marca: 'Ma', fiscal: 'Df' };
const usd = (p: Persona) => p.ltv.find((l) => l.moneda === 'USD')?.ltv ?? p.ltv[0]?.ltv ?? 0;
const cuando = (v: string | null | undefined) => v ?? '';
const comparar: Record<keyof typeof ORDEN, (a: Persona, b: Persona) => number> = {
  pago: (a, b) => cuando(b.ultimo_pago).localeCompare(cuando(a.ultimo_pago)),
  ltv: (a, b) => usd(b) - usd(a),
  actividad: (a, b) => cuando(b.ultima_actividad).localeCompare(cuando(a.ultima_actividad)),
  alta: (a, b) => cuando(b.primer_pago ?? b.cuenta_desde).localeCompare(cuando(a.primer_pago ?? a.cuenta_desde)),
  nombre: (a, b) => nombreDe(a).localeCompare(nombreDe(b), 'es'),
};
function pasaEstado(p: Persona, e: string) {
  if (!e) return true;
  if (e === 'activado' || e === 'pagado' || e === 'baja') return p.low?.estado === e || (e === 'activado' && !p.low && p.mentoria?.estado === 'activo') || (e === 'baja' && p.mentoria?.estado === 'baja');
  if (e === 'base' || e === 'pro') return p.low?.plan === e;
  if (e === 'sin_app') return !p.app.bajadas && !p.app.abierta_at;
  return p.uso.tests > 0;
}

export function EstadoPersona({ p }: { p: Persona }) {
  return (
    <>
      {p.equipo && <Pill tone="accent">Equipo</Pill>}
      {p.low && (p.low.estado === 'activado' ? <Pill tone="ok">Low ticket activo</Pill> : p.low.estado === 'pagado' ? <Pill tone="warn">Pagó, sin activar</Pill> : p.low.estado === 'baja' ? <Pill tone="bad">Baja del low ticket</Pill> : <Pill tone="muted">Low ticket</Pill>)}
      {p.mentoria && <Pill tone={p.mentoria.estado === 'activo' ? 'ok' : p.mentoria.estado === 'baja' ? 'bad' : 'muted'}>{p.mentoria.programa ?? 'Mentoría'}{p.mentoria.estado === 'activo' ? '' : ` · ${p.mentoria.estado}`}</Pill>}
      {!p.equipo && !p.low && !p.mentoria && (p.cuenta === 'sin_cuenta' ? <Pill tone="bad">No pudo pagar</Pill> : <Pill tone="muted">Sin pago registrado</Pill>)}
    </>
  );
}

/** Puntitos de las conexiones: lleno = conectado, aro = a medio camino, rojo = con error. */
function Conexiones({ p }: { p: Persona }) {
  const hechas = CONEXIONES.filter((c) => p.conexiones[c] === 'conectado');
  const texto = hechas.length ? `Conectado: ${hechas.map((c) => CONEXION[c]).join(', ')}` : 'Sin conexiones';
  return (
    <span className="neg__cx" title={texto} aria-label={texto}>
      {CONEXIONES.map((c) => <i key={c} className={`is-${p.conexiones[c] ?? 'nada'}`} aria-hidden="true">{SIGLA[c]}</i>)}
    </span>
  );
}

const proximo = (p: Persona) =>
  p.low?.estado && p.low.estado !== 'baja' && p.low.renueva ? { v: p.low.renueva, t: p.low.cancela ? 'Termina' : p.low.renueva_estimada ? 'Estimada' : 'Renueva' }
    : p.mentoria?.proxima ? { v: p.mentoria.proxima, t: 'Cuota' } : null;

function exportar(filas: Persona[]) {
  const f = (v: string | null | undefined) => (v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).toLocaleDateString('es-AR') : '');
  bajarCsv(`personas-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Nombre', 'Email', 'Teléfono', 'Tipo', 'Plan low ticket', 'Estado low ticket', 'Programa', 'Estado mentoría', 'LTV USD', 'LTV otras monedas', 'Cobrado', 'Devuelto', 'Pagos', 'Primer pago', 'Último pago', 'Próxima renovación o cuota', 'Es estimada', 'Cuotas vencidas',
      'Landing', 'Titular', 'Fuente', 'Campaña', 'Anuncio', 'Cuenta publicitaria', 'Lanzamiento', 'Cuenta', 'Cuenta creada', ...CONEXIONES.map((c) => `Conexión ${CONEXION[c]}`), 'Bajó la app', 'Sistema', 'Versión de la app', 'Lecciones hechas', 'Lecciones', 'Tests', 'Paso del test', 'Mensajes a agentes', 'Última actividad', 'Alertas'],
    ...filas.map((p) => {
      const pr = proximo(p);
      return [p.nombre, p.email, p.tel, tiposDe(p).map((t) => TIPOS.find(([k]) => k === t)?.[1]).join(' y '), p.low ? planLabel(p.low.plan) : '', p.low?.estado ?? '', p.mentoria?.programa, p.mentoria?.estado,
        p.ltv.find((l) => l.moneda === 'USD')?.ltv ?? (p.ltv.length ? '' : 0), p.ltv.filter((l) => l.moneda !== 'USD').map((l) => `${l.moneda} ${l.ltv}`).join(' '),
        p.ltv.map((l) => `${l.moneda} ${l.cobrado}`).join(' '), p.ltv.filter((l) => l.devuelto).map((l) => `${l.moneda} ${l.devuelto}`).join(' '), p.pagos, f(p.primer_pago), f(p.ultimo_pago), f(pr?.v), pr?.t === 'Estimada' ? 'Sí' : '', p.mentoria?.vencidas ?? '',
        p.origen.landing ? LANDING[p.origen.landing] ?? p.origen.landing : '', p.origen.titular, p.origen.venta ? p.origen.venta.fuente ?? ORIGEN[p.origen.venta.de] : p.origen.fuente, p.origen.venta?.campana, p.origen.venta?.anuncio, p.origen.venta?.cuenta, p.origen.lanzamiento, p.cuenta.replace(/_/g, ' '), f(p.cuenta_desde),
        ...CONEXIONES.map((c) => p.conexiones[c] ?? ''), p.app.bajadas || p.app.abierta_at ? 'Sí' : 'No', p.app.os ? osLabel(p.app.os) : '', p.app.version ?? p.app.version_bajada, p.avance.hechas, p.avance.total, p.uso.tests, p.uso.tests ? pasoLabel(p.uso.paso) : '', p.uso.mensajes, f(p.ultima_actividad),
        p.alertas.map((a) => ALERTA[a.tipo].label).join(', ')];
    }),
  ]);
}

/** `soloLow`: la misma lista en Low ticket → Compradores, con los que compraron o no pudieron pagar el low ticket. */
export default function PersonasPage({ soloLow }: { soloLow?: boolean }) {
  const { data, loading, error, reload } = useAsync(fetchPersonas, []);
  useLiveReload(['lp_sales', 'whop_access', 'payments', 'clients'], reload, { delayMs: 2500 });
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [cuantas, setCuantas] = useState(POR_PAGINA);
  const get = (k: string) => params.get(k) ?? '';
  // Los filtros viven en el link: se pueden compartir y vuelven igual al salir de una ficha.
  const set = (k: string, v: string) => { setCuantas(POR_PAGINA); setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true }); };
  const q = plano(get('q').trim()), tipo = (get('tipo') || (soloLow ? 'low' : 'todas')) as Tipo | 'todas', estado = get('estado'), conexion = get('conexion'), alerta = get('alerta') as AlertaTipo | 'todas' | '';
  const orden = (get('orden') in ORDEN ? get('orden') : 'pago') as keyof typeof ORDEN;

  const personas = data?.personas ?? [];
  const filas = useMemo(() => personas
    .filter((p) => (tipo === 'todas' ? !p.equipo : tiposDe(p).includes(tipo)))
    .filter((p) => coincide(p, q))
    .filter((p) => pasaEstado(p, estado))
    .filter((p) => !conexion || (conexion.startsWith('no-') ? p.conexiones[conexion.slice(3) as ConexionId] !== 'conectado' : p.conexiones[conexion as ConexionId] === 'conectado'))
    .filter((p) => !alerta || (alerta === 'todas' ? p.alertas.length > 0 : p.alertas.some((a) => a.tipo === alerta)))
    .sort(comparar[orden]), [personas, q, tipo, estado, conexion, alerta, orden]);
  const contar = (t: Tipo | 'todas') => personas.filter((p) => (t === 'todas' ? !p.equipo : tiposDe(p).includes(t))).length;
  const filtrando = !!(q || estado || conexion || alerta || (get('tipo') && tipo !== (soloLow ? 'low' : 'todas')));

  return (
    <div className="neg">
      <div className="toolbar neg__bar">
        <input className="field field--search neg__buscar" type="search" placeholder="Nombre, mail o teléfono" aria-label="Buscar persona" value={get('q')} onChange={(e) => set('q', e.target.value)} />
        <button type="button" className="btn btn--ghost" disabled={!filas.length} onClick={() => exportar(filas)}>Bajar CSV ({filas.length})</button>
      </div>
      <div className="chips neg__tipos">
        {(soloLow ? TIPOS_LOW : TIPOS.filter(([t]) => t === 'todas' || t === tipo || contar(t) > 0)).map(([t, l]) => (
          <button key={t} type="button" aria-pressed={tipo === t} className={`chip${tipo === t ? ' is-active' : ''}`} onClick={() => set('tipo', t === (soloLow ? 'low' : 'todas') ? '' : t)}>{l} <span className="muted">{contar(t)}</span></button>
        ))}
      </div>
      <div className="neg__filtros">
        <Selector className="field field--select" aria-label="Estado" value={estado} onChange={(e) => set('estado', e.target.value)}>{ESTADOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Selector>
        <Selector className="field field--select" aria-label="Conexión" value={conexion} onChange={(e) => set('conexion', e.target.value)}>
          <option value="">Cualquier conexión</option>
          {CONEXIONES.map((c) => <option key={c} value={c}>Con {CONEXION[c]}</option>)}
          {CONEXIONES.map((c) => <option key={`no-${c}`} value={`no-${c}`}>Sin {CONEXION[c]}</option>)}
        </Selector>
        <Selector className="field field--select" aria-label="Alerta" value={alerta} onChange={(e) => set('alerta', e.target.value)}>
          <option value="">Con o sin alertas</option><option value="todas">Con alguna alerta</option>
          {ALERTAS.map((a) => <option key={a} value={a}>{ALERTA[a].label}</option>)}
        </Selector>
        <Selector className="field field--select" aria-label="Ordenar por" value={orden} onChange={(e) => set('orden', e.target.value === 'pago' ? '' : e.target.value)}>
          {Object.entries(ORDEN).map(([v, l]) => <option key={v} value={v}>Orden: {l}</option>)}
        </Selector>
      </div>
      {alerta && alerta !== 'todas' && ALERTA[alerta] && <p className="muted neg__nota">{ALERTA[alerta].que}</p>}

      <State loading={loading} error={error} empty={!filas.length} emptyState={filtrando ? { title: 'Nadie coincide', text: 'Probá con otros filtros.', action: { label: 'Sacar filtros', onClick: () => setParams({}, { replace: true }) } } : { title: 'Todavía no hay personas', text: 'Cuando alguien compre o se cree una cuenta, aparece acá.' }}>
        <div className="glass neg__lista">
          <table className="table">
            <thead><tr><th>Persona</th><th>LTV</th><th>Último pago</th><th>Próximo</th><th>Conexiones</th><th>App</th><th>Avance</th><th>Actividad</th></tr></thead>
            <tbody>
              {filas.slice(0, cuantas).map((p) => {
                const pr = proximo(p);
                return (
                  <tr key={p.clave} className="table__row" onClick={() => navigate(`/admin/personas/${p.clave}`)}>
                    <td className="neg__p">
                      <Link to={`/admin/personas/${p.clave}`} className="neg__nombre" onClick={(e) => e.stopPropagation()}>{nombreDe(p)}</Link>
                      {p.email && p.nombre && <div className="cell-sub neg__mail">{p.email}</div>}
                      <div className="neg__pills"><EstadoPersona p={p} />{/* «Pagó, sin activar» y «Baja» ya los dice el estado. */}{p.alertas.filter((a) => a.tipo !== 'sin_activar' && a.tipo !== 'baja').map((a) => <Pill key={a.tipo} tone={ALERTA[a.tipo].tone}>{ALERTA[a.tipo].label}</Pill>)}</div>
                    </td>
                    <td data-l="LTV"><strong>{ltvTexto(p) ?? '—'}</strong>{p.pagos > 1 && <div className="cell-sub">{p.pagos} pagos</div>}</td>
                    <td data-l="Último pago" className="neg__mm">{p.ultimo_pago ? fecha(p.ultimo_pago) : '—'}</td>
                    <td data-l="Próximo">{pr ? <>{fecha(pr.v)}<div className="cell-sub">{pr.t}</div></> : '—'}</td>
                    <td data-l="Conexiones"><Conexiones p={p} /></td>
                    <td data-l="App">{p.app.bajadas || p.app.abierta_at ? <>{osLabel(p.app.os)}<div className="cell-sub">{p.app.version ? `Versión ${p.app.version}` : p.app.version_bajada ? `Bajó la ${p.app.version_bajada}` : ''}</div></> : <span className="muted">{p.app.pedidas ? 'Pidió el link' : 'No la bajó'}</span>}</td>
                    <td data-l="Avance" className="neg__mm">{p.avance.total ? `${p.avance.hechas}/${p.avance.total}` : '—'}{p.uso.tests > 0 && <div className="cell-sub">Test en {pasoLabel(p.uso.paso)}</div>}</td>
                    <td data-l="Actividad">{p.cuenta === 'sin_cuenta' ? <span className="muted">Sin cuenta</span> : relativeTime(p.ultima_actividad)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filas.length > cuantas && <div className="neg__mas"><button type="button" className="btn btn--ghost" onClick={() => setCuantas((c) => c + POR_PAGINA)}>Ver más ({filas.length - cuantas})</button></div>}
      </State>
    </div>
  );
}
