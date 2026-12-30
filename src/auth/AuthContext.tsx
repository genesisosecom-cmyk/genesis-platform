import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Profile, SalesRep } from '../lib/types';

interface AuthContextValue {
  /** true mientras se recupera la sesión inicial o el perfil. */
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  isAdmin: boolean;
  /** Ficha del equipo de ventas vinculada al usuario (null si no es SDR ni closer). */
  rep: SalesRep | null;
  isSdr: boolean;
  isCloser: boolean;
  /** Contesta los mensajes de Instagram: entra solo a los chats. */
  isSetter: boolean;
  /** SDR, closer o setter que no es admin: ve solo su panel, no el campus. */
  isTeamOnly: boolean;
  /** No se pudo leer la cuenta después de varios intentos (sin internet o el servidor no contesta). */
  sinRespuesta: boolean;
  /** Vuelve a leer el perfil (por ej. después de cambiar la contraseña temporal). */
  refreshProfile: () => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

/** Lo que decide qué puede ver la cuenta. */
const ACCESO = ['active', 'plan', 'role', 'must_change_password', 'modules_restricted'] as const satisfies readonly (keyof Profile)[];

/** Un rol pausado sigue trabajando lo suyo; dado de baja, no. */
const working = (s: SalesRep['sdr_status'] | undefined) => s === 'activo' || s === 'pausado';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [rep, setRep] = useState<SalesRep | null>(null);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [profileTick, setProfileTick] = useState(0);
  const [sinRespuesta, setSinRespuesta] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  // Marca de "ya entró" para el servidor: en app.genesisecom.com la raíz abre la landing, salvo a quien tiene sesión
  // (vercel.json). No da acceso a nada: la sesión sigue siendo la de Supabase.
  useEffect(() => {
    if (!sessionReady) return;
    document.cookie = `gz_adentro=1; Path=/; Max-Age=${userId ? 365 * 86400 : 0}; SameSite=Lax; Secure`;
  }, [sessionReady, userId]);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setRep(null);
      setProfileFor(null);
      setSinRespuesta(false);
      return;
    }
    let cancelled = false;
    let timer = 0;
    // Un error de red no es "no tenés acceso": se vuelve a intentar hasta que la base conteste.
    const leer = async (intento: number) => {
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('sales_reps').select('*').eq('profile_id', userId).maybeSingle(),
      ]);
      if (cancelled) return;
      if (p.error || r.error) {
        if (intento >= 2) setSinRespuesta(true);
        timer = window.setTimeout(() => void leer(intento + 1), Math.min(1000 * 2 ** intento, 10_000));
        return;
      }
      setSinRespuesta(false);
      setProfile(p.data as Profile | null);
      setRep(r.data as SalesRep | null);
      setProfileFor(userId);
    };
    void leer(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, profileTick]);

  // Última actividad: al entrar y cada vez que vuelve a la pestaña (como mucho una vez cada 30 min),
  // así el semáforo de inactivos no queda viejo si alguien deja el campus abierto varios días.
  useEffect(() => {
    if (!userId) return;
    let lastTouch = 0;
    const touch = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastTouch < 30 * 60 * 1000) return;
      lastTouch = Date.now();
      supabase.rpc('touch_last_seen').then(() => undefined);
    };
    touch();
    document.addEventListener('visibilitychange', touch);
    return () => document.removeEventListener('visibilitychange', touch);
  }, [userId]);

  // Con el campus abierto, el acceso o el plan pueden cambiar (una baja, un pago, un cambio de plan): se vuelve a leer
  // la cuenta cada 5 minutos y al volver a la ventana. El servidor ya corta los datos; esto actualiza la pantalla.
  useEffect(() => {
    if (!userId) return;
    let vigente = true;
    let ultima = Date.now();
    const revisar = async (minimo: number) => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < minimo) return;
      ultima = Date.now();
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (!vigente || error) return;
      const nuevo = data as Profile | null;
      setProfile((actual) => (actual && nuevo && ACCESO.every((k) => actual[k] === nuevo[k]) ? actual : nuevo));
    };
    const alVolver = () => void revisar(60_000);
    const cada = window.setInterval(() => void revisar(0), 5 * 60_000);
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('focus', alVolver);
    return () => {
      vigente = false;
      window.clearInterval(cada);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('focus', alVolver);
    };
  }, [userId]);

  const refreshProfile = useCallback(() => setProfileTick((t) => t + 1), []);

  const login = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/actualizar-clave`,
    });
    if (error) throw error;
  }, []);

  const loading = !sessionReady || (userId !== null && profileFor !== userId);

  const isAdmin = Boolean(profile?.role === 'superadmin' && profile.active && !profile.must_change_password);

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      session,
      profile,
      isAdmin,
      rep,
      isSdr: working(rep?.sdr_status ?? null),
      isCloser: working(rep?.closer_status ?? null),
      isSetter: working(rep?.setter_status ?? null),
      isTeamOnly: Boolean(rep) && !isAdmin,
      sinRespuesta,
      refreshProfile,
      login,
      logout,
      sendPasswordReset,
    }),
    [loading, session, profile, isAdmin, rep, sinRespuesta, refreshProfile, login, logout, sendPasswordReset],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
