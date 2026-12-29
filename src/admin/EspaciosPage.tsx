import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { useAuth } from '../auth/AuthContext';
import { CAMPUS_URL } from '../config';
import { ArrowRight, Grid, Logout } from '../components/Icons';
import { LeadSoundToggle } from '../components/NewLeadSound';
import { useFunnels } from '../funnels/FunnelContext';
import { fetchFunnelOverview } from '../funnels/api';
import { useAsync } from '../lib/useAsync';
import { ThemeToggle } from './theme';
import { useVidrio } from './vidrio';
import { fetchResumen, plataTotal, porMoneda } from './negocio/api';
import { ESPACIOS, espacioDeFunnel, useInactivos, type EspacioId } from './espacios';

const LinkVidrio = motion.create(Link);

const num = (n: number) => n.toLocaleString('es-AR');
const cuantos = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

/** La animación va en la misma tarjeta: si se apaga el contenedor, el vidrio no ve lo que tiene detrás. */
function Tarjeta({ to, orden, children }: { to: string; orden: number; children: ReactNode }) {
  const ref = useVidrio<HTMLAnchorElement>({ borde: 26, fuerza: 26 });
  return (
    <LinkVidrio ref={ref} to={to} className="espacio vidrio" whileTap={{ scale: 0.99 }}
      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: orden * 0.05, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </LinkVidrio>
  );
}

/**
 * Vista inicial del admin: los cinco espacios. Se entra a uno y adentro se ve solo su menú.
 * Los números son una ayuda: si alguno no carga, su tarjeta queda sin la línea y se entra igual.
 */
export default function EspaciosPage() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const { funnels } = useFunnels();
  const inactivos = useInactivos();
  const mes = useAsync(async () => {
    const hasta = new Date();
    return fetchResumen(new Date(hasta.getTime() - 30 * 86400000), hasta).catch(() => null);
  }, []);
  const ids = funnels.map((f) => f.id).join(',');
  const porFunnel = useAsync(async () => Promise.all(funnels.map(async (f) => ({ espacio: espacioDeFunnel(f)?.id, o: await fetchFunnelOverview(f.id).catch(() => null) }))), [ids]);

  const linea = useMemo(() => {
    const out: Partial<Record<EspacioId, { n: string; t: string; alerta?: boolean }>> = {};
    if (mes.data) {
      const low = mes.data.ingresos.filter((i) => i.origen === 'low_ticket');
      out.negocio = { n: plataTotal(porMoneda(mes.data.ingresos, (i) => i.cobrado - i.devuelto)), t: 'netos en 30 días' };
      const v = low.reduce((s, i) => s + i.primeros, 0);
      out['low-ticket'] = { n: num(v), t: `${v === 1 ? 'venta' : 'ventas'} en 30 días` };
    }
    for (const id of ['webinar', 'organico'] as const) {
      const suyos = (porFunnel.data ?? []).filter((x) => x.espacio === id && x.o);
      if (suyos.length) {
        const cierres = suyos.reduce((s, x) => s + x.o!.cierres, 0);
        out[id] = { n: num(suyos.reduce((s, x) => s + x.o!.leads, 0)), t: `leads y ${cuantos(cierres, 'venta', 'ventas')} en total` };
      }
    }
    if (inactivos) out.alumnos = { n: num(inactivos), t: 'sin entrar al campus hace 10 días o más', alerta: true };
    return out;
  }, [mes.data, porFunnel.data, inactivos]);

  const nombre = profile?.full_name?.trim().split(/\s+/)[0];
  return (
    <MotionConfig reducedMotion="user">
      <div className="espacios">
        <header className="espacios__top">
          <span className="espacios__marca"><span className="rail__logo" aria-hidden="true" /> Genesis</span>
          <div className="admin__tools">
            {CAMPUS_URL && <a href={CAMPUS_URL} className="icon-btn" aria-label="Ir al campus" title="Ir al campus"><Grid width={18} height={18} /></a>}
            <ThemeToggle />
            <LeadSoundToggle className="icon-btn admin__sound" />
            <button type="button" className="icon-btn" onClick={async () => { await logout(); navigate('/login', { replace: true }); }} aria-label="Cerrar sesión" title={`Cerrar sesión${profile?.email ? ` · ${profile.email}` : ''}`}><Logout width={18} height={18} /></button>
          </div>
        </header>
        <main className="espacios__cuerpo">
          <h1 className="espacios__titulo">{nombre ? `Hola, ${nombre}` : 'Hola'}<span>¿Dónde vas a trabajar?</span></h1>
          <ul className="espacios__lista">
            {ESPACIOS.map((e, i) => {
              const l = linea[e.id];
              return (
                <li key={e.id}>
                  <Tarjeta to={e.menu[0].to} orden={i}>
                    <span className="espacio__cab">
                      <span className="espacio__icono"><e.icon width={20} height={20} /></span>
                      <ArrowRight className="espacio__flecha" width={18} height={18} />
                    </span>
                    <span className="espacio__nombre">{e.nombre}</span>
                    <span className="espacio__para">{e.para}</span>
                    <span className={`espacio__dato${l?.alerta ? ' is-alerta' : ''}`}>{l && <><strong>{l.n}</strong> {l.t}</>}</span>
                  </Tarjeta>
                </li>
              );
            })}
          </ul>
        </main>
      </div>
    </MotionConfig>
  );
}
