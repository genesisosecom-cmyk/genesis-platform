import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTeamHome } from '../auth/RequireAuth';
import { Logout } from './Icons';
import { LeadSoundToggle } from './NewLeadSound';
import { ThemeToggle } from '../admin/theme';

/** Barra de la app de admin para SDRs y closers (y admins que entran a sus paneles o a los SOPs). */
export default function TeamLayout() {
  const { profile, isAdmin, isSdr, isCloser, isSetter, logout } = useAuth();
  const teamHome = useTeamHome();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="shell">
      <header className="topbar">
        <Link to={isAdmin ? '/admin' : teamHome ?? '/'} className="brand">Genesis</Link>
        <nav className="topbar__nav">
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
          {isSetter && (
            <NavLink to="/dm" className="topbar__link">
              Instagram
            </NavLink>
          )}
          {isSetter && (
            <NavLink to="/whatsapp" className="topbar__link">
              WhatsApp
            </NavLink>
          )}
          {/* Quien es solo setter ve los chats y nada más. */}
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
          <ThemeToggle />
          {(isAdmin || isSdr || isCloser) && <LeadSoundToggle />}
          <span className="avatar" title={profile?.email}>
            {(profile?.full_name || profile?.email || '?').charAt(0).toUpperCase()}
          </span>
          <button className="icon-btn" onClick={handleLogout} aria-label="Cerrar sesión" title="Cerrar sesión">
            <Logout width={18} height={18} />
          </button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
