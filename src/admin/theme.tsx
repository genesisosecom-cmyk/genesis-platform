// Aspecto de la app de admin: pone la clase admin-ui en <body> (así alcanza a los modales y menús en
// portal, al login y a las pantallas del equipo) y maneja el modo claro u oscuro, que se guarda en el navegador.
import { createContext, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Moon, Sun } from '../components/Icons';
// Orden: primero el modo claro del CSS viejo (generado), después el diseño del admin, que manda.
import './admin-light-legacy.css';
import { ESTILO_BARRAS } from './charts/barras';
import './admin-ui.css';

type Theme = 'light' | 'dark';
const THEME_KEY = 'admin-theme';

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

const Ctx = createContext<{ theme: Theme; toggle: (e: MouseEvent<HTMLButtonElement>) => void } | null>(null);

export function AdminThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    document.body.classList.add('admin-ui');
    document.body.dataset.barras = ESTILO_BARRAS;
    return () => { document.body.classList.remove('admin-ui'); delete document.body.dataset.barras; };
  }, []);

  useEffect(() => {
    document.body.classList.toggle('admin-ui--light', theme === 'light');
    // La barra del navegador del celular, del mismo color que el fondo.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f1eee8' : '#0e0d0c');
    return () => document.body.classList.remove('admin-ui--light');
  }, [theme]);

  // Cambio de tema con un círculo que se expande desde el botón (View Transitions; sin soporte, cambia directo).
  const value = useMemo(() => ({
    theme,
    toggle: (e: MouseEvent<HTMLButtonElement>) => {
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
    },
  }), [theme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Botón de modo claro u oscuro. */
export function ThemeToggle() {
  const ctx = useContext(Ctx);
  if (!ctx) return null;
  const { theme, toggle } = ctx;
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={theme === 'light' ? 'Pasar a modo oscuro' : 'Pasar a modo claro'} title={theme === 'light' ? 'Modo oscuro' : 'Modo claro'}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={theme} className="admin__theme-icon"
          initial={{ opacity: 0, rotate: -90, scale: 0.6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 90, scale: 0.6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
          {theme === 'light' ? <Moon width={18} height={18} /> : <Sun width={18} height={18} />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
