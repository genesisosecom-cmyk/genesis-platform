import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Check } from '../components/Icons';
import { useAuth } from '../auth/AuthContext';
import { supabase, unwrap } from '../lib/supabase';
import type { Funnel, Launch } from '../lib/types';
import { Selector } from '@/admin/campos/Selector';

/** 'all' = Todos los funnels. */
export type FunnelChoice = 'all' | string;

interface Stored {
  funnel: FunnelChoice;
  /** Último ciclo elegido en cada funnel. */
  cycles: Record<string, string>;
}

interface FunnelContextValue {
  loading: boolean;
  error: string | null;
  funnels: Funnel[];
  launches: Launch[];
  /** Funnel elegido en el selector ('all' = Todos). */
  funnelId: FunnelChoice;
  funnel: Funnel | null;
  setFunnel: (id: FunnelChoice) => void;
  /** Ciclo en uso: el elegido dentro del funnel; con «Todos», el actual del primer funnel. */
  launch: Launch | null;
  setLaunch: (id: string) => void;
  /** Ciclos del funnel elegido (con «Todos», todos). */
  cycles: Launch[];
  funnelOf: (launchId: string | null | undefined) => Funnel | null;
  currentOf: (funnelId: string) => Launch | null;
  /** Ciclo elegido en cada funnel, y cómo cambiarlo (lo usa FunnelScope). */
  picked: Record<string, string>;
  setCycle: (funnelId: FunnelChoice, id: string) => void;
  reload: () => void;
}

const Ctx = createContext<FunnelContextValue | null>(null);
const KEY = (userId: string) => `funnel-choice:${userId}`;

function read(userId: string | null): Stored {
  try {
    const v = userId ? JSON.parse(localStorage.getItem(KEY(userId)) ?? 'null') : null;
    if (v && typeof v.funnel === 'string') return { funnel: v.funnel, cycles: v.cycles ?? {} };
  } catch {
    /* sin storage: arranca en Todos */
  }
  return { funnel: 'all', cycles: {} };
}

/** Los ciclos más nuevos primero; los que no tienen fecha (evergreen) por fecha de alta. */
const byDate = (a: Launch, b: Launch) => (b.starts_at ?? b.created_at).localeCompare(a.starts_at ?? a.created_at);

/**
 * Funnels, ciclos y la elección del usuario (se guarda por usuario en el navegador).
 * Solo carga datos para el equipo (admin, SDR, closer): los alumnos no ven funnels.
 */
export function FunnelProvider({ children }: { children: ReactNode }) {
  const { profile, isAdmin, isSdr, isCloser } = useAuth();
  const userId = profile?.id ?? null;
  const team = isAdmin || isSdr || isCloser;
  const [data, setData] = useState<{ funnels: Funnel[]; launches: Launch[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [stored, setStored] = useState<Stored>(() => read(userId));

  useEffect(() => setStored(read(userId)), [userId]);

  useEffect(() => {
    if (!team) {
      setData(null);
      return;
    }
    let cancelled = false;
    Promise.all([supabase.from('funnels').select('*').order('sort'), supabase.from('launches').select('*')])
      .then(([f, l]) => {
        if (cancelled) return;
        setData({ funnels: unwrap(f) as Funnel[], launches: (unwrap(l) as Launch[]).sort(byDate) });
        setError(null);
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [team, userId, tick]);

  const save = useCallback(
    (next: Stored) => {
      setStored(next);
      try {
        if (userId) localStorage.setItem(KEY(userId), JSON.stringify(next));
      } catch {
        /* sin storage: vale solo para esta sesión */
      }
    },
    [userId],
  );

  const value = useMemo<FunnelContextValue>(
    () => build((data?.funnels ?? []).filter((f) => f.active), data?.launches ?? [], stored.funnel, stored.cycles, {
      loading: team && !data && !error,
      error,
      setFunnel: (id) => save({ ...stored, funnel: id }),
      setCycle: (funnelId, id) => save({ ...stored, cycles: { ...stored.cycles, [funnelId]: id } }),
      reload: () => setTick((t) => t + 1),
    }),
    [data, error, stored, save, team],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

interface Acciones {
  loading: boolean;
  error: string | null;
  setFunnel: (id: FunnelChoice) => void;
  setCycle: (funnelId: FunnelChoice, id: string) => void;
  reload: () => void;
}

/** Arma el contexto para un funnel elegido ('all' = Todos). */
function build(funnels: Funnel[], launches: Launch[], choice: FunnelChoice, picked: Record<string, string>, acc: Acciones): FunnelContextValue {
  const funnel = funnels.find((f) => f.id === choice) ?? null;
  const funnelId: FunnelChoice = funnel ? funnel.id : 'all';
  const cycles = funnel ? launches.filter((l) => l.funnel_id === funnel.id) : launches;
  const currentOf = (id: string) => launches.find((l) => l.funnel_id === id && l.is_current) ?? launches.find((l) => l.funnel_id === id) ?? null;
  // Con «Todos», el ciclo por defecto es el actual del primer funnel (hoy, el webinar): igual que antes.
  const fallback = funnel ? currentOf(funnel.id) : funnels.map((f) => currentOf(f.id)).find(Boolean) ?? launches[0] ?? null;
  const launch = cycles.find((l) => l.id === picked[funnelId]) ?? fallback;
  return {
    loading: acc.loading,
    error: acc.error,
    funnels,
    launches,
    funnelId,
    funnel,
    setFunnel: acc.setFunnel,
    launch,
    setLaunch: (id) => acc.setCycle(funnelId, id),
    cycles,
    picked,
    setCycle: acc.setCycle,
    funnelOf: (launchId) => funnels.find((f) => f.id === launches.find((l) => l.id === launchId)?.funnel_id) ?? null,
    currentOf,
    reload: acc.reload,
  };
}

/**
 * Fija el funnel para lo que tiene adentro: cada espacio del admin (Webinar, Orgánico) trabaja con el suyo
 * sin tocar el que la persona dejó elegido en otro lado. El ciclo elegido se recuerda por funnel.
 */
export function FunnelScope({ funnelId, setFunnel, children }: { funnelId: FunnelChoice; setFunnel?: (id: FunnelChoice) => void; children: ReactNode }) {
  const base = useFunnels();
  const value = useMemo(
    () => build(base.funnels, base.launches, funnelId, base.picked, {
      loading: base.loading,
      error: base.error,
      setFunnel: setFunnel ?? base.setFunnel,
      setCycle: base.setCycle,
      reload: base.reload,
    }),
    [base, funnelId, setFunnel],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFunnels() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useFunnels va adentro de <FunnelProvider>');
  return v;
}

/**
 * Selector de funnel (Todos · Webinars · Evergreen orgánico) y, dentro de un funnel, de ciclo.
 * Va arriba en el panel de admin y en los paneles de SDR y closer.
 */
export function FunnelSwitcher({ compact }: { compact?: boolean }) {
  const { funnels, funnelId, setFunnel, cycles, launch, setLaunch, loading } = useFunnels();
  if (loading || !funnels.length) return null;
  return (
    <div className={`fswitch${compact ? ' fswitch--compact' : ''}`} role="group" aria-label="Funnel">
      <div className="seg">
        <button type="button" className={`seg__opt${funnelId === 'all' ? ' is-on' : ''}`} onClick={() => setFunnel('all')}>Todos</button>
        {funnels.map((f) => (
          <button key={f.id} type="button" className={`seg__opt${funnelId === f.id ? ' is-on' : ''}`} onClick={() => setFunnel(f.id)}>{f.name}</button>
        ))}
      </div>
      {launch && cycles.length > 0 && (funnelId !== 'all' || cycles.length > 1) && (
        <Selector className="field field--select fswitch__cycle" value={launch.id} onChange={(e) => setLaunch(e.target.value)} aria-label="Ciclo">
          {cycles.map((l) => (
            <option key={l.id} value={l.id}>{l.name}{l.is_current ? ' (actual)' : ''}</option>
          ))}
        </Selector>
      )}
    </div>
  );
}

/**
 * Selector de ciclo de un espacio del admin (en Webinar, la clase). Si hay más de un funnel del mismo
 * tipo, también deja elegir cuál. Con un solo ciclo y un solo funnel no hay nada para elegir y no se muestra.
 */
export function CycleMenu({ funnels: own, label }: { funnels: Funnel[]; label: string }) {
  const { funnelId, setFunnel, cycles, launch, setLaunch, loading } = useFunnels();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.fmenu, .fpick')) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (loading || !launch || (own.length < 2 && cycles.length < 2)) return null;
  const toggle = () => {
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - 292)), top: r.bottom + 6 });
    setOpen((o) => !o);
  };

  return (
    <>
      <button ref={btn} type="button" className={`fpick${open ? ' is-open' : ''}`} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${launch.name}`} title={`${label} · ${launch.name}`}>
        <span className="fpick__icon"><Calendar width={16} height={16} /></span>
        <span className="fpick__text">
          <small>{label}</small>
          <span className="fpick__name">{launch.name}</span>
        </span>
        <svg className="fpick__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m7 15 5 5 5-5" /><path d="m7 9 5-5 5 5" />
        </svg>
      </button>
      {open && createPortal(
        <div className="fmenu glass" role="menu" style={{ left: pos.left, top: pos.top }}>
          {own.length > 1 && (
            <>
              <span className="fmenu__title">Funnel</span>
              {own.map((f) => (
                <button key={f.id} type="button" role="menuitemradio" aria-checked={funnelId === f.id} className={`fmenu__item${funnelId === f.id ? ' is-on' : ''}`} onClick={() => setFunnel(f.id)}>
                  <span className="fmenu__name">{f.name}</span>
                  {funnelId === f.id && <Check width={15} height={15} />}
                </button>
              ))}
            </>
          )}
          <span className="fmenu__title">{label}</span>
          {cycles.map((l) => (
            <button key={l.id} type="button" role="menuitemradio" aria-checked={launch.id === l.id} className={`fmenu__item${launch.id === l.id ? ' is-on' : ''}`} onClick={() => { setLaunch(l.id); setOpen(false); }}>
              <span><span className="fmenu__name">{l.name}</span>{l.is_current && <small>Actual</small>}</span>
              {launch.id === l.id && <Check width={15} height={15} />}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
