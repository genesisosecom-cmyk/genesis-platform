import { useEffect, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type SVGProps } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { LeadSoundToggle } from '../components/NewLeadSound';
import { FunnelMenu, useFunnels } from '../funnels/FunnelContext';
import type { Funnel } from '../lib/types';
import {
  Bars,
  Book,
  Calendar,
  Chart,
  ChevronRight,
  Checklist,
  Coins,
  Doc,
  Folder,
  Grid,
  Headset,
  Home,
  Inbox,
  Layers,
  Logout,
  Menu,
  Moon,
  Phone,
  Rocket,
  Search,
  Sliders,
  Sun,
  Target,
  Team,
  Trend,
  User,
  Wallet,
  Wrench,
} from '../components/Icons';
// Orden: primero el modo claro del CSS viejo (generado), después el estilo del panel, que manda.
import './admin-light-legacy.css';
import './admin-ui.css';
// Estilo «portal»: sidebar con buscador, hero de color y tarjetas de KPI con sparkline.
import './admin-portal.css';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
interface Item {
  to: string;
  label: string;
  icon: Icon;
  end?: boolean;
  /** Tipos de funnel en los que se ve (con «Todos» se ve siempre). Sin esto, siempre. */
  kinds?: Funnel['kind'][];
}

/** Secciones de la barra lateral, agrupadas como en el diseño. */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'General',
    items: [
      { to: '/admin', label: 'Inicio', icon: Home, end: true },
      { to: '/admin/tareas', label: 'Tareas', icon: Checklist },
      { to: '/admin/sops', label: 'SOPs', icon: Folder },
    ],
  },
  {
    title: 'Ventas',
    items: [
      { to: '/admin/ventas', label: 'Ventas', icon: Trend },
      { to: '/admin/leads', label: 'Leads', icon: Target },
      { to: '/admin/preventa-wa', label: 'Pre-venta WhatsApp API', icon: Phone, kinds: ['webinar'] },
      // Métricas de landing, VSL, tests y ads: son del webinar.
      { to: '/admin/metricas', label: 'Métricas', icon: Bars, kinds: ['webinar'] },
      { to: '/admin/reportes-ventas', label: 'Reportes de ventas', icon: Chart },
      { to: '/admin/equipo', label: 'Equipo', icon: Team },
      { to: '/admin/crm', label: 'Config. CRM', icon: Sliders },
    ],
  },
  {
    title: 'Orgánico',
    items: [
      // Registro de contenido del funnel (no confundir con el contenido del campus).
      { to: '/admin/piezas', label: 'Contenido', icon: Layers, kinds: ['evergreen', 'otro'] },
    ],
  },
  {
    title: 'Paneles',
    items: [
      { to: '/admin/panel-sdr', label: 'Panel SDR', icon: Headset },
      { to: '/admin/panel-closer', label: 'Panel closer', icon: Phone },
    ],
  },
  {
    title: 'Campus',
    items: [
      { to: '/admin/onboarding', label: 'Onboarding', icon: Rocket },
      { to: '/admin/usuarios', label: 'Usuarios', icon: User },
      { to: '/admin/contenido', label: 'Contenido', icon: Book },
      { to: '/admin/herramientas', label: 'Herramientas', icon: Wrench },
    ],
  },
  {
    title: 'Formularios',
    items: [
      { to: '/admin/respuestas', label: 'Respuestas', icon: Inbox },
      { to: '/admin/formularios', label: 'Formularios', icon: Doc },
      { to: '/admin/agenda', label: 'Agenda', icon: Calendar },
    ],
  },
  {
    title: 'Finanzas',
    items: [
      { to: '/admin/clientes', label: 'Clientes y pagos', icon: Wallet },
      { to: '/admin/finanzas', label: 'Finanzas', icon: Coins },
    ],
  },
];

const THEME_KEY = 'admin-theme';
type Theme = 'light' | 'dark';

/** Modo elegido; si nunca se eligió, el del sistema. */
function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* sin storage */
  }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Sección activa (la más específica que coincide con la ruta). */
function useCurrent() {
  const { pathname } = useLocation();
  const all = GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));
  return all
    .filter((i) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

/** Los grupos de abajo se despliegan; el primero («General») va siempre a la vista. */
const [MAIN, ...FOLDABLE] = GROUPS;
const FOLD_ICON: Record<string, Icon> = { Ventas: Trend, Orgánico: Layers, Paneles: Headset, Campus: Book, Formularios: Inbox, Finanzas: Wallet };

const isOn = (i: Item, pathname: string) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`));

export default function AdminLayout() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const current = useCurrent();
  const { funnel, launch } = useFunnels();
  const visible = (items: Item[]) => items.filter((i) => !i.kinds || !funnel || i.kinds.includes(funnel.kind));
  const folds = FOLDABLE.map((g) => ({ ...g, items: visible(g.items) })).filter((g) => g.items.length);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [palette, setPalette] = useState(false);
  // Grupo desplegado: arranca en el de la sección activa.
  const [unfolded, setUnfolded] = useState<string | null>(() => FOLDABLE.find((g) => g.items.some((i) => isOn(i, pathname)))?.title ?? null);

  // Estilo del panel (admin-ui.css + admin-portal.css): va en <body> para alcanzar también a los modales y menús en portal.
  useEffect(() => {
    document.body.classList.add('admin-ui');
    return () => document.body.classList.remove('admin-ui');
  }, []);

  useEffect(() => {
    document.body.classList.toggle('admin-ui--light', theme === 'light');
    return () => document.body.classList.remove('admin-ui--light');
  }, [theme]);

  // Ctrl K / ⌘ K abre el buscador.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    const g = FOLDABLE.find((f) => f.items.some((i) => isOn(i, pathname)));
    if (g) setUnfolded(g.title);
  }, [pathname]);

  // Cambio de tema con un círculo que se expande desde el botón (View Transitions; sin soporte, cambia directo).
  const toggleTheme = (e: MouseEvent<HTMLButtonElement>) => {
    const next: Theme = theme === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* sin storage: vale para esta visita */
    }
    const apply = () => {
      document.body.classList.toggle('admin-ui--light', next === 'light');
      flushSync(() => setTheme(next));
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    doc.startViewTransition(apply).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    });
  };

  const initial = (profile?.full_name || profile?.email || '?').charAt(0).toUpperCase();
  const home = pathname === '/admin';
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

  const link = (i: Item, sub = false) => (
    <NavLink key={i.to} to={i.to} end={i.end} className={`rail__item${sub ? ' rail__item--sub' : ''}`}>
      {({ isActive }) => (
        <>
          {/* Marco de la sección activa: se desliza de un ítem al otro. */}
          {isActive && <motion.span layoutId="rail-active" className="rail__active" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
          {!sub && <i.icon width={16} height={16} />}
          <span className="rail__label">{i.label}</span>
        </>
      )}
    </NavLink>
  );

  return (
    // reducedMotion="user": con «reducir movimiento» del sistema, Motion apaga las animaciones de movimiento.
    <MotionConfig reducedMotion="user">
    <div className={`admin admin--open admin--portal${mobileOpen ? ' admin--mobile-open' : ''}`}>
      <aside className="rail" aria-label="Panel de control">
        <Link to="/admin" className="rail__brand" title="Genesis · Panel de control">
          <span className="rail__wordmark">GENESIS</span>
          <span className="rail__brand-tag">Superadmin</span>
        </Link>

        <button type="button" className="rail__search" onClick={() => setPalette(true)} aria-label="Buscar o ir a una sección">
          <Search width={15} height={15} />
          <span>Buscar o ir a…</span>
          <kbd>{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>

        <FunnelMenu />

        <nav className="rail__nav">
          <div className="rail__group">{visible(MAIN.items).map((i) => link(i))}</div>
          <div className="rail__sep" />
          <div className="rail__group">
            {folds.map((g) => {
              const Ico = FOLD_ICON[g.title] ?? Folder;
              const isOpen = unfolded === g.title;
              const has = g.items.some((i) => isOn(i, pathname));
              return (
                <div key={g.title} className={`rail__fold${isOpen ? ' is-open' : ''}${has ? ' has-active' : ''}`}>
                  <button type="button" className="rail__item rail__fold-btn" onClick={() => setUnfolded(isOpen ? null : g.title)} aria-expanded={isOpen}>
                    <Ico width={16} height={16} />
                    <span className="rail__label">{g.title}</span>
                    <ChevronRight className="rail__chev" width={14} height={14} />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div className="rail__sub" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
                        {g.items.map((i) => link(i, true))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
          <div className="rail__sep" />
          <div className="rail__group">
            <Link to="/" className="rail__item">
              <Grid width={16} height={16} />
              <span className="rail__label">Ir al campus</span>
            </Link>
          </div>
        </nav>

        <div className="rail__bottom">
          <div className="rail__me">
            <span className="rail__avatar">{initial}</span>
            <span className="rail__who">
              <strong>{profile?.full_name?.split(' ')[0] || 'Admin'}</strong>
              <small title={profile?.email}>{profile?.email}</small>
            </span>
            <button type="button" className="rail__icon" onClick={toggleTheme} aria-label={theme === 'light' ? 'Pasar a modo oscuro' : 'Pasar a modo claro'} title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}>
              {theme === 'light' ? <Moon width={15} height={15} /> : <Sun width={15} height={15} />}
            </button>
            <LeadSoundToggle className="rail__icon" />
            <button type="button" className="rail__icon" onClick={async () => { await logout(); navigate('/login', { replace: true }); }} aria-label="Cerrar sesión" title="Cerrar sesión">
              <Logout width={15} height={15} />
            </button>
          </div>
        </div>
      </aside>
      <AnimatePresence>
        {mobileOpen && <motion.div className="rail__scrim" onClick={() => setMobileOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />}
      </AnimatePresence>

      <div className="admin__main">
        <header className={`admin__top${home ? ' admin__top--home' : ''}`}>
          <button type="button" className="icon-btn admin__burger" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <Menu width={18} height={18} />
          </button>
          {!home && (
            <div>
              <span className="eyebrow">{current?.group ?? 'Superadmin'}</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.h1 key={current?.label ?? 'panel'} className="admin__title"
                  initial={{ opacity: 0, y: 6, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -4, filter: 'blur(4px)' }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>
                  {current?.label ?? 'Panel de control'}
                </motion.h1>
              </AnimatePresence>
              {/* Qué funnel y ciclo se está mirando (se cambia desde la barra lateral). */}
              <span className="admin__scope muted">{funnel ? `${funnel.name}${launch ? ` · ${launch.name}` : ''}` : 'Todos los funnels'}</span>
            </div>
          )}
        </header>
        {/* Transición entre pantallas: la que se va sale hacia arriba y la nueva entra desde abajo. */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={pathname} className="admin__content"
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
            {outlet}
          </motion.div>
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {palette && <CommandPalette items={[...visible(MAIN.items).map((i) => ({ ...i, group: MAIN.title })), ...folds.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })))]} onClose={() => setPalette(false)} onGo={(to) => { setPalette(false); navigate(to); }} />}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}

/** Buscador «Buscar o ir a…» (Ctrl K): filtra las secciones y va con Enter. */
function CommandPalette({ items, onClose, onGo }: { items: (Item & { group: string })[]; onClose: () => void; onGo: (to: string) => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = items.filter((i) => norm(`${i.label} ${i.group}`).includes(norm(q.trim())));
  useEffect(() => setSel(0), [q]);
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter' && list[sel]) onGo(list[sel].to);
  };
  return createPortal(
    <motion.div className="cmdk" onMouseDown={(e) => e.target === e.currentTarget && onClose()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
      <motion.div className="cmdk__panel" role="dialog" aria-label="Buscar" initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}>
        <label className="cmdk__search">
          <Search width={16} height={16} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Buscar o ir a…" aria-label="Buscar sección" />
          <kbd>Esc</kbd>
        </label>
        <ul className="cmdk__list" role="listbox">
          {list.length === 0 && <li className="cmdk__empty">Nada coincide con «{q}».</li>}
          {list.map((i, n) => (
            <li key={i.to} role="option" aria-selected={n === sel}>
              <button type="button" className={`cmdk__item${n === sel ? ' is-on' : ''}`} onMouseEnter={() => setSel(n)} onClick={() => onGo(i.to)}>
                <i.icon width={16} height={16} />
                <span>{i.label}</span>
                <small>{i.group}</small>
              </button>
            </li>
          ))}
        </ul>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
