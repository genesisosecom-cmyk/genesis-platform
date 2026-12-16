import { useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTeamHome } from '../auth/RequireAuth';
import { Logout } from './Icons';
import { LeadSoundToggle } from './NewLeadSound';
import GenesisOrb from '../brand/GenesisOrb';

export const SECTIONS = [
  { to: '/avance', label: 'Tu avance', short: 'Avance' },
  { to: '/modulos', label: 'Módulos', short: 'Módulos' },
  { to: '/herramientas', label: 'Baúl de herramientas', short: 'Baúl' },
  { to: '/tienda', label: 'Mi tienda', short: 'Tienda' },
];

export default function AppLayout() {
  const { profile, isAdmin, isSdr, isCloser, isTeamOnly, logout } = useAuth();
  const teamHome = useTeamHome();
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
        <Link to={isTeamOnly && teamHome ? teamHome : '/'} className="brand"><GenesisOrb size={30} /> <span className="brand__word">Campus</span></Link>
        <nav className="topbar__nav">
          {!isTeamOnly &&
            SECTIONS.map((s) => (
              <NavLink key={s.to} to={s.to} className="topbar__link">
                <span className="topbar__long">{s.label}</span>
                <span className="topbar__short">{s.short}</span>
              </NavLink>
            ))}
          {isSdr && (
            <NavLink to="/sdr" className="topbar__link">
              Leads
            </NavLink>
          )}
          {isCloser && (
            <NavLink to="/closer" className="topbar__link">
              Calls
            </NavLink>
          )}
          {(isAdmin || isSdr || isCloser) && (
            <NavLink to="/sops" className="topbar__link">
              SOPs
            </NavLink>
          )}
          {isAdmin && (
            <NavLink to="/admin" className="topbar__link topbar__link--admin">
              Admin
            </NavLink>
          )}
        </nav>
        <div className="topbar__user">
          <LeadSoundToggle />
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
