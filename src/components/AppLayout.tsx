import { useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ADMIN_URL } from '../config';
import { Logout } from './Icons';
import GenesisOrb from '../brand/GenesisOrb';

export const SECTIONS = [
  { to: '/avance', label: 'Tu avance', short: 'Avance' },
  { to: '/modulos', label: 'Módulos', short: 'Módulos' },
  { to: '/herramientas', label: 'Baúl de herramientas', short: 'Baúl' },
  { to: '/tienda', label: 'Mi tienda', short: 'Tienda' },
];

/**
 * Barra del campus (alumnos). El admin y los paneles de SDR y closer viven en otra app
 * (ver `src/AdminApp.tsx`); acá solo queda un link afuera para los admins.
 */
export default function AppLayout() {
  const { profile, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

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

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand"><GenesisOrb size={30} /> <span className="brand__word">Campus</span></Link>
        <nav className="topbar__nav">
          {SECTIONS.map((s) => (
            <NavLink key={s.to} to={s.to} className="topbar__link">
              <span className="topbar__long">{s.label}</span>
              <span className="topbar__short">{s.short}</span>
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
        <Outlet />
      </main>
    </div>
  );
}
