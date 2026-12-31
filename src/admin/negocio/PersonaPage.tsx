import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { supabase } from '../../lib/supabase';
import { CAMPUS_URL } from '../../config';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime, relativeTime } from '../../lib/format';
import ProgressBar from '../../components/ProgressBar';
import { ArrowLeft } from '../../components/Icons';
import { EmptyState, Kpi, Pill, State } from '../ui';
import { EstadoPersona } from './PersonasPage';
import { ALERTA, CONEXION, CONEXIONES, LANDING, disputaLabel, fecha, fetchFicha, ltvTexto, membresiaLabel, nombreDe, osLabel, pasoLabel, planLabel, plata, type Conexion, type Ficha } from './api';
import { ultimoEspacio } from '../espacios';
import { detalleOrigen, nombreOrigen } from './origen';
import './negocio.css';

const CUENTA = { sin_cuenta: 'No tiene cuenta', sin_acceso: 'Sin acceso', clave_temporal: 'Con clave temporal, todavía no eligió la suya', activa: 'Activa' };
const MEDIO: Record<string, string> = { card: 'Tarjeta', paypal: 'PayPal', crypto: 'Cripto' };
const PASO_ESTADO: Record<string, string> = { sin_empezar: 'Sin empezar', trabajando: 'Trabajando', esperando: 'Esperando', listo: 'Listo' };
const APP_ESTADO: Record<string, string> = {
  conectado: 'conectado', 'sin-sesion': 'instalado, sin iniciar sesión', 'sin-instalar': 'sin instalar', 'falta-login': 'falta iniciar sesión', 'no-esta': 'sin agregar', 'sin-claudeai': 'falta la cuenta de Claude',
  error: 'con error', creada: 'tienda creada', no: 'no', lista: 'lista', preparada: 'a medio preparar',
};

function Datos({ filas }: { filas: [string, ReactNode][] }) {
  return <dl className="kv">{filas.map(([k, v]) => <div key={k} className="kv__row"><dt>{k}</dt><dd>{v ?? <span className="muted">Sin datos</span>}</dd></div>)}</dl>;
}
const EstadoCx = ({ e }: { e: Conexion }) =>
  e === 'conectado' ? <Pill tone="ok">Conectado</Pill> : e === 'pendiente' ? <Pill tone="warn">A medio hacer</Pill> : e === 'error' ? <Pill tone="bad">Con error</Pill> : <span className="muted">Sin empezar</span>;

/** Ficha de una persona. */
export default function PersonaPage() {
  const { clave = '' } = useParams();
  const navigate = useNavigate();
  // La ficha se abre desde Personas (Negocio) y desde Compradores (Low ticket): vuelve a la que corresponde.
  const low = ultimoEspacio() === 'low-ticket';
  const lista = low ? '/admin/low-ticket/compradores' : '/admin/personas';
  const { data, loading, error, reload } = useAsync(() => fetchFicha(clave), [clave]);
  useLiveReload(['lp_sales', 'whop_access', 'payments'], reload, { delayMs: 2500 });
  return (
    <div className="neg">
      <button type="button" className="back neg__volver" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(lista))}><ArrowLeft width={16} height={16} /> {low ? 'Compradores' : 'Personas'}</button>
      <State loading={loading} error={error}>
        {data ? <Detalle f={data} /> : <EmptyState title="No encontramos a esta persona" text="Puede que se haya borrado su cuenta." action={{ label: 'Ver todas', onClick: () => navigate(lista) }} />}
      </State>
    </div>
  );
}

function Detalle({ f }: { f: Ficha }) {
  const { persona: p, fuentes } = f;
  const low = p.low;
  const vivo = low && low.estado !== 'baja';
  const devuelto = p.ltv.filter((l) => l.devuelto > 0).map((l) => plata(l.devuelto, l.moneda)).join(' + ');
  const app = f.conexiones.app[0];
  const origen = p.origen;
  return (
    <>
      <div className="neg__cab">
        <div>
          <h2 className="page__title">{nombreDe(p)}</h2>
          <p className="muted neg__mail">{[p.email, p.tel].filter(Boolean).join(' · ')}</p>
          <div className="neg__pills"><EstadoPersona p={p} /></div>
        </div>
        <div className="neg__acciones">
          {low?.estado === 'pagado' && !p.profile_id && p.email && <LinkActivar email={p.email} />}
          {p.client_id && <Link className="btn btn--ghost" to={`/admin/clientes/${p.client_id}`}>Ficha de cliente</Link>}
          {p.profile_id && <Link className="btn btn--ghost" to={`/admin/usuarios?u=${p.profile_id}`}>Administrar cuenta</Link>}
        </div>
      </div>

      {p.alertas.length > 0 && (
        <ul className="neg__avisos">
          {p.alertas.map((a) => (
            <li key={a.tipo}><Pill tone={ALERTA[a.tipo].tone}>{ALERTA[a.tipo].label}</Pill><span>{ALERTA[a.tipo].que}</span>{a.at && <span className="muted">{fecha(a.at)}</span>}</li>
          ))}
        </ul>
      )}

      <div className="kpis kpis--4 neg__kpis">
        <Kpi label="LTV" value={ltvTexto(p) ?? 'Sin pagos'} hint={devuelto ? `Ya restados ${devuelto} devueltos` : p.pagos ? `${p.pagos} pago${p.pagos === 1 ? '' : 's'}` : 'No hay pagos registrados'} tone={p.ltv.some((l) => l.ltv > 0) ? 'ok' : undefined} />
        <Kpi label="Último pago" value={p.ultimo_pago ? fecha(p.ultimo_pago) : '—'} hint={p.primer_pago && p.pagos > 1 ? `El primero, ${fecha(p.primer_pago)}` : undefined} />
        {vivo && low.renueva
          ? <Kpi label={low.cancela ? 'Termina' : 'Próxima renovación'} value={fecha(low.renueva)} hint={low.cancela ? 'Pidió la baja' : low.renueva_estimada ? 'Estimada: 4 semanas después del último pago' : 'Según Whop'} />
          : <Kpi label="Próxima cuota" value={p.mentoria?.proxima ? fecha(p.mentoria.proxima) : '—'} tone={p.mentoria?.vencidas ? 'warn' : undefined} hint={p.mentoria?.vencidas ? `${p.mentoria.vencidas} vencida${p.mentoria.vencidas === 1 ? '' : 's'}` : undefined} />}
        <Kpi label="Última actividad" value={p.profile_id ? relativeTime(p.ultima_actividad) : 'Sin cuenta'} hint={p.uso.mensajes ? `${p.uso.mensajes} mensajes a los agentes` : undefined} />
      </div>

      <div className="neg__grilla">
        <section className="glass panel">
          <h3 className="panel__title">Plan y acceso</h3>
          <Datos filas={[
            ...(low ? [
              ['Low ticket', planLabel(low.plan)],
              ['Estado', low.estado === 'activado' ? `Activo desde el ${fecha(low.activado)}` : low.estado === 'pagado' ? 'Pagó y todavía no creó su cuenta' : low.estado === 'baja' ? (low.baja_at ? `Baja el ${fecha(low.baja_at)}` : 'Baja') : null],
              ['En Whop', membresiaLabel(low.membresia)],
            ] as [string, ReactNode][] : []),
            ...(p.mentoria ? [['Mentoría', p.mentoria.programa ?? '—'], ['Cliente', `${p.mentoria.estado} desde el ${fecha(p.mentoria.desde)}`]] as [string, ReactNode][] : []),
            ['Cuenta del campus', CUENTA[p.cuenta]],
            ...(p.cuenta_desde ? [['Cuenta creada', fecha(p.cuenta_desde)]] as [string, ReactNode][] : []),
            ...(p.profile_id ? [['Onboarding', p.onboarding === 'completo' ? 'Completo' : p.onboarding === 'en_curso' ? 'A medio hacer' : 'Sin empezar']] as [string, ReactNode][] : []),
          ]} />
        </section>

        <section className="glass panel">
          <h3 className="panel__title">De dónde vino</h3>
          <Datos filas={[
            ['Landing', origen.landing ? LANDING[origen.landing] ?? origen.landing : low ? 'Link directo de Whop' : null],
            ...(origen.titular ? [['Titular', `Versión ${origen.titular.slice(1)}`]] as [string, ReactNode][] : []),
            ...(origen.venta ? [['Anuncio', <>{nombreOrigen(origen.venta)}<span className="neg__sub">{detalleOrigen(origen.venta)}</span></>]] as [string, ReactNode][] : [['Fuente', origen.fuente]] as [string, ReactNode][]),
            ...(origen.lanzamiento ? [['Lanzamiento', origen.lanzamiento]] as [string, ReactNode][] : []),
          ]} />
        </section>

        <section className="glass panel">
          <h3 className="panel__title">Conexiones</h3>
          <dl className="kv">
            {CONEXIONES.map((c) => {
              const v = f.conexiones.verificadas[c];
              const sub = c === 'shopify' && f.conexiones.shopify ? f.conexiones.shopify.nombre ?? f.conexiones.shopify.tienda
                : c === 'meta' && f.conexiones.meta ? [f.conexiones.meta.cuenta, f.conexiones.meta.moneda].filter(Boolean).join(' · ')
                : app?.conexiones[c] && p.conexiones[c] !== 'conectado' ? `En la app: ${APP_ESTADO[app.conexiones[c]] ?? app.conexiones[c]}`
                : v?.verificada ? `Verificada ${relativeTime(v.verificada).toLowerCase()}` : null;
              return <div key={c} className="kv__row"><dt>{CONEXION[c]}{sub && <span className="neg__sub">{sub}</span>}</dt><dd><EstadoCx e={p.conexiones[c]} /></dd></div>;
            })}
          </dl>
        </section>

        <section className="glass panel">
          <h3 className="panel__title">App de escritorio</h3>
          {f.conexiones.app.length ? (
            <Datos filas={f.conexiones.app.flatMap((i) => [
              [i.sistema === 'win' ? 'Windows' : i.sistema === 'mac' ? 'Mac' : 'Otro sistema', `Versión ${i.version ?? 'sin datos'}${i.canal === 'prueba' ? ' (de prueba)' : ''}`],
              ['La abrió por última vez', relativeTime(i.ultima)],
            ] as [string, ReactNode][])} />
          ) : <p className="muted">{p.app.bajadas ? 'La bajó, pero todavía no la vimos abierta.' : p.app.pedidas ? 'Pidió el link y no llegó a bajarla.' : 'Todavía no la bajó.'}</p>}
          {f.descargas.length > 0 && (
            <ul className="mini-list">
              {f.descargas.slice(0, 5).map((d) => <li key={d.at} className="mini-list__item"><span>{osLabel(d.os)} {d.version}{!d.usada && <span className="muted"> · no usó el link</span>}</span><span className="muted">{fmtDateTime(d.at)}</span></li>)}
            </ul>
          )}
        </section>

        <section className="glass panel">
          <h3 className="panel__title">Avance · {p.avance.hechas} de {p.avance.total} lecciones</h3>
          {f.modulos.length ? f.modulos.map((m) => (
            <div key={m.titulo} className="neg__mod"><div><span>{m.titulo}</span><span className="muted">{m.hechas}/{m.total}</span></div><ProgressBar percent={Math.round((m.hechas / m.total) * 100)} /></div>
          )) : <p className="muted">Sin módulos habilitados.</p>}
        </section>

        <section className="glass panel">
          <h3 className="panel__title">Tests</h3>
          {!f.tests.length && <p className="muted">Todavía no empezó ninguno.</p>}
          {f.tests.map((t) => (
            <div key={t.creado} className="neg__test">
              <div><strong>{t.nombre}</strong>{t.archivado && <Pill tone="muted">Archivado</Pill>}</div>
              <span className="muted">{t.producto || 'Sin producto todavía'} · en {pasoLabel(t.paso)} · {fecha(t.creado)}</span>
              {t.pasos.length > 0 && <div className="neg__pills">{t.pasos.map((s) => <Pill key={s.paso} tone={s.estado === 'listo' ? 'ok' : s.estado === 'esperando' ? 'warn' : 'muted'}>{pasoLabel(s.paso)}: {PASO_ESTADO[s.estado] ?? s.estado}</Pill>)}</div>}
            </div>
          ))}
        </section>
      </div>

      <section className="glass panel neg__sec">
        <h3 className="panel__title">Pagos</h3>
        {!f.pagos.length ? <p className="muted">No hay pagos registrados.</p> : (
          <div className="neg__tabla"><table className="table">
            <thead><tr><th>Fecha</th><th>Qué pagó</th><th>Medio</th><th>Monto</th><th>Devuelto</th><th>Comisión de Whop</th></tr></thead>
            <tbody>
              {f.pagos.map((g) => (
                <tr key={g.id}>
                  <td data-l="Fecha">{fecha(g.at)}</td>
                  <td data-l="Qué pagó">{g.concepto}{g.origen === 'low_ticket' && <div className="cell-sub">{g.motivo === 'subscription_create' ? 'Primera compra' : g.motivo === 'subscription_cycle' ? 'Renovación' : 'Low ticket'}</div>}{g.duplicado && <div className="cell-sub">Ya está cargado como cuota: no suma dos veces</div>}</td>
                  <td data-l="Medio">{g.medio ? MEDIO[g.medio] ?? g.medio : '—'}</td>
                  <td data-l="Monto"><strong>{plata(g.monto, g.moneda)}</strong></td>
                  <td data-l="Devuelto">{g.devuelto > 0 ? <>{plata(g.devuelto, g.moneda)}{g.devuelto_at && <div className="cell-sub">{fecha(g.devuelto_at)}</div>}</> : g.origen !== 'mentoria' && !fuentes.reembolsos ? <span className="muted">Sin datos</span> : '—'}{g.disputa && <div className="cell-sub">Contracargo: {disputaLabel(g.disputa)}</div>}</td>
                  <td data-l="Comisión de Whop">{g.comision != null ? plata(g.comision, g.moneda) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {f.rechazos.length > 0 && (
          <>
            <h4 className="section-title section-title--sm">Intentos rechazados</h4>
            <ul className="mini-list">{f.rechazos.map((x, i) => <li key={i} className="mini-list__item"><span>{x.monto != null ? plata(x.monto, x.moneda) : 'Pago'} <span className="muted">· {x.motivo ?? 'sin motivo'}{x.resuelto_at ? ' · después pagó' : ''}</span></span><span className="muted">{fmtDateTime(x.at)}</span></li>)}</ul>
          </>
        )}
        {f.cuotas.length > 0 && (
          <>
            <h4 className="section-title section-title--sm">Cuotas por cobrar</h4>
            <ul className="mini-list">{f.cuotas.map((c, i) => {
              const vencida = !!c.vence && new Date(`${c.vence}T23:59:59`) < new Date();
              return <li key={i} className="mini-list__item"><span>{c.n ? `Cuota ${c.n}` : 'Cuota'} · {plata(c.monto, c.moneda)} {vencida && <Pill tone="warn">Vencida</Pill>}</span><span className="muted">{c.vence ? fecha(c.vence) : 'Sin fecha'}</span></li>;
            })}</ul>
          </>
        )}
      </section>

      {f.recorrido.length > 0 && (
        <section className="glass panel neg__sec">
          <h3 className="panel__title">Su recorrido en las landings</h3>
          <ul className="mini-list">
            {f.recorrido.slice(-12).map((e, i) => (
              <li key={i} className="mini-list__item"><span>{e.evento === 'visita' ? 'Entró a' : e.evento === 'oferta' ? 'Llegó a la oferta de' : 'Tocó comprar en'} {LANDING[e.landing] ?? e.landing}{e.plan ? <span className="muted"> · {planLabel(e.plan)}</span> : null}</span><span className="muted">{fmtDateTime(e.at)}</span></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Para quien pagó y perdió la página de activación: copia su link personal. El código no se muestra. */
function LinkActivar({ email }: { email: string }) {
  const [texto, setTexto] = useState('Copiar link para activar');
  const copiar = async () => {
    try {
      const { data, error } = await supabase.from('whop_access').select('claim')
        .eq('status', 'pagado').ilike('email', email.replace(/[\\%_]/g, '\\$&')).order('paid_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      if (error || !data) throw new Error();
      await navigator.clipboard.writeText(`${CAMPUS_URL || 'https://genesis-platform-pi.vercel.app'}/activar?c=${encodeURIComponent(data.claim)}`);
      setTexto('Link copiado');
    } catch {
      setTexto('No se pudo copiar');
    }
    setTimeout(() => setTexto('Copiar link para activar'), 2500);
  };
  return <button type="button" className="btn btn--primary" onClick={copiar} title="Es personal: mandáselo solo a quien pagó">{texto}</button>;
}
