import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';
import { ArrowRight } from '../components/Icons';
import FullScreenMessage from '../components/FullScreenMessage';
import SeguiEnLaCompu from '../components/SeguiEnLaCompu';
import Soporte from '../components/Soporte';
import { ES_CELULAR } from '../lib/dispositivo';
import { EN_LA_APP } from '../lib/enLaApp';
import { WHOP_COMPRAS_URL } from '../config';

// La vuelta del pago de Whop: /activar?c=<código>&payment_id=<pago> (o &payment=<pago>). El comprador elige su contraseña y sigue a la app.
// El código lo arma la función `lp` en cada checkout y viaja en la metadata del pago. También queda en una cookie, así
// que /activar sin nada sirve para volver desde el mismo navegador si se cerró la pestaña.
const API = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp`;
type Status = 'cargando' | 'pendiente' | 'demora' | 'rechazado' | 'listo' | 'usado' | 'baja' | 'invalido' | 'sin-red';
type Respuesta = { status: Status; c?: string; email?: string | null; plan?: string | null; sumada?: boolean; doble?: boolean };

const cookie = () => /(?:^|;\s*)gz_compra=([\w.-]+)/.exec(document.cookie)?.[1] ?? '';
const CADA = 3000;
const DEMORA = 25; // intentos rápidos (algo más de un minuto); después sigue probando cada 10 segundos

export default function ActivatePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session, logout } = useAuth();
  const enUrl = params.get('c') ?? '';
  // Whop lo llama payment_id cuando se paga en su página y payment cuando el pago está adentro de la nuestra.
  const pago = params.get('payment_id') ?? params.get('payment') ?? '';
  // Si vuelve de pagar se mira solo esa compra; los códigos guardados son para cuando entra sin link.
  const codigos = useMemo(() => enUrl || (pago ? '' : cookie()), [enUrl, pago]);
  const fallo = /fail|error|cancel|declin/i.test(params.get('status') ?? '');

  const [status, setStatus] = useState<Status>('cargando');
  const [compra, setCompra] = useState<Respuesta | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [email, setEmail] = useState('');
  const [otroMail, setOtroMail] = useState(false);
  const [crear, setCrear] = useState(false);
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [ver, setVer] = useState(false);
  const [error, setError] = useState('');
  const [entrar, setEntrar] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!codigos && !pago) return setStatus('invalido');
    let alive = true;
    let timer = 0;
    let tries = 0;
    const check = async () => {
      let espera = CADA;
      try {
        const q = new URLSearchParams();
        if (codigos) q.set('c', codigos);
        if (pago) q.set('p', pago);
        // Whop suele avisar en segundos. Si no, se le pregunta por este pago de vez en cuando.
        if (pago && tries >= 3 && tries % 4 === 3) q.set('v', '1');
        const r = await fetch(`${API}/activar?${q}`, { cache: 'no-store' });
        const d = (await r.json()) as Respuesta;
        if (!alive) return;
        if (!r.ok) throw new Error();
        if (d.status !== 'pendiente') {
          setCompra(d);
          if (d.email) setEmail(d.email);
          return setStatus(d.status);
        }
        tries += 1;
        // Entró sin volver de un pago y ninguna compra guardada se cobró: no hay nada que esperar.
        if (!enUrl && !pago && tries > 2) return setStatus('invalido');
        if (fallo && tries > 2) setStatus('rechazado');
        else setStatus(tries > DEMORA ? 'demora' : 'pendiente');
        if (tries > DEMORA) espera = 10_000;
      } catch {
        if (!alive) return;
        tries += 1;
        if (tries > 3) setStatus((s) => (s === 'cargando' || s === 'sin-red' ? 'sin-red' : s));
      }
      if (tries < 200) timer = window.setTimeout(check, espera);
    };
    check();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [codigos, pago, enUrl, fallo, vuelta]);

  const reintentar = useCallback(() => {
    setStatus('cargando');
    setVuelta((v) => v + 1);
  }, []);
  const codigo = compra?.c ?? enUrl;
  const conCuenta = async () => {
    // Quiere entrar con otra cuenta: si hay una sesión abierta, primero se cierra.
    if (session) await logout();
    navigate('/login', { state: { from: `/activar?c=${codigo}` } });
  };

  const sumar = async () => {
    setError('');
    setSaving(true);
    try {
      const r = await fetch(`${API}/activar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({ c: codigo, sumar: true }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || 'No pudimos sumar la compra. Probá de nuevo.');
      reintentar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos sumar la compra. Probá de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setEntrar(false);
    if (!fullName.trim()) return setError('Escribí tu nombre');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Escribí un mail válido');
    if (password.length < 8) return setError('La contraseña tiene que tener 8 caracteres o más');
    setSaving(true);
    try {
      const r = await fetch(`${API}/activar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ c: codigo, full_name: fullName.trim(), email: email.trim(), password }),
      });
      const d = (await r.json()) as { ok?: boolean; existing?: boolean; email?: string; error?: string; codigo?: string };
      if (d.codigo === 'entrar') setEntrar(true);
      if (d.codigo === 'baja') return setStatus('baja');
      if (!d.ok && d.codigo !== 'usado') throw new Error(d.error || 'No pudimos activar tu acceso. Probá de nuevo.');
      if (d.existing) return reintentar();
      // "usado" también es un doble toque en el botón: la cuenta ya está y la contraseña es esta.
      const { error: err } = await supabase.auth.signInWithPassword({ email: (d.email ?? email).trim(), password });
      if (err) return reintentar();
      navigate('/descargar?nuevo=1', { replace: true });
    } catch (err) {
      setError(err instanceof TypeError ? 'Se cortó la conexión. Probá de nuevo.' : err instanceof Error ? err.message : 'No pudimos activar tu acceso. Probá de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const link = `${window.location.host}/activar`;
  if (status === 'cargando') return <FullScreenMessage loading />;
  if (status === 'pendiente') {
    return (
      <Espera titulo="Confirmando tu pago">
        <p className="muted">Whop nos avisa en unos segundos. Si cerrás esta página, volvé a {link} desde este mismo navegador.</p>
      </Espera>
    );
  }
  if (status === 'demora') {
    return (
      <Espera titulo="Tu pago está tardando en llegar">
        <p className="muted">
          Seguimos esperando la confirmación y esta página avanza sola. No pagues de nuevo. Si la cerrás, volvé a {link} desde este mismo navegador y seguís donde quedaste.
        </p>
        <Soporte antes="¿Pasó más de una hora?" mensaje={`Hola, pagué Genesis y mi acceso no aparece.${pago ? ` Pago: ${pago}` : ''}`} />
      </Espera>
    );
  }
  if (status === 'rechazado') {
    return (
      <FullScreenMessage title="El pago no se completó" text="Whop no pudo hacer el cobro, así que no se activó nada. Podés probar otra vez, con la misma tarjeta o con otra." action={{ label: 'Volver a intentar', onClick: () => window.location.assign('/api/lp/checkout?plan=base') }}>
        <p className="muted">Si tu banco sí te cobró, dejá esta página abierta: avanza sola cuando se confirma.</p>
        <Soporte antes="¿Necesitás una mano?" />
      </FullScreenMessage>
    );
  }
  if (status === 'sin-red') {
    return <FullScreenMessage title="No pudimos buscar tu compra" text="Revisá tu conexión y probá de nuevo. Tu pago no se pierde." action={{ label: 'Probar de nuevo', onClick: reintentar }} />;
  }
  if (status === 'baja') {
    return (
      <FullScreenMessage title="Tu suscripción no está activa" text="Cuando vuelvas a pagarla, tu acceso vuelve solo." action={{ label: 'Ir al login', onClick: () => navigate('/login') }}>
        <a className="login__request" href={WHOP_COMPRAS_URL} target="_blank" rel="noreferrer">Ver mi suscripción en Whop</a>
        <Soporte antes="¿Creés que es un error?" />
      </FullScreenMessage>
    );
  }
  if (status === 'invalido') return <SinCompra onLogin={() => navigate('/login')} />;
  if (status === 'usado' && !compra?.doble && !EN_LA_APP) {
    if (ES_CELULAR) return <SeguiEnLaCompu email={compra?.email ?? session?.user.email ?? ''} token={session?.access_token} codigo={compra?.c} />;
    // Abrió el mail en la compu y ya tenía su contraseña: entra y cae en la descarga.
    if (!session) return <Navigate to="/login" replace state={{ from: '/descargar', email: compra?.email ?? '', compra: !compra?.sumada }} />;
  }
  if (status === 'usado') {
    return (
      <FullScreenMessage
        title={compra?.plan === 'pro' && compra.sumada ? 'Tu plan completo está activo' : 'Tu acceso ya está activo'}
        text={
          session
            ? 'Bajá la app para seguir. Si ya la tenés abierta, cerrala y volvé a abrirla.'
            : `Entrá con ${compra?.email || 'tu mail'} y tu contraseña. Si ya tenés la app abierta, cerrala y volvé a abrirla.`
        }
        action={{ label: session ? 'Bajar la app' : 'Entrar', onClick: () => navigate('/descargar') }}
      >
        {compra?.doble && (
          <p className="dl__notice" role="status">
            Te quedaron dos suscripciones: el plan completo y el de USD 49. Cancelá la de USD 49 en{' '}
            <a className="login__request" href={WHOP_COMPRAS_URL} target="_blank" rel="noreferrer">tu cuenta de Whop</a> para no pagar las dos.
          </p>
        )}
      </FullScreenMessage>
    );
  }

  // Compra lista. Si ya hay una sesión abierta, lo más probable es que quiera sumarla a esa cuenta.
  if (session && !crear) {
    return (
      <div className="login">
        <div className="login__card fade-in">
          <span className="login__brand">Genesis</span>
          <header className="login__head">
            <h1 className="login__title">¿Sumamos la compra a tu cuenta?</h1>
            <p className="login__sub">Estás adentro como {session.user.email}.</p>
          </header>
          {error && <p className="login__error" role="alert">{error}</p>}
          <button className="btn btn--primary btn--lg login__submit" type="button" onClick={sumar} disabled={saving}>
            {saving ? <span className="spinner spinner--on-accent" /> : 'Sumarla a esta cuenta'}
          </button>
          <button className="btn btn--ghost login__submit" type="button" onClick={() => setCrear(true)}>Crear una cuenta nueva</button>
        </div>
      </div>
    );
  }

  const fijo = Boolean(compra?.email) && !otroMail;
  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={onSubmit} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">Elegí tu contraseña</h1>
          <p className="login__sub">Tu pago está confirmado. {ES_CELULAR ? 'Elegila acá y después seguís desde tu computadora, que es donde se instala la app.' : 'Con este mail y esta contraseña entrás al campus y a la app.'}</p>
        </header>
        <label className="login__field">
          <span>Nombre y apellido</span>
          <input className="field" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <div className="login__field">
          <span className="login__label-row">
            <label htmlFor="act-mail">Mail</label>
            {fijo && <button type="button" className="login__link" onClick={() => setOtroMail(true)}>Usar otro</button>}
          </span>
          <input id="act-mail" className="field" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} readOnly={fijo} />
        </div>
        <div className="login__field">
          <span className="login__label-row">
            <label htmlFor="act-clave">Contraseña</label>
            <button type="button" className="login__link" onClick={() => setVer((v) => !v)} aria-pressed={ver}>{ver ? 'Ocultar' : 'Mostrar'}</button>
          </span>
          <input id="act-clave" className="field" type={ver ? 'text' : 'password'} autoComplete="new-password" placeholder="8 caracteres o más" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={saving}>
          {saving ? <span className="spinner spinner--on-accent" /> : <>Activar y seguir <ArrowRight width={16} height={16} /></>}
        </button>
        <p className="login__foot">
          {entrar ? 'Es tu cuenta: ' : '¿Ya tenés cuenta en Genesis? '}
          <button type="button" className="login__link login__request" onClick={conCuenta}>Entrá y sumá la compra</button>
        </p>
      </form>
    </div>
  );
}

function Espera({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="center-screen">
      <div className="center-screen__box fade-in" role="status">
        <span className="spinner" aria-hidden />
        <h1 className="page__title page__title--sm">{titulo}</h1>
        {children}
      </div>
    </div>
  );
}

/** Entró sin link y este navegador no tiene ninguna compra: se le muestran solo las formas de volver que funcionan hoy. */
function SinCompra({ onLogin }: { onLogin: () => void }) {
  const [mails, setMails] = useState(false);
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pedido = useRef(false);

  useEffect(() => {
    if (pedido.current) return;
    pedido.current = true;
    fetch(`${API}/ayuda`).then((r) => r.json()).then((d: { mails?: boolean }) => setMails(d.mails === true)).catch(() => undefined);
  }, []);

  const pedir = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Escribí el mail con el que pagaste');
    setSaving(true);
    try {
      const r = await fetch(`${API}/recuperar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), para: 'compra' }) });
      if (!r.ok) throw new Error();
      setEnviado(true);
    } catch {
      setError('No pudimos mandar el mail. Probá de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={pedir} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">Activá tu compra</h1>
          <p className="login__sub">
            {mails
              ? 'Escribí el mail con el que pagaste y te mandamos el link para seguir. Abrilo en tu computadora.'
              : 'En este navegador no hay ninguna compra. Abrí esta misma página en el celular o la computadora donde pagaste, con el mismo navegador, y la encontramos sola.'}
          </p>
        </header>
        {mails && !enviado && (
          <>
            <label className="login__field">
              <span>Mail</span>
              <input className="field" type="email" inputMode="email" autoComplete="email" placeholder="vos@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <p className="login__error" role="alert">{error}</p>
            <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={saving}>
              {saving ? <span className="spinner spinner--on-accent" /> : 'Mandame el link'}
            </button>
          </>
        )}
        {enviado && <p role="status">Listo. Si hay una compra con ese mail, el link llega en unos minutos. Mirá también en correo no deseado.</p>}
        <Soporte antes="¿No la encontrás?" mensaje="Hola, compré Genesis y no puedo activar mi acceso." />
        <p className="login__foot">
          ¿Ya elegiste tu contraseña? <button type="button" className="login__link login__request" onClick={onLogin}>Entrá al campus</button>
        </p>
      </form>
    </div>
  );
}
