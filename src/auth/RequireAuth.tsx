import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import FullScreenMessage from '../components/FullScreenMessage';
import ChangeTempPasswordPage from '../pages/ChangeTempPasswordPage';
import Soporte from '../components/Soporte';
import { ADMIN_URL, CAMPUS_URL, WHOP_COMPRAS_URL } from '../config';

/** `team`: cualquiera del equipo (admin, SDR, closer o setter). Es la puerta de la app de admin. */
type Area = 'admin' | 'campus' | 'sdr' | 'closer' | 'setter' | 'sops' | 'team';

/** Inicio de cada usuario del equipo de ventas dentro de la app de admin. */
export function useTeamHome() {
  const { isSdr, isCloser, isSetter } = useAuth();
  return isSdr ? '/sdr' : isCloser ? '/closer' : isSetter ? '/dm' : null;
}

export default function RequireAuth({ children, area }: { children: ReactNode; area?: Area }) {
  const { loading, session, profile, isAdmin, isSdr, isCloser, isSetter, isTeamOnly, sinRespuesta, refreshProfile, logout } = useAuth();
  const location = useLocation();
  const teamHome = useTeamHome();
  if (location.pathname === '/admin/landings') return <>{children}</>; // SOLO DEMO

  if (loading && session && sinRespuesta) {
    return (
      <FullScreenMessage
        title="No pudimos cargar tu cuenta"
        text="Revisá tu conexión. Lo seguimos probando solos."
        action={{ label: 'Probar ahora', onClick: refreshProfile }}
      />
    );
  }
  if (loading) return <FullScreenMessage loading />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile || !profile.active) {
    // Con plan, la cuenta depende de una suscripción de Whop: se le dice cómo volver.
    const suscripcion = Boolean(profile?.plan);
    return (
      <FullScreenMessage
        title={suscripcion ? 'Tu suscripción no está activa' : 'Acceso desactivado'}
        text={
          suscripcion
            ? 'Cuando vuelvas a pagarla, tu acceso y tu avance vuelven solos. Mirá qué pasó en tu cuenta de Whop.'
            : 'Tu cuenta no tiene acceso en este momento.'
        }
        action={{ label: 'Cerrar sesión', onClick: logout }}
      >
        {suscripcion && (
          <a className="btn btn--primary" href={WHOP_COMPRAS_URL} target="_blank" rel="noreferrer">
            Ver mi suscripción
          </a>
        )}
        <Soporte antes="¿Creés que es un error?" />
      </FullScreenMessage>
    );
  }
  if (profile.must_change_password) return <ChangeTempPasswordPage />;

  // App de admin: solo el equipo. Un alumno que entra acá ve a dónde ir y nada más.
  if (area === 'team' && !isAdmin && !isSdr && !isCloser && !isSetter) {
    return (
      <FullScreenMessage
        title="Esta parte es solo para el equipo"
        text="Tu acceso es al campus."
        action={
          CAMPUS_URL
            ? { label: 'Ir al campus', onClick: () => window.location.assign(CAMPUS_URL) }
            : { label: 'Cerrar sesión', onClick: logout }
        }
      />
    );
  }

  if (area === 'admin' && !isAdmin) return <Navigate to={teamHome ?? '/'} replace />;
  if (area === 'sdr' && !isSdr && !isAdmin) return <Navigate to="/" replace />;
  if (area === 'setter' && !isSetter && !isAdmin) return <Navigate to="/" replace />;
  if (area === 'closer' && !isCloser && !isAdmin) return <Navigate to="/" replace />;
  // Los SOPs del negocio son para el equipo, no para los alumnos.
  if (area === 'sops' && !isAdmin && !isSdr && !isCloser) return <Navigate to="/" replace />;

  // Campus: SDRs y closers trabajan en la app de admin, no en el campus.
  if (area === 'campus' && isTeamOnly) {
    const working = isSdr || isCloser || isSetter;
    return (
      <FullScreenMessage
        title={working ? 'Tu trabajo está en la app del equipo' : 'Sin acceso'}
        text={
          working
            ? 'Tus leads, tus llamadas y los SOPs están en la app del equipo.'
            : 'Tu usuario del equipo de ventas está dado de baja. Escribile al administrador si creés que es un error.'
        }
        action={
          working && ADMIN_URL
            ? { label: 'Ir a la app del equipo', onClick: () => window.location.assign(ADMIN_URL) }
            : { label: 'Cerrar sesión', onClick: logout }
        }
      />
    );
  }
  return <>{children}</>;
}
