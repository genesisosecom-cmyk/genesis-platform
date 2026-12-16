import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useProgress } from '../progress/ProgressContext';
import { useResume } from '../progress/useResume';
import { useContent } from '../content/ContentContext';
import { ArrowRight, Chart, Layers, Play, Store, Vault } from '../components/Icons';
import ProgressBar from '../components/ProgressBar';
import { useAsync } from '../lib/useAsync';
import { fetchMyOnboarding } from '../onboarding/api';
import GenesisOrb from '../brand/GenesisOrb';
import ProgramMap from '../brand/ProgramMap';
import ModuleCover from '../brand/ModuleCover';

const pad = (n: number) => String(n).padStart(2, '0');

export default function HubPage() {
  const { profile, isAdmin } = useAuth();
  const { data: onboarding, loading: onbLoading } = useAsync(() => (profile && !isAdmin ? fetchMyOnboarding(profile.id) : Promise.resolve(null)), [profile?.id, isAdmin]);
  const showOnboarding = !isAdmin && !onbLoading && !onboarding?.completed_at;
  const { overallPercent, completedCount, moduleProgress, isCompleted } = useProgress();
  const [tab, setTab] = useState<'mapa' | 'modulos' | 'campus'>('mapa');
  const { modules, tools, totalLessons, loading } = useContent();
  const resume = useResume();
  const firstName = profile?.full_name.split(' ')[0] || '';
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
      <header className="home__header home__header--hero">
        <div>
          <span className="eyebrow">Campus Genesis</span>
          <h1 className="home__title">Hola de nuevo{firstName && <>, <span className="home__name">{firstName}</span></>}</h1>
          {totalLessons > 0 && (
            <p className="home__lead">
              Llevás <strong>{overallPercent} %</strong> del programa · {completedCount} de {totalLessons} clases
            </p>
          )}
        </div>
        <GenesisOrb size={132} className="home__orb" />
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

      <div className="hometabs">
        <div className="hometabs__tabs" role="tablist" aria-label="Vistas del campus">
          {([['mapa', 'Mapa'], ['modulos', 'Módulos'], ['campus', 'Tu campus']] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} className={`pill${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="hometabs__links">
          <Link to="/anuncios" className="pill">Anuncios <span className="pill__tag">Vista previa</span></Link>
          <Link to="/ia" className="pill pill--ia">
            <GenesisOrb size={18} /> Genesis IA <span className="pill__tag">Próximamente</span>
          </Link>
        </div>
      </div>

      {tab === 'mapa' && (
        <section id="panel-mapa" role="tabpanel" aria-labelledby="tab-mapa" className="glass home__map">
          <ProgramMap modules={modules} isCompleted={isCompleted} current={resume ? { moduleId: resume.module.id, lessonId: resume.lesson.id } : undefined} />
        </section>
      )}

      {tab === 'modulos' && (
        <section id="panel-modulos" role="tabpanel" aria-labelledby="tab-modulos" className="home__covers">
          {modules.map((m) => {
            const p = moduleProgress(m);
            return (
              <Link key={m.id} to={`/modulos/${m.id}`} className={`glass mini-cover${resume?.module.id === m.id ? ' is-current' : ''}`}>
                <ModuleCover id={m.id} number={m.number} coverUrl={m.coverUrl} />
                <span className="mini-cover__num">Módulo {pad(m.number)}</span>
                <span className="mini-cover__title">{m.title}</span>
                <span className="mini-cover__pct">{p.percent} %</span>
              </Link>
            );
          })}
        </section>
      )}

      {tab === 'campus' && (
      <section id="panel-campus" role="tabpanel" aria-labelledby="tab-campus" className="home__sections">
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
      )}
    </div>
  );
}
