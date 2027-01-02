// Las conexiones que hace Claude por el alumno, desde la app de escritorio (versión 0.2 o más nueva).
//
// Cada conexión dice qué hace Claude y qué hace el alumno ("Te toca"). Lo que hace la app arranca con un
// botón del alumno (ese es el permiso) y lo que crea algo en una cuenta suya se confirma además en una
// ventana de la app. Contraseñas, códigos, aceptar términos y pagar los hace siempre el alumno, en la página
// de cada plataforma.
import { useCallback, useEffect, useState } from 'react';
import { connectStore } from '../store/api';
import { desktop,
  desktopConexiones,
  desktopFabrica,
  desktopShopify,
  type ConexionesEstado,
  type ConexionesEvento,
  type FabricaStatus,
  type PaginaConexion,
} from './desktop';

const limpio = (e: unknown) =>
  e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);

/** El estado de las conexiones en la app y lo que va pasando (Fábrica, Shopify, Meta). */
export function useConexiones() {
  const cx = desktopConexiones();
  const [estado, setEstado] = useState<ConexionesEstado | null>(null);
  const [evento, setEvento] = useState<ConexionesEvento | null>(null);
  const [error, setError] = useState('');
  const refrescar = useCallback(
    async (forzar = false) => {
      if (!cx) return null;
      try {
        const e = await cx.estado(forzar);
        setEstado(e);
        setError('');
        return e;
      } catch (err) {
        setError(limpio(err));
        return null;
      }
    },
    [cx],
  );
  useEffect(() => {
    void refrescar();
    if (!cx) return;
    const off = cx.onEvent(setEvento);
    const alVolver = () => void refrescar();
    window.addEventListener('focus', alVolver);
    return () => {
      off();
      window.removeEventListener('focus', alVolver);
    };
  }, [cx, refrescar]);
  return { disponible: Boolean(cx), estado, evento, error, refrescar, abrir: (p: PaginaConexion) => cx?.abrir(p) };
}

export function TeToca({ children }: { children: React.ReactNode }) {
  return (
    <p className="tbx__toca">
      <span className="tbx__badge">Te toca</span> {children}
    </p>
  );
}

export function LoHaceClaude({ children }: { children: React.ReactNode }) {
  return (
    <p className="tbx__claude">
      <span className="tbx__badge tbx__badge--claude">Claude</span> {children}
    </p>
  );
}

// ---------- Meta: el conector oficial en la cuenta de Claude ----------
export function MetaConector({ onVerificado }: { onVerificado: (ok: boolean, detalle?: Record<string, unknown>) => Promise<void> }) {
  const { disponible, estado, refrescar, abrir } = useConexiones();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!disponible) return <p className="tbt__pending">Esto se hace desde la app de escritorio de Genesis, versión 0.4 o más nueva.</p>;
  const verificar = async () => {
    setBusy(true);
    setMsg('');
    try {
      const e = await refrescar(true);
      const m = e?.meta;
      if (!m) throw new Error('La app no contestó.');
      if (m.estado === 'conectado') {
        await onVerificado(true, { via: 'conector', nombre: m.nombre, puedeSubir: m.puedeSubir });
        setMsg(m.puedeSubir ? 'Listo: tu Claude tiene el conector de Meta.' : 'Tu Claude tiene el conector de Meta, pero Meta todavía no le habilita crear anuncios en tu cuenta. Leer ya anda; subir llega cuando Meta lo habilite.');
      } else {
        await onVerificado(false);
        setMsg(
          m.estado === 'falta-login'
            ? 'El conector está agregado, pero falta tocar Conectar e iniciar sesión con Facebook.'
            : m.estado === 'sin-claudeai'
              ? 'Tu Claude no está iniciado con una cuenta de claude.ai (por ejemplo, usa una API key). Los conectores necesitan la cuenta.'
              : m.estado === 'no-esta'
                ? 'Todavía no encuentro el conector de Meta en tu cuenta de Claude. Seguí los pasos y volvé a verificar.'
                : `No pude revisar los conectores: ${m.mensaje ?? 'sin detalle'}.`,
        );
      }
    } catch (err) {
      setMsg(limpio(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tbx">
      <TeToca>Agregar el conector, iniciar sesión con Facebook y elegir tu cuenta. La contraseña y los códigos los escribís en la página de Facebook.</TeToca>
      <div className="tbt__actions">
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void abrir('claude-conectores')}>Abrir los conectores de Claude</button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void navigator.clipboard?.writeText('https://mcp.facebook.com/ads')}>Copiar la dirección</button>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => void verificar()} disabled={busy}>{busy ? 'Revisando…' : 'Verificar'}</button>
      </div>
      {estado?.meta.estado === 'conectado' && !msg && <p className="tbm__ok">Conector de Meta encontrado en tu Claude.</p>}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
    </div>
  );
}

// ---------- Fábrica: la que viene con la app y las claves del alumno ----------
export function FabricaPreparar({ onListo }: { onListo: (st: FabricaStatus) => void }) {
  const fab = desktopFabrica();
  const { evento } = useConexiones();
  const [st, setSt] = useState<FabricaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    fab?.status().then(setSt).catch(() => setSt(null));
  }, [fab]);
  if (!fab?.preparar) return null;
  const avance = evento && 'origen' in evento && evento.origen === 'fabrica' ? evento.detalle : null;
  const preparar = async () => {
    setBusy(true);
    setMsg('');
    try {
      const s = await fab.preparar!();
      setSt(s);
      onListo(s);
      setMsg('La Fábrica está lista en esta compu.');
    } catch (e) {
      setMsg(limpio(e));
    } finally {
      setBusy(false);
    }
  };
  const necesita = !st?.instalada || st.actualizable;
  return (
    <div className="tbx">
      {st?.instalada && !st.incluida && st.appLaTrae && (
        <p className="tbt__pending">
          Estás usando una Fábrica instalada a mano ({st.ruta}).{' '}
          <button type="button" className="link-btn" onClick={() => fab.usarIncluida?.().then(setSt)}>Usar la que viene con la app</button>
        </p>
      )}
      {necesita && st?.appLaTrae !== false && (
        <>
          <LoHaceClaude>La app copia la Fábrica a tu compu e instala el motor de edición. Sin GitHub ni Node.</LoHaceClaude>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void preparar()} disabled={busy}>
            {busy ? 'Preparando…' : st?.actualizable ? 'Actualizar la Fábrica' : 'Preparar la Fábrica'}
          </button>
          {busy && avance && <p className="tbt__msg">{avance}</p>}
        </>
      )}
      {st?.instalada && !st.actualizable && <p className="tbm__ok">Fábrica {st.version ?? ''} lista{st.incluida ? ' (la que viene con la app)' : ''}.</p>}
      {st?.instalada && (
        <>
          <ClaveSegura nombre="APIMART_API_KEY" etiqueta="Clave de ApiMart" pagina="apimart" cargada={Boolean(st.claves?.APIMART_API_KEY)} onGuardada={setSt} />
          <ClaveSegura nombre="ELEVENLABS_API_KEY" etiqueta="Clave de ElevenLabs" pagina="elevenlabs" cargada={Boolean(st.claves?.ELEVENLABS_API_KEY)} onGuardada={setSt} />
        </>
      )}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
    </div>
  );
}

/** Campo de contraseña para pegar una clave. Se guarda en la Fábrica de la compu y nunca vuelve. */
function ClaveSegura({ nombre, etiqueta, pagina, cargada, onGuardada }: { nombre: 'APIMART_API_KEY' | 'ELEVENLABS_API_KEY'; etiqueta: string; pagina: PaginaConexion; cargada: boolean; onGuardada: (s: FabricaStatus) => void }) {
  const fab = desktopFabrica();
  const cx = desktopConexiones();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!fab?.guardarClave) return null;
  const guardar = async () => {
    setBusy(true);
    setMsg('');
    try {
      const s = await fab.guardarClave!(nombre, v.trim());
      setV('');
      onGuardada(s);
      setMsg('Guardada en tu compu.');
    } catch (e) {
      setMsg(limpio(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="tbm__row" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
      <span className="muted">{etiqueta}{cargada ? ' · cargada' : ''}</span>
      <input className="field" type="password" autoComplete="off" spellCheck={false} value={v} onChange={(e) => setV(e.target.value)} placeholder={cargada ? 'Pegá una nueva para reemplazarla' : 'Pegala acá, nunca en un chat'} aria-label={etiqueta} />
      <button type="submit" className="btn btn--primary btn--sm" disabled={busy || v.trim().length < 20}>{busy ? 'Guardando…' : 'Guardar'}</button>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => void cx?.abrir(pagina)}>Abrir {etiqueta.replace('Clave de ', '')}</button>
      {msg && <span className="tbt__msg">{msg}</span>}
    </form>
  );
}

// ---------- Shopify con su herramienta oficial ----------
type PasoShopify = 'inicio' | 'login' | 'elegir' | 'creando' | 'instalar' | 'listo';

export function ShopifyAuto({ onConectada }: { onConectada: () => Promise<void> }) {
  const sh = desktopShopify();
  const { evento } = useConexiones();
  const [paso, setPaso] = useState<PasoShopify>('inicio');
  const [orgs, setOrgs] = useState<Array<{ id: string; nombre: string }>>([]);
  const [org, setOrg] = useState('');
  const [tiendas, setTiendas] = useState<Array<{ dominio: string; nombre: string }>>([]);
  const [tienda, setTienda] = useState('');
  const [app, setApp] = useState<{ clientId: string; secret: string; tienda: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!org || !sh) return;
    sh.tiendas(org).then((t) => {
      setTiendas(t);
      setTienda(t.length === 1 ? t[0].dominio : '');
    }).catch((e) => {
      const m = limpio(e);
      setMsg(m);
      if (/Tocá Conectar Shopify/.test(m)) setPaso('inicio');
    });
  }, [org, sh]);
  if (!sh) return null;
  const avance = evento && 'origen' in evento && evento.origen === 'shopify' ? evento : null;
  const otraCuenta = () => {
    setOrgs([]);
    setOrg('');
    setTiendas([]);
    setTienda('');
    setMsg('');
    setPaso('inicio');
  };
  // Que siempre quede un botón para seguir: sin sesión se vuelve a empezar, y si falló crear la app, a elegir.
  const fallo = (e: unknown) => {
    const m = limpio(e);
    if (/Tocá Conectar Shopify/.test(m)) otraCuenta();
    else setPaso((p) => (p === 'login' ? 'inicio' : p === 'creando' ? 'elegir' : p));
    // Las versiones de la app hasta la 1.0.2 no podían terminar la conexión con Shopify: se arregla actualizando.
    setMsg(/Authorization is required to continue|Failed to prompt|No authenticated account/i.test(m) ? 'Tu app necesita la última actualización para conectar Shopify. Cerrala y abrila de nuevo, y tocá Conectar Shopify otra vez.' : m);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      fallo(e);
    } finally {
      setBusy(false);
    }
  };
  const login = () =>
    run(async () => {
      setPaso('login');
      await sh.login();
      const o = await sh.organizaciones();
      setOrgs(o);
      if (o.length === 1) setOrg(o[0].id);
      setPaso('elegir');
    });
  const crear = () =>
    run(async () => {
      setPaso('creando');
      const r = await sh.crearApp(org, tienda);
      if (r.cancelado || !r.clientId || !r.secret) {
        setPaso('elegir');
        return;
      }
      setApp({ clientId: r.clientId, secret: r.secret, tienda: r.tienda ?? tienda });
      await sh.abrirInstalar();
      setPaso('instalar');
    });
  const conectar = () =>
    run(async () => {
      if (!app) return;
      const r = await connectStore(app.tienda, app.clientId, app.secret);
      if (!r.ok) throw new Error(r.error ?? 'Shopify todavía no deja conectar la tienda. Revisá que hayas tocado Instalar y probá de nuevo.');
      setApp(null);
      setPaso('listo');
      await onConectada();
    });
  return (
    <div className="tbx">
      {paso === 'inicio' && (
        <>
          <LoHaceClaude>Crea la app Genesis Campus en tu Shopify con la herramienta oficial de Shopify, le pone los permisos y conecta tu tienda.</LoHaceClaude>
          <TeToca>Iniciar sesión en Shopify y tocar Instalar en tu tienda.</TeToca>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => void login()} disabled={busy}>Conectar Shopify</button>
        </>
      )}
      {paso === 'login' && (avance?.paso === 'login' && avance.url ? (
        <>
          <TeToca>
            Iniciá sesión en la página de Shopify que se abrió en tu navegador.
            {avance.codigo ? ` Si te pide un código, es ${avance.codigo}.` : ''} Cuando termines, volvé acá: la app sigue sola.
          </TeToca>
          <div className="tbt__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { if (avance?.url) window.open(avance.url, '_blank'); }}>No se abrió, abrir Shopify</button>
          </div>
        </>
      ) : (
        <p className="tbt__msg" role="status">
          {avance?.paso === 'instalando' ? avance.detalle : 'Preparando la conexión con Shopify…'} Cuando esté lista se abre Shopify en tu navegador.
        </p>
      ))}
      {paso === 'elegir' && (
        <form className="tbm__row" onSubmit={(e) => { e.preventDefault(); void crear(); }}>
          <select className="field" value={org} onChange={(e) => setOrg(e.target.value)} aria-label="Organización de Shopify">
            <option value="">Elegí la organización</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
          </select>
          <select className="field" value={tienda} onChange={(e) => setTienda(e.target.value)} aria-label="Tienda" disabled={!org}>
            <option value="">Elegí la tienda</option>
            {tiendas.map((t) => <option key={t.dominio} value={t.dominio}>{t.nombre || t.dominio}</option>)}
          </select>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !org || !tienda}>Crear la app</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={otraCuenta} disabled={busy}>Usar otra cuenta</button>
        </form>
      )}
      {paso === 'creando' && <p className="tbt__msg">{avance?.detalle ?? 'Creando la app en tu Shopify…'}</p>}
      {paso === 'instalar' && (
        <>
          <TeToca>En la página de Shopify que se abrió, revisá los permisos y tocá Instalar. Después volvé y tocá "Ya la instalé".</TeToca>
          <div className="tbt__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => void conectar()} disabled={busy}>{busy ? 'Conectando…' : 'Ya la instalé'}</button>
            {app && <button type="button" className="btn btn--ghost btn--sm" onClick={() => void sh.abrirInstalar()}>Abrir de nuevo</button>}
          </div>
        </>
      )}
      {paso === 'listo' && <p className="tbm__ok">Tu tienda quedó conectada al campus.</p>}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
    </div>
  );
}

// ---------- el asistente de primera vez ----------
type Fila = { id: string; titulo: string; ok: boolean; claude: string; vos: string };

/**
 * Arriba de Configuración: las cuatro conexiones que hace Claude, en orden, con lo que falta. El alumno
 * abre cada una con un toque; los pasos detallados están en los tutoriales de abajo.
 */
export function Asistente({ onAbrir }: { onAbrir: (tutorial: string) => void }) {
  const { disponible, estado, error } = useConexiones();
  if (!disponible) return null;
  const filas: Fila[] = [
    { id: 'claude', titulo: 'Claude', ok: Boolean(estado?.claude.connected), claude: 'Corre todos los agentes con tu plan.', vos: 'Iniciar sesión con tu cuenta de Claude.' },
    { id: 'meta-conector', titulo: 'Meta', ok: estado?.meta.estado === 'conectado', claude: 'Lee tu cuenta y sube los conjuntos en pausa cuando vos lo confirmás.', vos: 'Agregar el conector e iniciar sesión con Facebook.' },
    { id: 'shopify', titulo: 'Shopify', ok: Boolean(estado?.shopify.appCreada), claude: 'Crea la app con sus permisos y conecta tu tienda.', vos: 'Iniciar sesión en Shopify y tocar Instalar.' },
    { id: 'fabrica', titulo: 'Fábrica', ok: Boolean(estado?.fabrica.instalada && estado.fabrica.claves?.APIMART_API_KEY && estado.fabrica.claves?.ELEVENLABS_API_KEY), claude: 'Instala y prende la Fábrica en tu compu.', vos: 'Abrir ApiMart y ElevenLabs y pegar sus claves.' },
  ];
  const listos = filas.filter((f) => f.ok).length;
  return (
    <section className="tbx-asis" aria-label="Conexiones">
      <p className="tbt__count"><strong>{listos} de {filas.length}</strong> conexiones listas. Claude hace lo que puede; vos solo lo que te toca.</p>
      <ul className="tbx-asis__list">
        {filas.map((f) => (
          <li key={f.id} className={`tbx-asis__item${f.ok ? ' is-done' : ''}`}>
            <span className="tbt__mark" aria-hidden="true">{f.ok ? '✓' : ''}</span>
            <span className="tbx-asis__txt">
              <strong>{f.titulo}</strong>
              <small><span className="tbx__badge tbx__badge--claude">Claude</span> {f.claude}</small>
              {!f.ok && <small><span className="tbx__badge">Te toca</span> {f.vos}</small>}
            </span>
            {!f.ok && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onAbrir(f.id)}>Empezar</button>}
          </li>
        ))}
      </ul>
      {error && <p className="tbt__msg">{error}</p>}
    </section>
  );
}

// ---------- Configuración como resumen: qué está conectado y en qué paso se conecta lo que falta ----------
export function ResumenConexiones({
  filas,
  onIr,
}: {
  filas: Array<{ id: string; titulo: string; ok: boolean; paso: string | null; irA: string | null }>;
  onIr: (agente: string) => void;
}) {
  const listos = filas.filter((f) => f.ok).length;
  return (
    <div className="tbx-asis">
      <p className="tbt__count">
        <strong>{listos} de {filas.length}</strong> listos. Cada cosa se conecta en el paso que la usa: no hace falta hacerlo ahora.
      </p>
      <ul className="tbx-asis__list">
        {filas.map((f) => (
          <li key={f.id} className={`tbx-asis__item${f.ok ? ' is-done' : ''}`}>
            <span className="tbt__mark" aria-hidden="true">{f.ok ? '✓' : ''}</span>
            <span className="tbx-asis__txt">
              <strong>{f.titulo}</strong>
              <small>{f.ok ? 'Conectado' : f.paso ? `Se conecta en ${f.paso}` : 'Pendiente'}</small>
            </span>
            {!f.ok && f.irA && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onIr(f.irA!)}>Ir al paso</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Al entrar al Test Builder: lo único que se pide de entrada es iniciar sesión con Claude. */
/** Estado en vivo del inicio de sesión de Claude en la app: true, false, o null si todavía no se sabe o no es la app. */
export function useClaudeOk(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    const ia = desktop();
    if (!ia) return;
    const revisar = () => ia.status().then((s) => setOk(!!s.connected)).catch(() => setOk(false));
    void revisar();
    window.addEventListener('focus', revisar);
    const soltar = ia.onChange?.(revisar);
    return () => { window.removeEventListener('focus', revisar); soltar?.(); };
  }, []);
  return ok;
}

export function LoginClaude() {
  const abrir = () => desktop()?.openSettings();
  return (
    <div className="ia__notice tbx-login">
      <span><span className="tbx__badge">Te toca</span> Conectá tu cuenta de Claude: es con lo que trabajan los agentes.</span>
      <button type="button" className="btn btn--primary btn--sm" onClick={() => void abrir()}>Conectar mi Claude</button>
    </div>
  );
}
