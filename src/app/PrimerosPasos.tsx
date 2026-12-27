import { Link } from 'react-router-dom';
import VerTutorial from '../ayuda/VerTutorial';
import { tutorialDe } from '../ayuda/tutoriales';
import { Check } from '../components/Icons';
import { desktop } from '../testbuilder/desktop';
import type { EstadoClaude } from './escritorio';
import './app-inicio.css';

type Paso = { id: string; titulo: string; texto: string; hecho: boolean; accion: React.ReactNode; tutorial?: string };

/**
 * Lo primero que ve quien recién compró: tres pasos en orden, con el que toca abierto y su botón. Cuando están los
 * tres, desaparece. (Estructura de lista con el paso activo destacado: 21st.dev/@ephraimduncan/components/onboarding-02)
 */
export default function PrimerosPasos({ claude, clase, vioClase, tieneTest }: { claude: EstadoClaude; clase: string | null; vioClase: boolean; tieneTest: boolean }) {
  const pasos: Paso[] = [
    {
      id: 'claude', titulo: 'Conectá tu Claude', hecho: claude === 'conectado', tutorial: 'conectar-claude',
      texto: 'Los agentes trabajan con tu cuenta de Claude. Necesitás un plan pago (Pro, Max o Ultra).',
      accion: <button type="button" className="btn btn--primary" onClick={() => void desktop()?.openSettings()}>Conectar mi Claude</button>,
    },
    {
      id: 'clase', titulo: 'Mirá la primera clase del Fast Roadmap', hecho: vioClase,
      texto: 'Es el camino corto para lanzar: qué vender, cómo armar la oferta y cómo salir a testear.',
      accion: clase ? <Link className="btn btn--primary" to={clase}>Ver la clase</Link> : null,
    },
    {
      id: 'test', titulo: 'Creá tu primer test', hecho: tieneTest,
      texto: 'En el Test Builder, 13 agentes te llevan paso a paso desde elegir el producto hasta leer los números.',
      accion: <Link className="btn btn--primary" to="/test-builder">Abrir el Test Builder</Link>,
    },
  ];
  const listos = pasos.filter((p) => p.hecho).length;
  const actual = pasos.find((p) => !p.hecho && !(p.id === 'claude' && claude === 'revisando'));
  if (listos === pasos.length) return null;
  return (
    <section className="card pasos1" aria-labelledby="pasos1-t">
      <header className="pasos1__head">
        <h2 id="pasos1-t" className="pasos1__title">Primeros pasos</h2>
        <span className="pasos1__n">{listos} de {pasos.length}</span>
      </header>
      <ol className="pasos1__list">
        {pasos.map((p, i) => {
          const abierto = p === actual;
          return (
            <li key={p.id} className={`pasos1__item${p.hecho ? ' is-ok' : abierto ? ' is-on' : ''}`} aria-current={abierto ? 'step' : undefined}>
              <span className="pasos1__num" aria-hidden="true">{p.hecho ? <Check width={13} height={13} /> : i + 1}</span>
              <div className="pasos1__txt">
                <strong>{p.titulo}{p.hecho && <span className="solo-lector"> (listo)</span>}</strong>
                {abierto && <p>{p.texto}</p>}
                {abierto && <div className="pasos1__accion">{p.accion}</div>}
                {abierto && p.tutorial && <VerTutorial t={tutorialDe(p.tutorial)} />}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
