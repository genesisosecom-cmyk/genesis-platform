import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ArrowRight } from '../components/Icons';
import Soporte from '../components/Soporte';
import { EN_LA_APP } from '../lib/enLaApp';
import { isSupabaseConfigured } from '../lib/supabase';

const LP = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp`;

/**
 * Mail para cambiar la contraseña. Si los mails de acceso están prendidos (función `lp`, correos.ts) sale por ahí;
 * si no, por Supabase, que sin un remitente propio solo le llega al equipo. false: no se pudo mandar.
 */
async function pedirClave(email: string, porSupabase: (email: string) => Promise<void>) {
  try {
    const r = await fetch(`${LP}/recuperar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    if (r.ok) return true;
  } catch {
    // sin respuesta: se prueba por Supabase
  }
  return porSupabase(email).then(() => true, () => false);
}

/** Sin título es el login del campus; el admin le pasa el suyo. */
export default function LoginPage({ title }: { title?: string }) {
  const campus = !title;
  const { session, profile, loading: authLoading, login, sendPasswordReset } = useAuth();
  const location = useLocation();
  const llega = location.state as { from?: string; email?: string; compra?: boolean } | null;
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState(llega?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [sinMail, setSinMail] = useState(false);

  const from = llega?.from ?? '/';
  if (!authLoading && session) {
    // El comprador que pagó desde el celular entra después desde su compu: lo que le falta es la app.
    const aLaApp = campus && !EN_LA_APP && from === '/' && Boolean(profile?.active && profile.plan);
    return <Navigate to={aLaApp ? '/descargar' : from} replace />;
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSinMail(false);
    if (!isSupabaseConfigured) return setError('Falta configurar Supabase (.env)');
    if (!email || (mode === 'login' && !password)) {
      return setError(mode === 'login' ? 'Completá email y contraseña' : 'Ingresá tu email');
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        if (await pedirClave(email.trim(), sendPasswordReset)) setInfo('Si el mail está registrado, te llega un link para elegir una nueva. Mirá también en correo no deseado.');
        else setSinMail(true);
      }
    } catch (e) {
      // Sin conexión (o con el servidor caído) no es la contraseña: Supabase lo marca con este nombre.
      const sinRed = !navigator.onLine || (e as { name?: string } | null)?.name === 'AuthRetryableFetchError';
      if (sinRed) setError('No pudimos conectarnos. Revisá tu internet y probá de nuevo.');
      else setError(mode === 'login' ? 'Email o contraseña incorrectos' : 'No pudimos enviar el email. Probá de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'reset' : 'login');
    setError('');
    setInfo('');
    setSinMail(false);
  };

  const isLogin = mode === 'login';

  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={onSubmit} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">{isLogin ? title ?? 'Entrá al campus' : 'Recuperá tu contraseña'}</h1>
          <p className="login__sub">
            {isLogin ? (llega?.compra ? 'Con la contraseña que elegiste al comprar. Después bajás la app.' : 'Con tu mail y tu contraseña.') : 'Te mandamos un link para que elijas una nueva.'}
          </p>
        </header>
        <label className="login__field">
          <span>Email</span>
          <input
            className="field"
            type="email"
            placeholder="vos@email.com"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus={!email}
          />
        </label>
        {isLogin && (
          <label className="login__field">
            <span className="login__label-row">
              Contraseña
              <button type="button" className="login__link" onClick={switchMode}>¿La olvidaste?</button>
            </span>
            <input
              className="field"
              type="password"
              autoComplete="current-password"
              value={password}
              autoFocus={Boolean(llega?.email)}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        <p className={info ? 'login__info' : 'login__error'} role={error ? 'alert' : 'status'}>{error || info}</p>
        {sinMail && (
          <div role="alert">
            <p className="login__error">Ahora no podemos mandar el link a ese mail.</p>
            <Soporte antes="Te cambiamos la contraseña nosotros." mensaje="Hola, me olvidé la contraseña de Genesis." />
          </div>
        )}
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={loading}>
          {loading ? <span className="spinner spinner--on-accent" /> : <>{isLogin ? 'Ingresar' : 'Enviar link'} <ArrowRight width={16} height={16} /></>}
        </button>
        {!isLogin && (
          <button type="button" className="login__link login__back" onClick={switchMode}>Volver a ingresar</button>
        )}
        {campus && (
          <p className="login__foot">
            ¿Compraste y no elegiste tu contraseña? <a className="login__request" href="/activar">Activá tu compra</a>
          </p>
        )}
      </form>
    </div>
  );
}
