import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';
import { ArrowRight } from '../components/Icons';
import FullScreenMessage from '../components/FullScreenMessage';

/** Destino del link de "olvidé mi contraseña": Supabase abre una sesión temporal y acá se define la nueva clave. */
export default function UpdatePasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (loading) return <FullScreenMessage loading />;
  if (!session) {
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
    setSaving(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (err) {
      return setError(
        err.code === 'same_password' ? 'Es la misma contraseña que ya tenías. Elegí otra.'
        : err.code === 'weak_password' ? 'Esa contraseña es muy fácil de adivinar. Probá con otra.'
        : 'No pudimos guardar tu contraseña. Pedí un link nuevo desde el login.',
      );
    }
    navigate('/', { replace: true });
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
