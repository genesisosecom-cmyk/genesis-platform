import { Link } from 'react-router-dom';
import { formatMinutes, moduleDuration } from '../data/content';
import { useContent } from '../content/ContentContext';
import { useProgress } from '../progress/ProgressContext';
import ProgressBar from '../components/ProgressBar';
import { Check } from '../components/Icons';
import { useResume } from '../progress/useResume';
import ModuleCover from '../brand/ModuleCover';
import { LockIcon } from '../access/Locked';

export default function ModulesPage() {
  const { moduleProgress } = useProgress();
  const { modules: MODULES, loading } = useContent();
  const current = useResume()?.module.id;
  return (
    <div className="fade-in">
      <header className="page__header">
        <span className="eyebrow">02 · Módulos</span>
        <h1 className="page__title">Contenido grabado</h1>
        <p className="page__lead">Avanzá a tu ritmo. Tu progreso se guarda automáticamente.</p>
      </header>
      {!loading && MODULES.length === 0 && <p className="muted">Todavía no hay módulos publicados.</p>}
      <div className="grid">
        {MODULES.map((m) => {
          const p = moduleProgress(m);
          if (m.locked) {
            return (
              <Link key={m.id} to={`/modulos/${m.id}`} className="glass module-card is-locked" aria-label={`${m.title} (bloqueado)`}>
                <div className="module-card__top">
                  <span className="module-card__num">{String(m.number).padStart(2, '0')}</span>
                  <span className="badge badge--locked"><LockIcon width={13} height={13} /> Bloqueado</span>
                </div>
                <h2 className="module-card__title">{m.title}</h2>
                <p className="muted">{m.subtitle}</p>
                <div className="module-card__meta"><span>Parte del programa con acompañamiento</span></div>
              </Link>
            );
          }
          return (
            <Link key={m.id} to={`/modulos/${m.id}`} className={`glass spot module-card${m.id === current ? ' is-current' : ''}`}>
              <div className="module-card__media">
                <ModuleCover id={m.id} number={m.number} coverUrl={m.coverUrl} />
                <span className="module-card__num">{String(m.number).padStart(2, '0')}</span>
                {p.percent === 100 ? (
                  <span className="badge badge--good module-card__badge"><Check width={14} height={14} /> Completo</span>
                ) : m.id === current ? (
                  <span className="badge module-card__badge">En curso</span>
                ) : null}
              </div>
              <div className="module-card__body">
                <h2 className="module-card__title">{m.title}</h2>
                <p className="muted">{m.subtitle}</p>
                <div className="module-card__meta">
                  <span>{m.lessons.length} lecciones · {formatMinutes(moduleDuration(m))}</span>
                  <span>{p.percent} %</span>
                </div>
                <ProgressBar percent={p.percent} />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
