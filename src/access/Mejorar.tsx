import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Check } from '../components/Icons';
import { SOPORTE_LINK, WHOP_COMPRAS_URL } from '../config';
import { LockIcon } from './Locked';
import { leerMejora, pagarDiferencia, type Mejora } from './cambioDePlan';
import './mejorar.css';

/**
 * Lo que ve el plan de USD 49 al entrar a Genesis AI o a Anuncios: qué suma el Plan completo, cuánto se cobra y el botón.
 * Lo que se cobra lo dice el servidor (lp/mejorar): la diferencia sobre la misma suscripción o, si no se puede, el
 * checkout del plan entero. El texto siempre dice lo que se va a cobrar. Estructura tomada del aviso de plan de 21st
 * (https://21st.dev/@preetsuthar17/components/billing-upgrade-prompt), con el estilo del campus.
 */
const SUMA = [
  { que: 'Genesis AI', como: 'Le preguntás lo tuyo y te contesta con el método de Genesis.' },
  { que: 'Ad Radar', como: 'Buscás los anuncios que están escalando en tu nicho.' },
  { que: 'Funnel Hacking', como: 'Elegís una marca y ves qué anuncios corre y a qué página manda.' },
];
const dia = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' }) : '');

const CADA = 3000;
const INTENTOS = 30; // un minuto y medio; el cobro suele confirmarse en segundos
type Paso = 'inicio' | 'confirmar' | 'cobrando' | 'demora' | 'listo';

export default function Mejorar({ titulo, embedded = false }: { titulo: string; embedded?: boolean }) {
  const { refreshProfile } = useAuth();
  const [m, setM] = useState<Mejora | null>(null);
  const [falla, setFalla] = useState(false);
  const [paso, setPaso] = useState<Paso>('inicio');
  const [aviso, setAviso] = useState('');
  const vivo = useRef(true);
  const timer = useRef(0);
  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; window.clearTimeout(timer.current); };
  }, []);

  const terminar = useCallback(() => { setPaso('listo'); refreshProfile(); }, [refreshProfile]);
  const rechazada = (x: Mejora) => {
    setM(x);
    setPaso('inicio');
    setAviso(x.modo === 'diferencia' && x.ultimo?.startsWith('refund')
      ? 'Whop cobró la diferencia y no pudo cambiar tu plan, así que te devuelve ese pago. Escribinos y lo resolvemos.'
      : 'Tu tarjeta no aceptó el cobro y no se te cobró nada. Podés cambiarla en Whop y probar de nuevo.');
  };

  /** Mira hasta que Whop confirma. `antes` es el último intento que ya estaba: si no cambió, todavía no hay respuesta. */
  const esperar = useCallback((antes: string | null, n = 0) => {
    timer.current = window.setTimeout(async () => {
      const x = await leerMejora().catch(() => null);
      if (!vivo.current) return;
      if (x?.modo === 'listo') return terminar();
      if (x?.modo === 'diferencia' && x.ultimo_at && x.ultimo_at !== antes && x.ultimo !== 'pending') return rechazada(x);
      if (n >= INTENTOS) return setPaso('demora');
      esperar(antes, n + 1);
    }, CADA);
  }, [terminar]);

  const cargar = useCallback(async () => {
    setFalla(false);
    try {
      const x = await leerMejora();
      if (!vivo.current) return;
      setM(x);
      if (x.modo === 'listo') return terminar();
      if (x.modo === 'pendiente') { setPaso('cobrando'); esperar(null); }
    } catch {
      if (vivo.current) setFalla(true);
    }
  }, [esperar, terminar]);
  useEffect(() => { void cargar(); }, [cargar]);

  const pagar = async () => {
    if (m?.modo !== 'diferencia') return;
    setAviso('');
    setPaso('cobrando');
    try {
      const x = await pagarDiferencia();
      if (!vivo.current) return;
      if (x.modo === 'listo') return terminar();
      if (x.modo === 'pendiente') return esperar(m.ultimo_at ?? null);
      if (x.modo === 'checkout') {
        setM(x);
        setPaso('inicio');
        return setAviso(x.rechazo ? 'No pudimos cobrar solo la diferencia y no se te cobró nada. Escribinos y lo resolvemos, o seguí con el plan entero.' : '');
      }
      rechazada(x);
    } catch {
      // Se cortó la conexión: puede haberse cobrado. No se ofrece pagar de nuevo hasta saberlo.
      if (vivo.current) esperar(m.ultimo_at ?? null);
    }
  };

  const Titulo = embedded ? 'h2' : 'h1';
  return (
    <div className="mejorar-caja">
      <section className="mejorar glass fade-in" aria-label={titulo}>
        <header className="mejorar__cabeza">
          <span className="mejorar__icono"><LockIcon width={20} height={20} /></span>
          <Titulo className="mejorar__titulo">{titulo}</Titulo>
          <p className="mejorar__sub">Pasate desde acá y se abre en el momento, con tu misma cuenta.</p>
        </header>

        <div className="mejorar__suma">
          <ul className="mejorar__lista">
            {SUMA.map((s) => (
              <li key={s.que}>
                <Check width={16} height={16} aria-hidden="true" />
                <span><strong>{s.que}</strong>{s.como}</span>
              </li>
            ))}
          </ul>
          <p className="mejorar__queda">Lo que ya tenés sigue igual: el Fast Roadmap y el Test Builder con sus 13 agentes.</p>
        </div>

        <div className="mejorar__pago" aria-live="polite">
          {falla ? (
            <>
              <p className="mejorar__detalle">No pudimos ver tu suscripción. Revisá tu conexión y probá de nuevo.</p>
              <button type="button" className="btn btn--primary btn--lg" onClick={() => void cargar()}>Probar de nuevo</button>
            </>
          ) : paso === 'listo' ? (
            <>
              <p className="mejorar__precio">Listo</p>
              <p className="mejorar__detalle">Tu Plan completo está activo. Estamos abriendo todo.</p>
              <span className="spinner" aria-hidden="true" />
            </>
          ) : paso === 'cobrando' ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <p className="mejorar__fuerte">Confirmando el cobro con Whop</p>
              <p className="mejorar__detalle">Tarda unos segundos. No hace falta que pagues de nuevo.</p>
            </>
          ) : paso === 'demora' ? (
            <>
              <p className="mejorar__fuerte">El cobro está tardando</p>
              <p className="mejorar__detalle">Whop todavía no lo confirmó. Cuando lo haga, esto se abre solo. Si pasa más de una hora, escribinos.</p>
              <button type="button" className="btn btn--ghost btn--lg" onClick={() => { setPaso('inicio'); setM(null); void cargar(); }}>Volver a mirar</button>
              <a className="mejorar__link" href={SOPORTE_LINK} target="_blank" rel="noreferrer">Escribir a soporte</a>
            </>
          ) : !m ? (
            <span className="spinner" role="status" aria-label="Viendo tu suscripción" />
          ) : m.modo === 'diferencia' ? (
            <Diferencia m={m} aviso={aviso} confirmar={paso === 'confirmar'} onPedir={() => setPaso('confirmar')} onNo={() => setPaso('inicio')} onSi={() => void pagar()} />
          ) : m.modo === 'checkout' ? (
            <Checkout m={m} aviso={aviso} />
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Aviso({ texto }: { texto: string }) {
  if (!texto) return null;
  return (
    <p className="mejorar__aviso" role="alert">
      {texto} <a className="mejorar__link" href={WHOP_COMPRAS_URL} target="_blank" rel="noreferrer">Abrir Whop</a> · <a className="mejorar__link" href={SOPORTE_LINK} target="_blank" rel="noreferrer">Soporte</a>
    </p>
  );
}

function Diferencia({ m, aviso, confirmar, onPedir, onNo, onSi }: { m: Extract<Mejora, { modo: 'diferencia' }>; aviso: string; confirmar: boolean; onPedir: () => void; onNo: () => void; onSi: () => void }) {
  const fecha = dia(m.renueva);
  return (
    <>
      <p className="mejorar__rotulo">Hoy pagás solo la diferencia</p>
      <p className="mejorar__precio"><small>hasta</small> USD {m.tope}</p>
      <p className="mejorar__detalle">
        Se cobra según los días que te quedan{fecha ? ` hasta el ${fecha}` : ' de tu período'}, así que puede ser menos.
      </p>
      <p className="mejorar__detalle">{fecha ? `Desde el ${fecha}` : 'Desde la próxima renovación'}, USD {m.precio} cada 4 semanas en lugar de USD {m.precio - m.tope}.</p>
      <Aviso texto={aviso} />
      {confirmar ? (
        <div className="mejorar__confirmar" role="group" aria-label="Confirmar el cobro">
          <p className="mejorar__fuerte">¿Le cobramos la diferencia a la tarjeta que usás en Whop?</p>
          <button type="button" className="btn btn--primary btn--lg" autoFocus onClick={onSi}>Sí, cobrar hasta USD {m.tope}</button>
          <button type="button" className="btn btn--ghost btn--lg" onClick={onNo}>Ahora no</button>
        </div>
      ) : (
        <button type="button" className="btn btn--primary btn--lg" onClick={onPedir}>Pagar la diferencia</button>
      )}
      <p className="mejorar__chico">Es la misma suscripción: no te queda ninguna de más. Impuestos aparte, si tu país los cobra.</p>
    </>
  );
}

function Checkout({ m, aviso }: { m: Extract<Mejora, { modo: 'checkout' }>; aviso: string }) {
  const fecha = dia(m.renueva);
  return (
    <>
      <p className="mejorar__rotulo">Plan completo</p>
      <p className="mejorar__precio">USD {m.precio} <small>cada 4 semanas</small></p>
      {m.otra === 'sigue' && (
        <p className="mejorar__detalle">
          Hoy se cobran los USD {m.precio} enteros, en una suscripción nueva. Después cancelá la de USD 49 en{' '}
          <a className="mejorar__link" href={WHOP_COMPRAS_URL} target="_blank" rel="noreferrer">tu cuenta de Whop</a> para no pagar las dos.
        </p>
      )}
      {m.otra === 'termina' && (
        <p className="mejorar__detalle">Hoy se cobran los USD {m.precio}, en una suscripción nueva. La de USD 49 ya la cancelaste{fecha ? ` y termina el ${fecha}` : ''}.</p>
      )}
      {m.otra === 'no' && <p className="mejorar__detalle">Hoy se cobran los USD {m.precio} y se renueva cada 4 semanas.</p>}
      <Aviso texto={aviso} />
      <a className="btn btn--primary btn--lg" href={m.url} target="_blank" rel="noreferrer">Pasarme por USD {m.precio}</a>
      <p className="mejorar__chico">Se paga en Whop, en tu navegador. Cuando vuelvas a la app ya está abierto.</p>
    </>
  );
}
