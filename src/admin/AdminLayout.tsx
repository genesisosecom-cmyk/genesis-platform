import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { CAMPUS_URL } from '../config';
import { LeadSoundToggle } from '../components/NewLeadSound';
import { ArrowLeft, Grid, Logout, Menu } from '../components/Icons';
import { CycleMenu, FunnelScope, FunnelSwitcher, useFunnels, type FunnelChoice } from '../funnels/FunnelContext';
import type { Funnel } from '../lib/types';
import { ThemeToggle } from './theme';
import { useVidrio } from './vidrio';
import { EmptyState } from './ui';
import { espacioDeFunnel, lugarDe, recordarEspacio, ultimoEspacio, useInactivos, type Entrada, type Lugar } from './espacios';

// Clave nueva con el rediseño: la barra arranca abierta, con los nombres a la vista.
const STORAGE_KEY = 'admin-rail';
/** Funnel elegido adentro de un espacio, cuando tiene más de uno del mismo tipo. */
const ELEGIDO = (id: string) => `admin-funnel:${id}`;

function readOpen() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'cerrada';
  } catch {
    return true;
  }
}

/** Le pone a la pantalla el funnel de su espacio. En los que miran todo el negocio, el que la persona elija. */
export default function AdminLayout() {
  const { pathname } = useLocation();
  const { funnels, funnelId, setFunnel } = useFunnels();
  const navigate = useNavigate();
  const lugar = lugarDe(pathname, ultimoEspacio());
  const espacio = lugar?.espacio ?? null;
  const propios = useMemo(() => (espacio?.kinds ? funnels.filter((f) => espacio.kinds!.includes(f.kind)) : []), [espacio, funnels]);
  const [, refrescar] = useState(0);
  let elegido: string | null = null;
  try {
    elegido = espacio ? localStorage.getItem(ELEGIDO(espacio.id)) : null;
  } catch {
    /* sin storage: el primero */
  }
  const propio = propios.find((f) => f.id === elegido) ?? propios[0] ?? null;

  useEffect(() => {
    if (espacio) recordarEspacio(espacio.id);
  }, [espacio]);

  // Elegir un funnel de otro espacio (las tarjetas de «Por funnel») lleva a ese espacio.
  const irAFunnel = useCallback(
    (id: FunnelChoice) => {
      const f = funnels.find((x) => x.id === id);
      const destino = espacioDeFunnel(f);
      if (!destino) return;
      try {
        localStorage.setItem(ELEGIDO(destino.id), id);
      } catch {
        /* sin storage */
      }
      if (destino.id === espacio?.id) refrescar((n) => n + 1);
      else navigate(destino.menu[0].to);
    },
    [funnels, espacio, navigate],
  );

  const conSelector = Boolean(lugar?.pestana.funnel);
  const alcance: FunnelChoice = espacio?.kinds ? propio?.id ?? 'all' : conSelector ? funnelId : 'all';
  return (
    <FunnelScope funnelId={alcance} setFunnel={conSelector ? setFunnel : irAFunnel}>
      <Marco lugar={lugar} propios={propios} />
    </FunnelScope>
  );
}

function Marco({ lugar, propios }: { lugar: Lugar | null; propios: Funnel[] }) {
  const espacio = lugar?.espacio ?? null;
  const entrada = lugar?.entrada ?? null;
  const conSelector = Boolean(lugar?.pestana.funnel);
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const { launch, loading } = useFunnels();
  const [open, setOpen] = useState(readOpen);
  const [menu, setMenu] = useState(false);
  const [mas, setMas] = useState(false);
  const barra = useVidrio<HTMLElement>();
  const hoja = useVidrio<HTMLDivElement>();
  const inactivos = useInactivos(espacio?.id === 'alumnos');
  const items = espacio?.menu ?? [];
  // En el celular el menú va abajo: hasta cinco entradas. Si hay más, las cuatro primeras y «Más».
  const abajo = items.length > 5 ? items.slice(0, 4) : items;
  const resto = items.length > 5 ? items.slice(4) : [];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, open ? 'abierta' : 'cerrada');
    } catch {
      /* sin storage: vale para esta visita */
    }
  }, [open]);

  useEffect(() => {
    setMenu(false);
    setMas(false);
  }, [pathname]);

  useEffect(() => {
    if (!mas && !menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMas(false); setMenu(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mas, menu]);

  const initial = (profile?.full_name || profile?.email || '?').charAt(0).toUpperCase();
  const destino = (i: Entrada) => (i.badge === 'inactivos' && inactivos ? `${i.to}?campus=atencion` : i.to);
  const aviso = (i: Entrada) => i.badge === 'inactivos' && inactivos > 0 && (
    <span className="rail__badge" title={`${inactivos} cliente${inactivos === 1 ? '' : 's'} sin entrar al campus hace 10 días o más`} aria-label={`${inactivos} clientes inactivos`}>{inactivos}</span>
  );
  // El ciclo se elige solo en los espacios de un funnel (en Webinar, la clase).
  const ciclo = espacio?.ciclo ? <CycleMenu funnels={propios} label={espacio.ciclo} /> : null;
  const sinFunnel = Boolean(espacio?.kinds && !loading && !propios.length);

  return (
    // reducedMotion="user": con «reducir movimiento» del sistema, Motion apaga las animaciones de movimiento.
    <MotionConfig reducedMotion="user">
    <div className={`admin${open ? ' admin--open' : ''}`}>
      <aside className="rail" aria-label={espacio ? `Menú de ${espacio.nombre}` : 'Menú'}>
        <div className="rail__top">
          <Link to="/admin" className="rail__item rail__volver" title={open ? undefined : 'Todos los espacios'}>
            <ArrowLeft width={18} height={18} />
            <span className="rail__label">Todos los espacios</span>
          </Link>
          <button type="button" className="icon-btn rail__toggle" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Achicar menú' : 'Expandir menú'} aria-expanded={open}>
            <Menu width={18} height={18} />
          </button>
        </div>
        {espacio && (
          <Link to={espacio.menu[0].to} className="rail__brand" title={espacio.nombre}>
            <span className="rail__logo" aria-hidden="true" />
            <span className="rail__label rail__brand-name">{espacio.nombre}</span>
          </Link>
        )}
        {ciclo}

        <nav className="rail__nav" aria-label={espacio?.nombre}>
          {items.map((i) => (
            <Link key={i.to} to={destino(i)} className={`rail__item${entrada?.to === i.to ? ' active' : ''}`} aria-current={entrada?.to === i.to ? 'page' : undefined} title={open ? undefined : i.label}>
              {/* Fondo de la sección activa: se desliza de un ítem al otro. */}
              {entrada?.to === i.to && <motion.span layoutId="rail-active" className="rail__active" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
              <i.icon width={18} height={18} />
              <span className="rail__label">{i.label}</span>
              {aviso(i)}
            </Link>
          ))}
        </nav>

        <div className="rail__bottom">
          {CAMPUS_URL && (
            <a href={CAMPUS_URL} className="rail__item" title={open ? undefined : 'Ir al campus'}>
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

      <div className="admin__main">
        <header className="admin__top">
          <Link to="/admin" className="icon-btn admin__volver" aria-label="Todos los espacios">
            <ArrowLeft width={18} height={18} />
          </Link>
          <div>
            {/* En qué espacio estás: acá y arriba del menú. */}
            {espacio && <span className="eyebrow">{espacio.nombre}</span>}
            <AnimatePresence mode="wait" initial={false}>
              <motion.h1 key={`${espacio?.id}-${entrada?.label}`} className="admin__title"
                initial={{ opacity: 0, y: 6, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -4, filter: 'blur(4px)' }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>
                {entrada?.label ?? 'Admin'}
              </motion.h1>
            </AnimatePresence>
            {espacio?.kinds && launch && !sinFunnel && <span className="admin__scope muted">{launch.name}</span>}
          </div>
          <div className="admin__tools">
            <ThemeToggle />
            <LeadSoundToggle className="icon-btn admin__sound" />
          </div>
        </header>
        {/* En el celular no hay barra lateral: la clase se elige debajo del título. */}
        {ciclo && <div className="admin__ciclo">{ciclo}</div>}
        {(entrada?.tabs || conSelector) && (
          <div className="admin__sub">
            {entrada?.tabs && (
              <nav className="tabs admin__tabs" aria-label={entrada.label}>
                {entrada.tabs.map((t) => <Link key={t.to} to={t.to} className={`tabs__link${lugar?.pestana.to === t.to ? ' active' : ''}`} aria-current={lugar?.pestana.to === t.to ? 'page' : undefined}>{t.label}</Link>)}
              </nav>
            )}
            {conSelector && <FunnelSwitcher />}
          </div>
        )}
        {/* Transición entre pantallas: la que se va sale hacia arriba y la nueva entra desde abajo. */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={pathname} className="admin__content"
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
            {sinFunnel ? (
              <EmptyState title={`Todavía no hay un funnel en ${espacio!.nombre}`} text={<>Cuando exista, sus números aparecen acá. Los ciclos se cargan en <Link className="link" to="/admin/crm">Configuración</Link>.</>} />
            ) : outlet}
          </motion.div>
        </AnimatePresence>
      </div>

      {items.length > 0 && (
        <nav ref={barra} className="mnav vidrio" aria-label={espacio?.nombre}>
          {abajo.map((i) => (
            <Link key={i.to} to={destino(i)} className={`mnav__item${entrada?.to === i.to ? ' is-on' : ''}`} aria-current={entrada?.to === i.to ? 'page' : undefined}>
              <i.icon width={20} height={20} />
              <span>{i.label === 'Clientes y pagos' ? 'Clientes' : i.label}</span>
              {aviso(i)}
            </Link>
          ))}
          {resto.length > 0 && (
            <button type="button" className={`mnav__item${mas || resto.some((i) => i.to === entrada?.to) ? ' is-on' : ''}`} onClick={() => setMas((m) => !m)} aria-haspopup="menu" aria-expanded={mas}>
              <Menu width={20} height={20} />
              <span>Más</span>
            </button>
          )}
        </nav>
      )}
      <AnimatePresence>
        {mas && (
          <>
            <motion.div key="fondo" className="mnav__scrim" onClick={() => setMas(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
            <motion.div key="hoja" ref={hoja} className="mnav__hoja vidrio" role="menu" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              {resto.map((i) => (
                <Link key={i.to} to={i.to} role="menuitem" className={`mnav__fila${entrada?.to === i.to ? ' is-on' : ''}`}>
                  <i.icon width={20} height={20} /> {i.label}
                </Link>
              ))}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
