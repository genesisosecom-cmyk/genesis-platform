import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';
import { ArrowRight } from '../components/Icons';
import FullScreenMessage from '../components/FullScreenMessage';

/**
 * Destino del link de "olvidé mi contraseña". El mail trae un código (?t=) que se usa recién al guardar: abrir el link
 * no lo gasta, así que no importa si el correo lo revisa antes. Sin código, es el link de Supabase: ya abrió la sesión.
 */
export default function UpdatePasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const codigo = useSearchParams()[0].get('t') ?? '';
  const [usado, setUsado] = useState(false);
  const [vencido, setVencido] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (loading && !codigo) return <FullScreenMessage loading />;
  if (vencido || (!session && !codigo)) {
    return (
      <FullScreenMessage
        title="Link vencido"
        text="El link para cambiar la contraseña ya no es válido. Pedí uno nuevo desde el login."
        action={{ label: 'Ir al login', onClick: () => navigate('/login') }}
      />
    );
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError('Mínimo 8 caracteres');
    if (password !== confirm) return setError('Las contraseñas no coinciden');
    setError('');
    setSaving(true);
    if (codigo && !usado) {
      const { error: e1 } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: codigo });
      if (e1) {
        setSaving(false);
        // Sin conexión el código no se gastó: puede volver a probar.
        if (e1.name === 'AuthRetryableFetchError') return setError('No pudimos conectarnos. Revisá tu internet y probá de nuevo.');
        return setVencido(true);
      }
      setUsado(true);
    }
    const { error: err } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (err) {
      return setError(
        err.code === 'same_password' ? 'Es la misma contraseña que ya tenías. Elegí otra.'
        : err.code === 'weak_password' ? 'Esa contraseña es muy fácil de adivinar. Probá con otra.'
        : 'No pudimos guardar tu contraseña. Pedí un link nuevo desde el login.',
      );
    }
    // El login decide a dónde va: el comprador que todavía no bajó la app, a la descarga; el resto, al campus.
    navigate('/login', { replace: true });
  };

  return (
    <div className="login">
      <form className="login__card fade-in" onSubmit={onSubmit} noValidate>
        <span className="login__brand">Genesis</span>
        <header className="login__head">
          <h1 className="login__title">Elegí tu nueva contraseña</h1>
          <p className="login__sub">La vas a usar desde ahora para entrar al campus.</p>
        </header>
        <label className="login__field">
          <span>Nueva contraseña</span>
          <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </label>
        <label className="login__field">
          <span>Repetila</span>
          <input className="field" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <p className="login__error" role="alert">{error}</p>
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={saving}>
          {saving ? <span className="spinner spinner--on-accent" /> : <>Guardar contraseña <ArrowRight width={16} height={16} /></>}
        </button>
      </form>
    </div>
  );
}
