import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ArrowRight } from '../components/Icons';
import { REQUEST_ACCESS_URL } from '../config';
import { isSupabaseConfigured } from '../lib/supabase';

export default function LoginPage({ title = 'Entrá al campus' }: { title?: string }) {
  const { session, loading: authLoading, login, sendPasswordReset } = useAuth();
  const location = useLocation();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? '/';
  if (!authLoading && session) return <Navigate to={from} replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!isSupabaseConfigured) return setError('Falta configurar Supabase (.env)');
    if (!email || (mode === 'login' && !password)) {
      return setError(mode === 'login' ? 'Completá email y contraseña' : 'Ingresá tu email');
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await sendPasswordReset(email);
        setInfo('Si el email está registrado, te llegará un link para crear una nueva contraseña.');
      }
    } catch {
      setError(mode === 'login' ? 'Email o contraseña incorrectos' : 'No pudimos enviar el email. Probá de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'reset' : 'login');
    setError('');
    setInfo('');
  };

  const isLogin = mode === 'login';

  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={onSubmit} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">{isLogin ? title : 'Recuperá tu contraseña'}</h1>
          <p className="login__sub">
            {isLogin ? 'Con el email y la contraseña que te pasó el equipo.' : 'Te mandamos un link para que elijas una nueva.'}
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
            autoFocus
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
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        <p className={info ? 'login__info' : 'login__error'} role={error ? 'alert' : 'status'}>{error || info}</p>
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={loading}>
          {loading ? <span className="spinner spinner--on-accent" /> : <>{isLogin ? 'Ingresar' : 'Enviar link'} <ArrowRight width={16} height={16} /></>}
        </button>
        {!isLogin && (
          <button type="button" className="login__link login__back" onClick={switchMode}>Volver a ingresar</button>
        )}
        <p className="login__foot">
          ¿Todavía no sos alumno? <a className="login__request" href={REQUEST_ACCESS_URL}>Solicitar acceso</a>
        </p>
      </form>
    </div>
  );
}
