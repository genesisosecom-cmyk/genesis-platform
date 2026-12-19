import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ADMIN_URL } from '../config';
import { Logout } from './Icons';
import GenesisOrb from '../brand/GenesisOrb';
import { useWorking } from '../testbuilder/runs';
import { desktopVersion } from '../testbuilder/desktop';

/** En la app de escritorio, la última sección abierta: al reiniciar la app, vuelve ahí. */
const RUTA_KEY = 'genesis-ultima-seccion';
const RUTA_VUELTA = 'genesis-seccion-restaurada';

export const SECTIONS = [
  { to: '/avance', label: 'Tu avance', short: 'Avance' },
  { to: '/modulos', label: 'Módulos', short: 'Módulos' },
  { to: '/herramientas', label: 'Baúl de herramientas', short: 'Baúl' },
  { to: '/tienda', label: 'Mi tienda', short: 'Tienda' },
];

/** Las herramientas con IA: van en la barra, separadas del programa, para llegar desde cualquier página. */
export const AI_SECTIONS = [
  { to: '/ia', label: 'Genesis AI', short: 'Genesis AI' },
  { to: '/test-builder', label: 'Test Builder', short: 'Test Builder' },
  { to: '/anuncios', label: 'Anuncios', short: 'Anuncios' },
];

/** Nombre de cada página para la miga de pan de arriba. */
const TITLES: Record<string, string> = Object.fromEntries(
  [...SECTIONS, ...AI_SECTIONS, { to: '/onboarding', label: 'Onboarding' }].map((s) => [s.to.slice(1), s.label]),
);

/**
 * Barra del campus (alumnos). El admin y los paneles de SDR y closer viven en otra app
 * (ver `src/AdminApp.tsx`); acá solo queda un link afuera para los admins.
 */
export default function AppLayout({ prefix = '' }: { prefix?: string }) {
  const { profile, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // La miga de pan va en las páginas de primer nivel (una clase ya trae su propio "volver").
  const parts = pathname.slice(prefix.length).split('/').filter(Boolean);
  const pageTitle = parts.length === 1 ? TITLES[parts[0]] : undefined;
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

  return (
    <div className="shell">
      <header className="topbar">
        <Link to={prefix || '/'} className="brand"><GenesisOrb size={30} /> <span className="brand__word">Campus</span></Link>
        <nav className="topbar__nav">
          {SECTIONS.map((s) => (
            <NavLink key={s.to} to={prefix + s.to} className="topbar__link">
              <span className="topbar__long">{s.label}</span>
              <span className="topbar__short">{s.short}</span>
            </NavLink>
          ))}
          <span className="topbar__sep" aria-hidden="true" />
          {AI_SECTIONS.map((s) => (
            <NavLink key={s.to} to={prefix + s.to} className="topbar__link topbar__link--ai">
              {s.to === '/ia' && <GenesisOrb size={16} />}
              <span className="topbar__long">{s.label}</span>
              <span className="topbar__short">{s.short}</span>
              {((s.to === '/test-builder' && nWorking > 0) || (s.to === '/ia' && genesisWorking)) && (
                <span className="topbar__working" title={s.to === '/ia' ? 'Genesis AI está trabajando' : nWorking === 1 ? 'Un agente está trabajando' : `${nWorking} agentes están trabajando`} aria-label="Trabajando" />
              )}
            </NavLink>
          ))}
          {isAdmin && ADMIN_URL && (
            <a href={ADMIN_URL} className="topbar__link topbar__link--admin">
              Admin
            </a>
          )}
        </nav>
        <div className="topbar__user">
          <span className="avatar" title={profile?.email}>
            {(profile?.full_name || profile?.email || '?').charAt(0).toUpperCase()}
          </span>
          <button className="icon-btn" onClick={handleLogout} aria-label="Cerrar sesión" title="Cerrar sesión">
            <Logout />
          </button>
        </div>
      </header>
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
  );
}
