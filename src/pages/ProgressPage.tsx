import { Link } from 'react-router-dom';
import { useProgress } from '../progress/ProgressContext';
import { useResume } from '../progress/useResume';
import { formatMinutes, moduleDuration } from '../data/content';
import { useContent } from '../content/ContentContext';
import ProgressRing from '../components/ProgressRing';
import ProgressBar from '../components/ProgressBar';
import { ArrowRight, Check, Play } from '../components/Icons';

const pad = (n: number) => String(n).padStart(2, '0');

export default function ProgressPage() {
  const { overallPercent, completedCount, moduleProgress, isCompleted } = useProgress();
  const { modules: ALL_MODULES, totalLessons: TOTAL_LESSONS, loading } = useContent();
  // El avance se mide sobre los módulos del plan: los bloqueados no cuentan.
  const MODULES = ALL_MODULES.filter((m) => !m.locked);
  const resume = useResume();

  const minutesDone = MODULES.reduce(
    (sum, m) => sum + m.lessons.filter((l) => isCompleted(m.id, l.id)).reduce((s, l) => s + l.duration, 0),
    0,
  );
  const minutesTotal = MODULES.reduce((s, m) => s + moduleDuration(m), 0);
  const lessonsLeft = TOTAL_LESSONS - completedCount;
  const modulesDone = MODULES.filter((m) => m.lessons.length > 0 && moduleProgress(m).percent === 100).length;

  return (
    <div className="fade-in">
      <header className="page__header">
        <span className="eyebrow">Tu avance</span>
        <h1 className="page__title">Tu progreso</h1>
      </header>

      <section className="glass pg-hero">
        <ProgressRing percent={overallPercent} size={148} stroke={4} />
        <div className="pg-hero__body">
          <p className="pg-hero__title">
            {TOTAL_LESSONS === 0
              ? 'Todavía no hay clases publicadas.'
              : lessonsLeft === 0
                ? 'Viste todas las clases publicadas.'
                : <>Te faltan <strong>{lessonsLeft} {lessonsLeft === 1 ? 'clase' : 'clases'}</strong> · {formatMinutes(Math.max(0, minutesTotal - minutesDone))} de video</>}
          </p>
          <dl className="pg-stats">
            <div><dt>Clases</dt><dd>{completedCount}<small>/{TOTAL_LESSONS}</small></dd></div>
            <div><dt>Módulos</dt><dd>{modulesDone}<small>/{MODULES.length}</small></dd></div>
            <div><dt>Tiempo visto</dt><dd>{formatMinutes(minutesDone)}</dd></div>
          </dl>
          {resume && (
            <Link to={`/modulos/${resume.module.id}/${resume.lesson.id}`} className="btn btn--primary pg-hero__cta">
              <Play width={16} height={16} />
              <span className="pg-hero__cta-text">Seguir con {resume.lesson.title}</span>
            </Link>
          )}
        </div>
      </section>

      <h2 className="section-title">Por módulo</h2>
      {!loading && MODULES.length === 0 && <p className="muted">Todavía no hay módulos publicados.</p>}
      <div className="list">
        {MODULES.map((m) => {
          const p = moduleProgress(m);
          const complete = p.total > 0 && p.done === p.total;
          const current = resume?.module.id === m.id;
          return (
            <Link key={m.id} to={`/modulos/${m.id}`} className={`glass pg-row${current ? ' is-current' : ''}`}>
              <span className={`pg-row__state${complete ? ' is-done' : ''}`} aria-hidden="true">
                {complete ? <Check width={14} height={14} /> : pad(m.number)}
              </span>
              <div className="pg-row__body">
                <span className="pg-row__title">{m.title}</span>
                <span className="pg-row__meta">
                  {complete ? 'Completo' : current ? 'En curso' : p.done ? 'Empezado' : 'Sin empezar'} · {p.done}/{p.total} clases
                </span>
                {!complete && p.done > 0 && <ProgressBar percent={p.percent} />}
              </div>
              <span className="pg-row__pct">{p.percent} %</span>
              <ArrowRight width={18} height={18} className="row__arrow" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
