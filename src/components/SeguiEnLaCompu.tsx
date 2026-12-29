import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Inbox } from './Icons';
import Soporte from './Soporte';
import VerTutorial from '../ayuda/VerTutorial';
import { ARRANQUE } from '../ayuda/arranque';
import { DIRECCION_COMPU } from '../config';

const API = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp`;
const ESPERA = 60; // segundos entre un reenvío y el siguiente

interface Props {
  email: string;
  /** El mail se vuelve a pedir con el código de la compra (abrió el link en el celular) o, si no lo tiene, con su sesión. */
  token?: string;
  codigo?: string;
  /** Acaba de elegir su contraseña. */
  nuevo?: boolean;
}

/**
 * Lo que ve en el celular quien ya tiene su acceso: la app es de computadora, así que sigue ahí. El mail es el camino
 * principal; la dirección para escribir a mano y WhatsApp quedan por si no llega o no lo tiene en la compu.
 */
export default function SeguiEnLaCompu({ email, token, codigo, nuevo }: Props) {
  const [mails, setMails] = useState(false);
  const [estado, setEstado] = useState<'' | 'mandando' | 'mandado'>('');
  const [falta, setFalta] = useState(0);
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vigente = true;
    fetch(`${API}/ayuda`).then((r) => r.json()).then((d: { mails?: boolean }) => vigente && setMails(d.mails === true)).catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);
  useEffect(() => {
    if (!falta) return;
    const t = window.setTimeout(() => setFalta((f) => f - 1), 1000);
    return () => window.clearTimeout(t);
  }, [falta]);

  const reenviar = async () => {
    setError('');
    setEstado('mandando');
    try {
      const r = await fetch(`${API}/reenviar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(!codigo && token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(codigo ? { c: codigo } : {}),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) throw new Error(r.status === 429 && d.error ? d.error : '');
      setEstado('mandado');
      setFalta(ESPERA);
    } catch (e) {
      setEstado('');
      setError((e instanceof Error && !(e instanceof TypeError) && e.message) || 'No pudimos mandarlo. Usá la dirección de acá abajo.');
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`https://${DIRECCION_COMPU}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  };
  const recordatorio = `Bajar la app de Genesis desde la compu: https://${DIRECCION_COMPU}${email ? `\nEntro con ${email}` : ''}`;

  return (
    <main className="dl seguir fade-in">
      <span className="login__brand">Genesis</span>
      <header className="dl__head">
        <span className="eyebrow">{nuevo ? 'Listo, tu cuenta está creada' : 'Tu acceso está activo'}</span>
        <h1 className="page__title page__title--sm">Ahora seguí desde tu compu</h1>
        <p className="muted">La app de Genesis se instala en una computadora con Windows o Mac, no en el celular.</p>
      </header>

      {mails && (
        <section className="glass dl__card dl__card--col">
          <div className="seguir__mail">
            <span className="seguir__icono" aria-hidden><Inbox width={20} height={20} /></span>
            <div>
              <h2 className="dl__card-title">Te mandamos un mail</h2>
              <p className="muted">
                Abrilo en tu compu y tocá el botón: ahí bajás la app. {email && <>Va a <b className="seguir__dato">{email}</b>.</>}
              </p>
            </div>
          </div>
          <div className="seguir__reenvio">
            <p className="muted" role="status">
              {estado === 'mandado' ? 'Te lo mandamos de nuevo. Puede tardar un minuto.' : '¿No lo ves? Mirá en correo no deseado.'}
            </p>
            {(codigo || token) && <button className="btn btn--ghost" type="button" onClick={reenviar} disabled={estado === 'mandando' || falta > 0}>
              {estado === 'mandando' ? <span className="spinner" /> : falta > 0 ? `Otra vez en ${falta} s` : 'Mandar de nuevo'}
            </button>}
          </div>
          {error && <p className="dl__error" role="alert">{error}</p>}
        </section>
      )}

      <section className="glass dl__card dl__card--col">
        <div>
          <h2 className="dl__card-title">{mails ? '¿No tenés tu mail en la compu?' : 'Abrí esta dirección en tu compu'}</h2>
          <p className="muted">
            {mails ? 'Escribí esta dirección en el navegador de tu compu. ' : 'Escribila en el navegador o mandátela. '}
            Entrás con {!mails && email ? <b className="seguir__dato">{email}</b> : 'ese mail'} y tu contraseña.
          </p>
        </div>
        <code className="dl__link seguir__direccion">{DIRECCION_COMPU}</code>
        <div className="dl__actions dl__actions--col">
          <a className={`btn btn--lg ${mails ? 'btn--ghost' : 'btn--primary'}`} href={`https://wa.me/?text=${encodeURIComponent(recordatorio)}`} target="_blank" rel="noreferrer">
            Mandármela por WhatsApp
          </a>
          <button className="btn btn--ghost btn--lg" type="button" onClick={copiar}>
            {copiado ? <Check width={16} height={16} /> : <Copy width={16} height={16} />} {copiado ? 'Dirección copiada' : 'Copiar la dirección'}
          </button>
        </div>
      </section>

      <VerTutorial t={ARRANQUE['instalar-windows']} texto="Mirá cómo se instala en Windows" />
      <Link className="dl__skip" to={token ? '/modulos' : '/login'} state={token ? undefined : { from: '/modulos', email }}>
        Mientras tanto, mirá las clases desde el celular <ArrowRight width={14} height={14} />
      </Link>
      <Soporte antes="¿Te trabaste?" mensaje="Hola, compré Genesis y necesito una mano para seguir en la compu." />
    </main>
  );
}
