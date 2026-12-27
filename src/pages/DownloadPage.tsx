import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ArrowRight, Check, Copy } from '../components/Icons';
import Soporte from '../components/Soporte';
import Captura from '../ayuda/Captura';
import VerTutorial from '../ayuda/VerTutorial';
import { ARRANQUE } from '../ayuda/arranque';
import type { PasoTutorial, Tutorial } from '../ayuda/pasos';

// Página de gracias del low ticket (/descargar): a donde cae el comprador después de activar su acceso.
// Pide el link de descarga de la app con su sesión (vence a los 10 minutos y queda registrado) y lo guía
// paso por paso para instalarla en Windows o en Mac.
const API = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp/descarga`;

type Os = 'win' | 'mac';
type Build = { version: string; size: number | null } | null;
type Info = { win: Build; mac: Build; minutos: number };

const OS_NAME: Record<Os, string> = { win: 'Windows', mac: 'Mac' };
const REQUISITO: Record<Os, string> = { win: 'Windows 10 u 11', mac: 'Mac con Intel o Apple Silicon' };

/** `captura`: la imagen del paso. `tutorial`: el paso tiene su propio tutorial, que se abre con un botón. */
type Step = { title: string; text: string; captura?: PasoTutorial; tutorial?: Tutorial };
const pasos = (os: Os, email: string): Step[] => {
  const cuenta = {
    title: 'Entrá con tu cuenta',
    text: `La app abre en el login del campus. Usá ${email || 'tu mail'} y la contraseña que elegiste.`,
  };
  const claude = {
    title: 'Conectá tu Claude',
    text: 'En el inicio de la app, tocá "Conectar mi Claude" y seguí los pasos. Necesitás un plan pago (Pro, Max o Ultra): el gratis no alcanza.',
    tutorial: ARRANQUE['conectar-claude'],
  };
  if (os === 'mac') {
    return [
      { title: 'Bajá el instalador', text: 'Tocá Descargar. Queda en tu carpeta de Descargas como Genesis-Campus, con terminación .dmg.' },
      { title: 'Pasala a Aplicaciones', text: 'Abrí el archivo y arrastrá el ícono de Genesis Campus a la carpeta Aplicaciones.' },
      { title: 'Abrila', text: 'Buscala en Aplicaciones. La primera vez tu Mac pregunta si querés abrir una app bajada de internet: tocá Abrir.' },
      cuenta,
      claude,
    ];
  }
  return [
    ...ARRANQUE['instalar-windows'].pasos.filter((p) => p.img !== 'instalar-login').map((p) => ({ title: p.titulo, text: p.texto, captura: p })),
    { ...cuenta, captura: ARRANQUE['instalar-windows'].pasos.find((p) => p.img === 'instalar-login') },
    claude,
  ];
};

const mb = (bytes: number | null) => (bytes ? `${Math.round(bytes / 1048576)} MB` : null);
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
// El iPad se presenta como Mac: se lo distingue porque la pantalla es táctil.
const esCelular = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
const osDetectado: Os = /Mac/i.test(ua) ? 'mac' : 'win';

export default function DownloadPage() {
  const { session } = useAuth();
  const [params] = useSearchParams();
  const nuevo = params.get('nuevo') === '1';
  const vencido = params.get('vencido') === '1';
  const canal = params.get('canal') === 'prueba' ? 'prueba' : '';
  const email = session?.user.email ?? '';
  const token = session?.access_token ?? '';

  // /descargar?os=mac o ?os=win abre directo esa versión (por si alguien baja para otra compu).
  const pedido = params.get('os');
  const [os, setOs] = useState<Os>(pedido === 'mac' || pedido === 'win' ? pedido : osDetectado);
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [bajado, setBajado] = useState<Record<Os, boolean>>({ win: false, mac: false });
  const [paso, setPaso] = useState(0);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setLoadError(false);
    fetch(`${API}${canal ? '?canal=prueba' : ''}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        // Si la función todavía no tiene la ruta de descarga, es lo mismo que no tener app publicada.
        if (r.status === 404) return alive && setInfo({ win: null, mac: null, minutos: 10 });
        if (!r.ok) throw new Error();
        const d = (await r.json()) as Info;
        if (alive) setInfo(d);
      })
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [token, canal]);

  const steps = useMemo(() => pasos(os, email), [os, email]);
  const build = info ? info[os] : null;
  const elegir = (o: Os) => {
    setOs(o);
    setPaso(bajado[o] ? 1 : 0);
    setError('');
  };

  const descargar = async () => {
    setError('');
    setAsking(true);
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ os, ...(canal ? { canal } : {}) }),
      });
      const d = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !d.url) throw new Error(r.status === 429 && d.error ? d.error : 'No pudimos armar tu link. Probá de nuevo.');
      window.location.assign(d.url);
      setBajado((b) => ({ ...b, [os]: true }));
      setPaso((p) => Math.max(p, 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos armar tu link. Probá de nuevo.');
    } finally {
      setAsking(false);
    }
  };

  // Del celular a la compu: se manda el link a sí mismo por donde le quede cómodo.
  const urlDescarga = `${window.location.origin}/descargar`;
  const recordatorio = `Bajar la app de Genesis desde la compu: ${urlDescarga}${email ? `\nEntro con ${email}` : ''}`;
  const puedeCompartir = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const compartir = () => navigator.share({ title: 'App de Genesis', text: recordatorio }).catch(() => undefined);

  const copiarLink = async () => {
    try {
      await navigator.clipboard.writeText(urlDescarga);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
    }
  };

  // Adentro de la app de escritorio no hay nada que bajar.
  if (typeof window !== 'undefined' && 'genesisDesktop' in window) return <Navigate to="/" replace />;

  const yaBajo = bajado[os];
  const terminado = paso >= steps.length;

  return (
    <main className="dl fade-in">
      <span className="login__brand">Genesis</span>
      <header className="dl__head">
        <span className="eyebrow">{nuevo ? 'Tu acceso ya está activo' : 'App de escritorio'}</span>
        <h1 className="page__title page__title--sm">Bajá la app de Genesis</h1>
        <p className="muted">
          El Test Builder trabaja desde la app, con tu cuenta de Claude. Las clases también las podés ver desde el navegador.
        </p>
      </header>

      {vencido && (
        <p className="dl__notice" role="status">
          Ese link de descarga venció. Pedí uno nuevo desde acá.
        </p>
      )}

      {esCelular ? (
        <section className="glass dl__card dl__card--col">
          <div>
            <h2 className="dl__card-title">La app se instala en tu compu</h2>
            <p className="muted">
              Mandate este link y abrilo desde tu Windows o tu Mac. Entrás con {email || 'tu mail'} y tu contraseña, y la bajás.
            </p>
          </div>
          <VerTutorial t={ARRANQUE['instalar-windows']} texto="Mirá cómo se instala en Windows" />
          <code className="dl__link">{urlDescarga.replace(/^https?:\/\//, '')}</code>
          <div className="dl__actions dl__actions--col">
            {puedeCompartir ? (
              <button className="btn btn--primary btn--lg" type="button" onClick={compartir}>Mandarme el link</button>
            ) : (
              <a className="btn btn--primary btn--lg" href={`https://wa.me/?text=${encodeURIComponent(recordatorio)}`} target="_blank" rel="noreferrer">Mandármelo por WhatsApp</a>
            )}
            <a className="btn btn--ghost" href={`mailto:${email}?subject=${encodeURIComponent('Bajar la app de Genesis')}&body=${encodeURIComponent(recordatorio)}`}>Mandármelo por mail</a>
            <button className="btn btn--ghost" type="button" onClick={copiarLink}>
              {copiado ? <Check width={16} height={16} /> : <Copy width={16} height={16} />} {copiado ? 'Link copiado' : 'Copiar el link'}
            </button>
          </div>
          <Link className="dl__skip" to="/modulos">
            Mientras tanto, mirá las clases desde el celular <ArrowRight width={14} height={14} />
          </Link>
        </section>
      ) : (
        <>
          <div className="seg dl__os" role="group" aria-label="Tu sistema">
            {(['win', 'mac'] as Os[]).map((o) => (
              <button key={o} type="button" className={`seg__opt${os === o ? ' is-on' : ''}`} aria-pressed={os === o} onClick={() => elegir(o)}>
                {OS_NAME[o]}
              </button>
            ))}
          </div>

          <section className="glass dl__card" aria-live="polite">
            {!info && !loadError && (
              <div className="dl__skeleton" aria-label="Buscando la versión">
                <span /> <span />
              </div>
            )}
            {loadError && (
              <div>
                <h2 className="dl__card-title">No pudimos buscar la app</h2>
                <p className="muted">Revisá tu conexión y recargá la página.</p>
              </div>
            )}
            {info && !build && (
              <>
                <div>
                  <h2 className="dl__card-title">La app para {OS_NAME[os]} todavía no está publicada</h2>
                  <p className="muted">Cuando salga, la bajás desde esta misma página. Mientras tanto, las clases están en el campus.</p>
                </div>
                <Link className="btn btn--lg btn--primary" to="/modulos">
                  Ir a las clases <ArrowRight width={16} height={16} />
                </Link>
              </>
            )}
            {info && build && (
              <>
                <div>
                  <h2 className="dl__card-title">Genesis Campus para {OS_NAME[os]}</h2>
                  <p className="dl__meta">
                    {[`Versión ${build.version}`, mb(build.size), REQUISITO[os]].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button className={`btn btn--lg ${yaBajo ? 'btn--ghost' : 'btn--primary'}`} type="button" onClick={descargar} disabled={asking}>
                  {asking ? <span className={`spinner${yaBajo ? '' : ' spinner--on-accent'}`} /> : yaBajo ? 'Descargar de nuevo' : `Descargar para ${OS_NAME[os]}`}
                </button>
              </>
            )}
            {info && build && (
              <p className="dl__fine">
                {error ? <span className="dl__error" role="alert">{error}</span> : `El link sale con tu cuenta y vence a los ${info.minutos} minutos.`}
              </p>
            )}
          </section>

          {info && build && (
          <section className="dl__steps" aria-label={`Cómo instalarla en ${OS_NAME[os]}`}>
            <h2 className="eyebrow">Instalación en {OS_NAME[os]} · {terminado ? 'lista' : `paso ${paso + 1} de ${steps.length}`}</h2>
            <ol className="dl__list">
              {steps.map((s, i) => {
                const estado = i < paso ? 'is-done' : i === paso ? 'is-now' : '';
                return (
                  <li key={s.title} className={`dl__step ${estado}`} aria-current={i === paso ? 'step' : undefined}>
                    <button type="button" className="dl__step-head" onClick={() => setPaso(i)} aria-expanded={i === paso}>
                      <span className="dl__num">{i < paso ? <Check width={14} height={14} aria-label="Hecho" /> : i + 1}</span>
                      <span className="dl__step-title">{s.title}</span>
                    </button>
                    {i === paso && (
                      <div className="dl__step-body">
                        <p>{s.text}</p>
                        {s.captura && <Captura paso={s.captura} />}
                        {s.tutorial && <VerTutorial t={s.tutorial} />}
                        <div className="dl__actions">
                          {i > 0 && (
                            <button className="btn btn--ghost btn--sm" type="button" onClick={() => setPaso(i - 1)}>
                              Anterior
                            </button>
                          )}
                          <button className={`btn btn--sm ${yaBajo ? 'btn--primary' : 'btn--ghost'}`} type="button" onClick={() => setPaso(i + 1)}>
                            {i === steps.length - 1 ? 'Listo, terminé' : 'Listo, siguiente'}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {terminado && (
              <p className="dl__done" role="status">
                <Check width={16} height={16} aria-hidden="true" /> Ya está. Seguí desde la app: arrancá por la primera clase del Fast Roadmap.
              </p>
            )}
          </section>
          )}

          {(!info || build) && (
            <Link className="dl__skip" to="/modulos">
              Ir a las clases desde el navegador <ArrowRight width={14} height={14} />
            </Link>
          )}
        </>
      )}
      <Soporte antes="¿Te trabaste con la instalación?" mensaje="Hola, necesito ayuda para instalar la app de Genesis." />
    </main>
  );
}
