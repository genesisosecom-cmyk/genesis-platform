import { useEffect, useState, type ComponentType, type MouseEvent, type SVGProps } from 'react';
import { flushSync } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { CAMPUS_URL } from '../config';
import { LeadSoundToggle } from '../components/NewLeadSound';
import { FunnelMenu, useFunnels } from '../funnels/FunnelContext';
import type { Funnel } from '../lib/types';
import { fetchClients } from './api';
import { clientActivity, fetchActivityInputs, needsAttention } from './activity';
import {
  Bars,
  Book,
  Calendar,
  Chart,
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
  Play,
  Rocket,
  Sliders,
  Sun,
  Target,
  Team,
  Trend,
  Trophy,
  Vault,
  User,
  UserCheck,
  Wallet,
  Wrench,
  Chat,
} from '../components/Icons';
// Orden: primero el modo claro del CSS viejo (generado), después el estilo del panel, que manda.
import './admin-light-legacy.css';
import './admin-ui.css';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
interface Item {
  to: string;
  label: string;
  icon: Icon;
  end?: boolean;
  /** Tipos de funnel en los que se ve (con «Todos» se ve siempre). Sin esto, siempre. */
  kinds?: Funnel['kind'][];
  /** Mira todo el negocio: no cambia con el funnel elegido. */
  global?: boolean;
  /** Aviso con número al lado del ítem (por ahora, clientes inactivos en el campus). */
  badge?: 'inactivos';
}

/** Secciones de la barra lateral, agrupadas como en el diseño. */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'General',
    items: [
      // El negocio entero (low ticket + mentoría) y cada persona con sus pagos, LTV, conexiones y uso.
      { to: '/admin', label: 'Resumen', icon: Home, end: true, global: true },
      { to: '/admin/personas', label: 'Personas', icon: UserCheck, global: true },
      { to: '/admin/resumen-mentoria', label: 'Resumen de mentoría', icon: Chart },
      { to: '/admin/tareas', label: 'Tareas', icon: Checklist },
      { to: '/admin/sops', label: 'SOPs', icon: Folder },
    ],
  },
  {
    title: 'Ventas',
    items: [
      { to: '/admin/ventas', label: 'Ventas', icon: Trend },
      { to: '/admin/leads', label: 'Leads', icon: Target },
      // Métricas de landing, VSL, tests y ads: son del webinar.
      { to: '/admin/metricas', label: 'Métricas', icon: Bars, kinds: ['webinar'] },
      { to: '/admin/reportes-ventas', label: 'Reportes de ventas', icon: Chart },
      // Las tres landings del low ticket (Fast Roadmap + Test Builder) y sus ventas en Whop.
      { to: '/admin/landings', label: 'Landings low ticket', icon: Rocket },
    ],
  },
  {
    title: 'Llamadas',
    items: [
      // Citas del calendario prioritario de GHL, con la rutina del closer.
      { to: '/admin/agendas', label: 'Agendas', icon: Calendar },
      // Quién vino a la clase (lista de Zoom) y quién no, cruzado con las agendas.
      { to: '/admin/asistencia', label: 'Asistencia', icon: UserCheck, kinds: ['webinar'] },
      // Banco de llamadas: grabaciones de Fathom.
      { to: '/admin/llamadas', label: 'Grabaciones', icon: Play },
      // Análisis con IA de las llamadas: objeciones, frases y desempeño de cada closer.
      { to: '/admin/objeciones', label: 'Banco de objeciones', icon: Chat },
    ],
  },
  {
    title: 'Equipo comercial',
    items: [
      { to: '/admin/equipo', label: 'Equipo', icon: Team },
      { to: '/admin/panel-sdr', label: 'Panel SDR', icon: Headset },
      { to: '/admin/panel-closer', label: 'Panel closer', icon: Phone },
      { to: '/admin/crm', label: 'Config. CRM', icon: Sliders },
    ],
  },
  {
    title: 'Orgánico',
    items: [
      // Registro de contenido del funnel (no confundir con el contenido del campus).
      { to: '/admin/piezas', label: 'Contenido', icon: Layers, kinds: ['evergreen', 'otro'] },
      // Wins y casos de éxito de los clientes, con capturas para marketing.
      { to: '/admin/testimonios', label: 'Wins y casos', icon: Trophy },
    ],
  },
  {
    title: 'Campus',
    items: [
      { to: '/admin/onboarding', label: 'Onboarding', icon: Rocket },
      { to: '/admin/usuarios', label: 'Usuarios', icon: User },
      { to: '/admin/contenido', label: 'Contenido', icon: Book },
      { to: '/admin/herramientas', label: 'Herramientas', icon: Wrench },
      // Los tests de los alumnos (visto bueno y costo opcionales).
      { to: '/admin/test-builder', label: 'Test Builder', icon: Rocket },
      // Qué lee cada cuenta del método y qué intentos frenaron los controles de la IA.
      { to: '/admin/seguridad-ia', label: 'Seguridad de la IA', icon: Vault },
      // Los contactos que brinda Genesis en el Test Builder y quién pidió cada uno.
      { to: '/admin/contactos', label: 'Contactos', icon: Phone },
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
      { to: '/admin/clientes', label: 'Clientes y pagos', icon: Wallet, badge: 'inactivos' },
      { to: '/admin/finanzas', label: 'Finanzas', icon: Coins },
    ],
  },
];

/** Clientes activos que no entran al campus hace 10 días o más (o nunca entraron). Se refresca cada 10 min. */
function useInactiveClients() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const run = () =>
      Promise.all([fetchClients(), fetchActivityInputs()])
        .then(([clients, byUser]) => { if (alive) setN(clients.filter((c) => needsAttention(c, clientActivity(c, byUser))).length); })
        .catch(() => undefined);
    run();
    const t = window.setInterval(run, 10 * 60 * 1000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);
  return n;
}

const STORAGE_KEY = 'admin-rail-open';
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

function readOpen() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Sección activa (la más específica que coincide con la ruta). */
function useCurrent() {
  const { pathname } = useLocation();
  const all = GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));
  return all
    .filter((i) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

export default function AdminLayout() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const current = useCurrent();
  const { funnel, launch } = useFunnels();
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.kinds || !funnel || i.kinds.includes(funnel.kind)) })).filter((g) => g.items.length);
  const [open, setOpen] = useState(readOpen);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, open ? '1' : '0');
    } catch {
      /* sin storage: la barra arranca cerrada */
    }
  }, [open]);

  // Estilo del panel (admin-ui.css): va en <body> para alcanzar también a los modales y menús en portal.
  useEffect(() => {
    document.body.classList.add('admin-ui');
    return () => document.body.classList.remove('admin-ui');
  }, []);

  useEffect(() => {
    document.body.classList.toggle('admin-ui--light', theme === 'light');
    return () => document.body.classList.remove('admin-ui--light');
  }, [theme]);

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

  useEffect(() => {
    setMobileOpen(false);
    setMenu(false);
  }, [pathname]);

  const inactive = useInactiveClients();
  const initial = (profile?.full_name || profile?.email || '?').charAt(0).toUpperCase();
  const expanded = open || mobileOpen;

  return (
    // reducedMotion="user": con «reducir movimiento» del sistema, Motion apaga las animaciones de movimiento.
    <MotionConfig reducedMotion="user">
    <div className={`admin${expanded ? ' admin--open' : ''}${mobileOpen ? ' admin--mobile-open' : ''}`}>
      <aside className="rail" aria-label="Panel de control">
        <button type="button" className="rail__item rail__toggle" onClick={() => (window.matchMedia('(max-width: 900px)').matches ? setMobileOpen(false) : setOpen((o) => !o))} aria-label={expanded ? 'Achicar menú' : 'Expandir menú'} aria-expanded={expanded}>
          <Menu width={18} height={18} />
        </button>
        <div className="rail__sep" />
        <Link to="/admin" className="rail__brand" title="Genesis · Panel de control">
          <span className="rail__logo">G</span>
          <span className="rail__label rail__brand-name">Genesis <small>Superadmin</small></span>
        </Link>
        <FunnelMenu />

        <nav className="rail__nav">
          {groups.map((g) => (
            <div key={g.title} className="rail__group">
              <span className="rail__group-title">{g.title}</span>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.badge === 'inactivos' && inactive ? `${i.to}?campus=atencion` : i.to} end={i.end} className="rail__item" title={expanded ? undefined : i.label}>
                  {({ isActive }) => (
                    <>
                      {/* Fondo de la sección activa: se desliza de un ítem al otro. */}
                      {isActive && <motion.span layoutId="rail-active" className="rail__active" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                      <i.icon width={18} height={18} />
                      <span className="rail__label">{i.label}</span>
                      {i.badge === 'inactivos' && inactive > 0 && (
                        <span className="rail__badge" title={`${inactive} cliente${inactive === 1 ? '' : 's'} sin entrar al campus hace 10 días o más`} aria-label={`${inactive} clientes inactivos`}>{inactive}</span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="rail__bottom">
          {CAMPUS_URL && (
            <a href={CAMPUS_URL} className="rail__item" title={expanded ? undefined : 'Ir al campus'}>
              <Grid width={18} height={18} />
              <span className="rail__label">Ir al campus</span>
            </a>
          )}
          <div className="rail__me">
            <button type="button" className="rail__item rail__avatar-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} title={profile?.email}>
              <span className="rail__avatar">{initial}</span>
              <span className="rail__label rail__who">{profile?.full_name || profile?.email}</span>
            </button>
            <AnimatePresence>
              {menu && (
                <motion.div className="rail__menu glass" role="menu"
                  initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }} style={{ transformOrigin: 'bottom left' }}>
                  <span className="muted rail__menu-email">{profile?.email}</span>
                  <button type="button" className="rail__menu-item" role="menuitem" onClick={async () => { await logout(); navigate('/login', { replace: true }); }}>
                    <Logout width={16} height={16} /> Cerrar sesión
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </aside>
      <AnimatePresence>
        {mobileOpen && <motion.div className="rail__scrim" onClick={() => setMobileOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />}
      </AnimatePresence>

      <div className="admin__main">
        <header className="admin__top">
          <button type="button" className="icon-btn admin__burger" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <Menu width={18} height={18} />
          </button>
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
            <span className="admin__scope muted">{current?.global ? 'Todo el negocio' : funnel ? `${funnel.name}${launch ? ` · ${launch.name}` : ''}` : 'Todos los funnels'}</span>
          </div>
          <div className="admin__tools">
            <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'light' ? 'Pasar a modo oscuro' : 'Pasar a modo claro'} title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={theme} className="admin__theme-icon"
                  initial={{ opacity: 0, rotate: -90, scale: 0.6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 90, scale: 0.6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                  {theme === 'light' ? <Moon width={18} height={18} /> : <Sun width={18} height={18} />}
                </motion.span>
              </AnimatePresence>
            </button>
            <LeadSoundToggle className="icon-btn admin__sound" />
          </div>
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
    </div>
    </MotionConfig>
  );
}
