import { useEffect, useState, type ComponentType, type SVGProps } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { LeadSoundToggle } from '../components/NewLeadSound';
import { FunnelMenu, useFunnels } from '../funnels/FunnelContext';
import type { Funnel } from '../lib/types';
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
  Rocket,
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
      { to: '/admin', label: 'Resumen', icon: Home, end: true },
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

  const toggleTheme = () => {
    const next: Theme = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* sin storage: vale para esta visita */
    }
  };

  useEffect(() => {
    setMobileOpen(false);
    setMenu(false);
  }, [pathname]);

  const initial = (profile?.full_name || profile?.email || '?').charAt(0).toUpperCase();
  const expanded = open || mobileOpen;

  return (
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
                <NavLink key={i.to} to={i.to} end={i.end} className="rail__item" title={expanded ? undefined : i.label}>
                  <i.icon width={18} height={18} />
                  <span className="rail__label">{i.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="rail__bottom">
          <Link to="/" className="rail__item" title={expanded ? undefined : 'Ir al campus'}>
            <Grid width={18} height={18} />
            <span className="rail__label">Ir al campus</span>
          </Link>
          <div className="rail__me">
            <button type="button" className="rail__item rail__avatar-btn" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} title={profile?.email}>
              <span className="rail__avatar">{initial}</span>
              <span className="rail__label rail__who">{profile?.full_name || profile?.email}</span>
            </button>
            {menu && (
              <div className="rail__menu glass" role="menu">
                <span className="muted rail__menu-email">{profile?.email}</span>
                <button type="button" className="rail__menu-item" role="menuitem" onClick={async () => { await logout(); navigate('/login', { replace: true }); }}>
                  <Logout width={16} height={16} /> Cerrar sesión
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
      {mobileOpen && <div className="rail__scrim" onClick={() => setMobileOpen(false)} />}

      <div className="admin__main">
        <header className="admin__top">
          <button type="button" className="icon-btn admin__burger" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <Menu width={18} height={18} />
          </button>
          <div>
            <span className="eyebrow">{current?.group ?? 'Superadmin'}</span>
            <h1 className="admin__title">{current?.label ?? 'Panel de control'}</h1>
            {/* Qué funnel y ciclo se está mirando (se cambia desde la barra lateral). */}
            <span className="admin__scope muted">{funnel ? `${funnel.name}${launch ? ` · ${launch.name}` : ''}` : 'Todos los funnels'}</span>
          </div>
          <div className="admin__tools">
            <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={theme === 'light' ? 'Pasar a modo oscuro' : 'Pasar a modo claro'} title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}>
              {theme === 'light' ? <Moon width={18} height={18} /> : <Sun width={18} height={18} />}
            </button>
            <LeadSoundToggle className="icon-btn admin__sound" />
          </div>
        </header>
        <div className="admin__content fade-in" key={current?.to}>
          <Outlet />
        </div>
      </div>
    </div>
  );
}
