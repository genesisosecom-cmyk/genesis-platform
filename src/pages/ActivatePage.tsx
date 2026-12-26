import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { ArrowRight } from '../components/Icons';
import FullScreenMessage from '../components/FullScreenMessage';

// Vuelta del checkout de Whop (/activar?c=<código>): el comprador del low ticket elige su contraseña
// y entra al campus. El código lo arma la función `lp` en cada checkout y viaja en la metadata del pago.
const API = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp/activar`;
type Status = 'cargando' | 'pendiente' | 'listo' | 'existe' | 'usado' | 'baja' | 'invalido' | 'demora';

export default function ActivatePage() {
  const [params] = useSearchParams();
  const code = params.get('c') ?? '';
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>('cargando');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Whop avisa el pago unos segundos después de la compra: se consulta cada 3 s durante 2 minutos.
  useEffect(() => {
    if (!code) return setStatus('invalido');
    let alive = true;
    let tries = 0;
    const check = async () => {
      try {
        const r = await fetch(`${API}?c=${encodeURIComponent(code)}`);
        const d = (await r.json()) as { status: Status; email?: string | null };
        if (!alive) return;
        if (d.email) setEmail(d.email);
        if (d.status === 'pendiente') {
          tries += 1;
          if (tries > 40) return setStatus('demora');
          setStatus('pendiente');
          setTimeout(check, 3000);
          return;
        }
        setStatus(d.status);
      } catch {
        if (alive) setTimeout(check, 3000);
      }
    };
    check();
    return () => {
      alive = false;
    };
  }, [code]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) return setError('Escribí tu nombre');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Escribí un mail válido');
    if (password.length < 8) return setError('Mínimo 8 caracteres');
    if (password !== confirm) return setError('Las contraseñas no coinciden');
    setSaving(true);
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ c: code, full_name: fullName.trim(), email: email.trim(), password }),
      });
      const d = (await r.json()) as { ok?: boolean; existing?: boolean; email?: string; error?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || 'No pudimos activar tu acceso');
      if (d.existing) {
        setStatus('existe');
        return;
      }
      const { error: err } = await supabase.auth.signInWithPassword({ email: d.email ?? email.trim(), password });
      if (err) throw new Error('Tu cuenta quedó creada. Entrá con tu mail y tu contraseña.');
      navigate('/descargar?nuevo=1', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos activar tu acceso');
    } finally {
      setSaving(false);
    }
  };

  const toLogin = { label: 'Ir al login', onClick: () => navigate('/login') };
  if (status === 'cargando') return <FullScreenMessage loading />;
  if (status === 'pendiente') {
    return (
      <div className="center-screen">
        <div className="center-screen__box fade-in">
          <span className="spinner" aria-hidden />
          <h1 className="page__title page__title--sm">Confirmando tu pago</h1>
          <p className="muted">Whop nos avisa en unos segundos. No cierres esta página.</p>
        </div>
      </div>
    );
  }
  if (status === 'demora') {
    return (
      <FullScreenMessage
        title="Tu pago está tardando en llegar"
        text="Si ya pagaste, volvé a abrir este mismo link en unos minutos. Si sigue igual, escribinos y te activamos el acceso."
        action={{ label: 'Probar de nuevo', onClick: () => window.location.reload() }}
      />
    );
  }
  if (status === 'invalido') {
    return <FullScreenMessage title="Link incompleto" text="Abrí el link que te llevó al campus después de pagar, o escribinos." action={toLogin} />;
  }
  if (status === 'baja') {
    return <FullScreenMessage title="Tu suscripción no está activa" text="Reactivala desde Whop y tu acceso vuelve solo." action={toLogin} />;
  }
  if (status === 'existe' || status === 'usado') {
    return (
      <FullScreenMessage
        title="Tu acceso ya está activo"
        text={`Entrá con ${email || 'tu mail'} y tu contraseña de siempre.`}
        action={{ label: 'Bajar la app', onClick: () => navigate('/descargar') }}
      />
    );
  }

  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={onSubmit} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">Activá tu acceso</h1>
          <p className="login__sub">Elegí tu contraseña. Después bajás la app y entrás al Fast Roadmap.</p>
        </header>
        <label className="login__field">
          <span>Nombre y apellido</span>
          <input className="field" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoFocus />
        </label>
        <label className="login__field">
          <span>Mail</span>
          <input
            className="field"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            readOnly={status === 'listo' && Boolean(email)}
          />
        </label>
        <label className="login__field">
          <span>Contraseña</span>
          <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="login__field">
          <span>Repetila</span>
          <input className="field" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={saving}>
          {saving ? <span className="spinner spinner--on-accent" /> : <>Activar y seguir <ArrowRight width={16} height={16} /></>}
        </button>
      </form>
    </div>
  );
}
