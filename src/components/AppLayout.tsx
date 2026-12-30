import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ADMIN_URL, SOPORTE_LINK } from '../config';
import { LockIcon } from '../access/Locked';
import { canUse, type Feature } from '../access/plan';
import { Chart, Grid, Headset, Home, Layers, Logout, Menu, Store, Target, Vault } from './Icons';
import CommandPalette from './CommandPalette';
import { useProgress } from '../progress/ProgressContext';
import GenesisOrb from '../brand/GenesisOrb';
import { useWorking } from '../testbuilder/runs';
import { desktop, desktopApp, desktopVersion } from '../testbuilder/desktop';
import { useAvisoDeUso, useClaude, useInternet } from '../app/escritorio';
import '../app/app-inicio.css';

/** En la app de escritorio, la última sección abierta: al reiniciar la app, vuelve ahí. */
const RUTA_KEY = 'genesis-ultima-seccion';
const RUTA_VUELTA = 'genesis-seccion-restaurada';

export const SECTIONS = [
  { to: '/avance', label: 'Tu avance', short: 'Avance', Icon: Chart },
  { to: '/modulos', label: 'Módulos', short: 'Módulos', Icon: Layers },
  { to: '/herramientas', label: 'Baúl de herramientas', short: 'Baúl', Icon: Vault },
  { to: '/tienda', label: 'Mi tienda', short: 'Tienda', Icon: Store },
];

/** Las herramientas con IA: van en la barra, separadas del programa, para llegar desde cualquier página. */
export const AI_SECTIONS: { to: string; label: string; short: string; Icon: typeof Target | null; feature?: Feature }[] = [
  { to: '/ia', label: 'Genesis AI', short: 'Genesis AI', Icon: null, feature: 'ai' },
  { to: '/test-builder', label: 'Test Builder', short: 'Test Builder', Icon: Target },
  { to: '/anuncios', label: 'Anuncios', short: 'Anuncios', Icon: Grid, feature: 'ads' },
];

/** La barra lateral plegada se recuerda en esta compu. */
const PLEGADA_KEY = 'genesis-barra-plegada';
const esMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);

/** Nombre de cada página para la miga de pan de arriba. */
const TITLES: Record<string, string> = Object.fromEntries(
  [...SECTIONS, ...AI_SECTIONS, { to: '/onboarding', label: 'Onboarding' }].map((s) => [s.to.slice(1), s.label]),
);

/**
 * Barra del campus (alumnos). El admin y los paneles de SDR y closer viven en otra app
 * (ver `src/AdminApp.tsx`); acá solo queda un link afuera para los admins.
 */
export default function AppLayout({ prefix = '' }: { prefix?: string }) {
  const { profile, isAdmin, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // La miga de pan va en las páginas de primer nivel (una clase ya trae su propio "volver").
  const parts = pathname.slice(prefix.length).split('/').filter(Boolean);
  const pageTitle = parts.length === 1 ? TITLES[parts[0]] : undefined;
  const { overallPercent } = useProgress();
  const claude = useClaude();
  const hayInternet = useInternet();
  const app = desktopApp();
  useAvisoDeUso(profile?.id);
  // Si paga el plan completo en el navegador, al volver a la app se abren Genesis AI y Anuncios sin cerrar sesión.
  const planBase = profile?.plan === 'base';
  useEffect(() => {
    if (!planBase) return;
    let ultima = Date.now();
    const on = () => { if (Date.now() - ultima > 5000) { ultima = Date.now(); refreshProfile(); } };
    window.addEventListener('focus', on);
    return () => window.removeEventListener('focus', on);
  }, [planBase, refreshProfile]);
  // Barra lateral: plegada o abierta (en pantallas angostas se abre encima, con el botón del menú).
  const [plegada, setPlegada] = useState(() => localStorage.getItem(PLEGADA_KEY) === '1');
  const [cajon, setCajon] = useState(false);
  const [buscar, setBuscar] = useState(false);
  const plegar = () => setPlegada((p) => { localStorage.setItem(PLEGADA_KEY, p ? '0' : '1'); return !p; });
  useEffect(() => { setCajon(false); }, [pathname]);
  // Ctrl+K (Cmd+K en Mac) abre el buscador desde cualquier página.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setBuscar((b) => !b); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  // En la app de Mac, los botones de la ventana quedan arriba a la izquierda, sobre la barra lateral.
  useEffect(() => {
    if (desktopVersion() && esMac) document.documentElement.classList.add('app-mac');
  }, []);
  const atajo = esMac ? '⌘K' : 'Ctrl K';
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(prefix || '/');
  };

  // App de escritorio: al abrirla vuelve a la sección donde quedaste (solo la primera vez en esa ventana).
  useEffect(() => {
    if (prefix || !desktopVersion()) return;
    if (!sessionStorage.getItem(RUTA_VUELTA)) {
      sessionStorage.setItem(RUTA_VUELTA, '1');
      const ultima = localStorage.getItem(RUTA_KEY);
      if (pathname === '/' && ultima && ultima !== '/' && ultima.startsWith('/') && !ultima.startsWith('//')) {
        navigate(ultima, { replace: true });
        return;
      }
    }
    localStorage.setItem(RUTA_KEY, pathname);
  }, [prefix, pathname, navigate]);

  // Luz que sigue al mouse sobre las tarjetas con la clase "spot".
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = (e.target as HTMLElement)?.closest?.('.spot') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Un agente trabajando (en cualquier test) se ve en la barra, aunque estés en otra sección del campus.
  const working = useWorking('*');
  const nWorking = Object.keys(working).filter((k) => k !== 'genesis').length;
  const genesisWorking = Boolean(working.genesis);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const nombre = profile?.full_name || profile?.email || '';
  const link = (s: { to: string; label: string; Icon: ((p: Record<string, unknown>) => React.ReactElement) | null }, extra?: React.ReactNode, cerrada = false) => (
    <NavLink key={s.to} to={prefix + s.to} end={s.to === '/'} className={`side__link${cerrada ? ' is-cerrada' : ''}`} title={cerrada ? `${s.label}: es parte del Plan completo` : plegada ? s.label : undefined}>
      <span className="side__ico" aria-hidden="true">{s.Icon ? <s.Icon width={18} height={18} /> : <GenesisOrb size={16} />}</span>
      <span className="side__txt">{s.label}</span>
      {cerrada && <span className="side__candado"><LockIcon width={14} height={14} /><span className="solo-lector">Bloqueado en tu plan</span></span>}
      {extra}
    </NavLink>
  );

  return (
    <div className={`shell shell--side${plegada ? ' is-plegada' : ''}${cajon ? ' is-cajon' : ''}`}>
      <aside className="side" aria-label="Menú del campus">
        <div className="side__top">
          <Link to={prefix || '/'} className="brand side__brand"><GenesisOrb size={28} /> <span className="brand__word side__txt">Campus</span></Link>
          <button type="button" className="side__fold" onClick={plegar} aria-label={plegada ? 'Abrir la barra' : 'Plegar la barra'} title={plegada ? 'Abrir la barra' : 'Plegar la barra'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" />{plegada ? <path d="m13 10 2 2-2 2" /> : <path d="m16 10-2 2 2 2" />}</svg>
          </button>
        </div>
        <nav className="side__nav" aria-label="Secciones">
          <span className="side__group side__txt">Programa</span>
          {link({ to: '/', label: 'Inicio', Icon: Home })}
          {SECTIONS.map((s) => link(s))}
          <span className="side__group side__txt">Con IA</span>
          {AI_SECTIONS.map((s) => (s.feature && !canUse(profile, s.feature) ? link(s, null, true) : link(s, ((s.to === '/test-builder' && nWorking > 0) || (s.to === '/ia' && genesisWorking)) ? (
            <span className="topbar__working" title={s.to === '/ia' ? 'Genesis AI está trabajando' : nWorking === 1 ? 'Un agente está trabajando' : `${nWorking} agentes están trabajando`} aria-label="Trabajando" />
          ) : null)))}
          {isAdmin && ADMIN_URL && (
            <a href={ADMIN_URL} className="side__link side__link--admin" title={plegada ? 'Admin' : undefined}>
              <span className="side__ico" aria-hidden="true"><Menu width={18} height={18} /></span>
              <span className="side__txt">Admin</span>
            </a>
          )}
        </nav>
        <div className="side__foot">
          <a href={SOPORTE_LINK} target="_blank" rel="noreferrer" className="side__link side__soporte" title="Escribirle a soporte por WhatsApp">
            <span className="side__ico" aria-hidden="true"><Headset width={18} height={18} /></span>
            <span className="side__txt">Soporte</span>
            <span className="solo-lector">Se abre WhatsApp afuera de la app</span>
          </a>
          {claude && (
            <button type="button" className={`side__claude${claude === 'conectado' ? ' is-ok' : claude === 'revisando' ? '' : ' is-falta'}`} onClick={() => void desktop()?.openSettings()} title={claude === 'conectado' ? 'Tu Claude está conectado' : 'Conectar mi Claude'}>
              <i aria-hidden="true" />
              <span className="side__txt">{claude === 'conectado' ? 'Claude conectado' : claude === 'revisando' ? 'Revisando tu Claude' : 'Conectar mi Claude'}</span>
            </button>
          )}
          <Link to={prefix + '/avance'} className="side__avance" title={`Tu avance: ${overallPercent}%`}>
            <span className="side__ring" style={{ ['--p' as string]: overallPercent }} aria-hidden="true"><i>{overallPercent}%</i></span>
            <span className="side__txt side__avance-txt"><span>Tu avance</span><span className="side__bar"><i style={{ width: `${overallPercent}%` }} /></span></span>
          </Link>
          <div className="side__user">
            <span className="avatar" title={profile?.email}>{(nombre || '?').charAt(0).toUpperCase()}</span>
            <span className="side__txt side__who"><strong>{profile?.full_name || 'Tu cuenta'}</strong><small>{profile?.email}</small></span>
            <button className="icon-btn side__txt" onClick={handleLogout} aria-label="Cerrar sesión" title="Cerrar sesión"><Logout /></button>
          </div>
          {app?.version && (
            <button type="button" className="side__version side__txt" onClick={() => void app.buscarActualizaciones()} title="Buscar actualizaciones">Versión {app.version}</button>
          )}
        </div>
      </aside>
      {cajon && <button type="button" className="side__scrim" aria-label="Cerrar el menú" onClick={() => setCajon(false)} />}
      <div className="shell__main">
      <header className="topbar topbar--slim">
        <button type="button" className="icon-btn topbar__menu" onClick={() => setCajon(true)} aria-label="Abrir el menú"><Menu /></button>
        <button type="button" className="topbar__search" onClick={() => setBuscar(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span>Buscá un módulo, una clase o un agente</span>
          <kbd>{atajo}</kbd>
        </button>
      </header>
      {!hayInternet && <p className="sin-red" role="status">Te quedaste sin internet. Lo que hagas ahora puede no guardarse.</p>}
      <main className="page">
        {pageTitle && (
          <nav className="crumbs" aria-label="Dónde estás">
            <button type="button" className="crumbs__back" onClick={goBack} aria-label="Volver">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
            </button>
            <Link to={prefix || '/'} className="crumbs__home">Campus</Link>
            <span className="crumbs__sep" aria-hidden="true">/</span>
            <span className="crumbs__here" aria-current="page">{pageTitle}</span>
          </nav>
        )}
        <Outlet />
      </main>
      </div>
      <CommandPalette open={buscar} onClose={() => setBuscar(false)} prefix={prefix} />
    </div>
  );
}
