import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useProgress } from '../progress/ProgressContext';
import { useResume } from '../progress/useResume';
import { useContent } from '../content/ContentContext';
import { ArrowRight, Chart, Layers, Play, Store, Vault } from '../components/Icons';
import ProgressBar from '../components/ProgressBar';
import { useAsync } from '../lib/useAsync';
import { fetchMyOnboarding } from '../onboarding/api';

const pad = (n: number) => String(n).padStart(2, '0');

export default function HubPage() {
  const { profile, isAdmin } = useAuth();
  const { data: onboarding, loading: onbLoading } = useAsync(() => (profile && !isAdmin ? fetchMyOnboarding(profile.id) : Promise.resolve(null)), [profile?.id, isAdmin]);
  const showOnboarding = !isAdmin && !onbLoading && !onboarding?.completed_at;
  const { overallPercent, completedCount, moduleProgress } = useProgress();
  const { modules, tools, totalLessons, loading } = useContent();
  const resume = useResume();
  const firstName = profile?.full_name.split(' ')[0] || 'de nuevo';
  const resumeProgress = resume ? moduleProgress(resume.module) : null;

  // Una sola acción primaria: el onboarding si falta; si no, la clase para seguir.
  const resumeIsPrimary = !showOnboarding;

  const rows = [
    { to: '/avance', title: 'Tu avance', meta: `${completedCount} de ${totalLessons} clases vistas`, value: `${overallPercent} %`, Icon: Chart },
    { to: '/modulos', title: 'Módulos', meta: 'Contenido grabado, a tu ritmo', value: `${modules.length}`, Icon: Layers },
    { to: '/herramientas', title: 'Baúl de herramientas', meta: 'Plantillas, recursos y software', value: `${tools.length}`, Icon: Vault },
    { to: '/tienda', title: 'Mi tienda', meta: 'Tus ventas de Shopify en el campus', value: '', Icon: Store },
  ];

  return (
    <div className="fade-in">
      <header className="home__header">
        <span className="eyebrow">Campus Genesis</span>
        <h1 className="page__title">Hola, {firstName}</h1>
        {totalLessons > 0 && (
          <p className="home__lead">
            Llevás <strong>{overallPercent} %</strong> del programa · {completedCount} de {totalLessons} clases
          </p>
        )}
      </header>

      {showOnboarding && (
        <Link to="/onboarding" className="glass onb-banner">
          <div className="onb-banner__text">
            <span className="eyebrow">Primer paso</span>
            <span className="onb-banner__title">{onboarding ? 'Terminá tu formulario de onboarding' : 'Completá tu formulario de onboarding'}</span>
            <span className="muted">Con esto el equipo conoce tu punto de partida y arma tu plan. Tu avance se guarda solo.</span>
          </div>
          <span className="btn btn--primary">{onboarding ? 'Continuar' : 'Empezar'} <ArrowRight width={16} height={16} /></span>
        </Link>
      )}

      {resume && resumeProgress ? (
        <Link to={`/modulos/${resume.module.id}/${resume.lesson.id}`} className={`glass resume${resumeIsPrimary ? ' resume--now' : ''}`}>
          <div className="resume__body">
            <span className="eyebrow">Seguí donde quedaste · Módulo {pad(resume.module.number)}</span>
            <h2 className="resume__title">{resume.lesson.title}</h2>
            <div className="resume__meta">
              <span>{resume.module.title}</span>
              <span>Clase {resume.index + 1} de {resume.module.lessons.length}</span>
              {resume.lesson.duration > 0 && <span>{resume.lesson.duration} min</span>}
            </div>
            <ProgressBar percent={resumeProgress.percent} />
          </div>
          <span className={`btn ${resumeIsPrimary ? 'btn--primary' : 'btn--ghost'}`}>
            <Play width={16} height={16} /> Ver la clase
          </span>
        </Link>
      ) : (
        !loading &&
        totalLessons > 0 && (
          <div className="glass resume">
            <div className="resume__body">
              <span className="eyebrow">Programa completo</span>
              <h2 className="resume__title">Viste todas las clases publicadas.</h2>
              <p className="muted">Cuando subamos una clase nueva, te aparece acá.</p>
            </div>
          </div>
        )
      )}

      <section className="home__sections">
        <h2 className="section-title">Tu campus</h2>
        <div className="list">
          {rows.map(({ to, title, meta, value, Icon }) => (
            <Link key={to} to={to} className="glass home-row">
              <span className="home-row__icon" aria-hidden="true"><Icon width={20} height={20} /></span>
              <span>
                <span className="home-row__title">{title}</span>
                <span className="home-row__meta" style={{ display: 'block' }}>{meta}</span>
              </span>
              <span className="home-row__value">{value}</span>
              <ArrowRight width={18} height={18} className="row__arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
