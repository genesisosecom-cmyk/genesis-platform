import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useProgress } from '../progress/ProgressContext';
import { useResume } from '../progress/useResume';
import { useContent } from '../content/ContentContext';
import { ArrowRight, Check } from '../components/Icons';
import { useAsync } from '../lib/useAsync';
import { fetchMyOnboarding } from '../onboarding/api';
import { formatMinutes, moduleDuration } from '../data/content';
import GenesisOrb from '../brand/GenesisOrb';
import ProgramMap from '../brand/ProgramMap';
import ModuleCover from '../brand/ModuleCover';
import ToolboxView from '../brand/ToolboxView';
import AdsLibraryPage from './AdsLibraryPage';
import PrimerosPasos from '../app/PrimerosPasos';
import { useClaude } from '../app/escritorio';
import { listTests } from '../testbuilder/api';
import { LockIcon } from '../access/Locked';
import { canUse } from '../access/plan';

const pad = (n: number) => String(n).padStart(2, '0');
const TABS = [
  { k: 'recorrido', label: 'Recorrido', short: 'Recorrido' },
  { k: 'modulos', label: 'Módulos', short: 'Módulos' },
  { k: 'baul', label: 'Herramientas', short: 'Baúl' },
  { k: 'anuncios', label: 'Anuncios', short: 'Anuncios' },
] as const;
type Tab = (typeof TABS)[number]['k'];

export default function HubPage() {
  const { profile, isAdmin } = useAuth();
  const { data: onboarding, loading: onbLoading } = useAsync(() => (profile && !isAdmin ? fetchMyOnboarding(profile.id) : Promise.resolve(null)), [profile?.id, isAdmin]);
  // Quien compró el low ticket no pasa por el formulario del programa: arranca con sus tres primeros pasos.
  const compra = !isAdmin && Boolean(profile?.plan);
  const showOnboarding = !isAdmin && !compra && !onbLoading && !onboarding?.completed_at;
  const { data: tests } = useAsync(() => (compra ? listTests() : Promise.resolve([])), [compra]);
  const claude = useClaude();
  const { overallPercent, completedCount, moduleProgress, isCompleted, lastWatched } = useProgress();
  const { modules: todos, totalLessons, loading } = useContent();
  // El recorrido muestra lo que la cuenta puede ver; los módulos con candado quedan en la pestaña Módulos.
  const modules = useMemo(() => todos.filter((m) => !m.locked), [todos]);
  const resume = useResume();
  const firstName = profile?.full_name.split(' ')[0] || '';
  const [params, setParams] = useSearchParams();
  const tab = (params.get('vista') as Tab) || 'recorrido';
  const setTab = (k: Tab) => setParams(k === 'recorrido' ? {} : { vista: k }, { replace: true });
  // Arranca en la galaxia entera y después viaja sola hasta el módulo en curso.
  const [focus, setFocus] = useState<string | null>(null);
  const intro = useRef(false);
  const trailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (intro.current || !resume) return;
    const id = resume.module.id;
    const tm = window.setTimeout(() => { intro.current = true; setFocus((f) => f ?? id); }, 1200);
    return () => window.clearTimeout(tm);
  }, [resume?.module.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusModule = modules.find((m) => m.id === focus) ?? null;

  if (params.get('vista') === 'ia') return <Navigate to="/ia" replace />;
  return (
    <div className="fade-in home">
      <header className="home__hero">
        <h1 className="home__title">{compra && completedCount === 0 && !lastWatched ? 'Hola' : 'Hola de nuevo'}{firstName && <>, <span className="home__name">{firstName}</span></>}</h1>
      </header>

      {showOnboarding && (
        <Link to="/onboarding" className="card spot resume resume--now">
          <div className="resume__body">
            <span className="resume__kicker">Primer paso</span>
            <h2 className="resume__title">{onboarding ? 'Terminá tu formulario de onboarding' : 'Completá tu formulario de onboarding'}</h2>
            <p className="resume__sub">Con esto el equipo conoce tu punto de partida y arma tu plan. Tu avance se guarda solo.</p>
          </div>
          <span className="btn btn--primary btn--round">{onboarding ? 'Continuar' : 'Empezar'}</span>
        </Link>
      )}

      {compra && !loading && tests && (
        <PrimerosPasos claude={claude} clase={resume ? `/modulos/${resume.module.id}/${resume.lesson.id}` : null} vioClase={completedCount > 0 || Boolean(lastWatched)} tieneTest={tests.length > 0} />
      )}

      {resume && compra && completedCount === 0 && !lastWatched ? null : resume ? (
        <Link to={`/modulos/${resume.module.id}/${resume.lesson.id}`} className={`card spot resume${showOnboarding ? '' : ' resume--now'}`}>
          <div className="resume__body">
            <span className="resume__kicker">Retomá donde quedaste</span>
            <h2 className="resume__title">{resume.lesson.title}</h2>
            <p className="resume__sub">M{resume.module.number} · {resume.module.title}</p>
            <div className="resume__bar"><span style={{ width: `${overallPercent}%` }} /></div>
            <p className="resume__meta">{completedCount} de {totalLessons} clases completadas · {overallPercent} %</p>
          </div>
          <span className={`btn btn--round ${showOnboarding ? 'btn--ghost' : 'btn--primary'}`}>Retomar</span>
        </Link>
      ) : (
        !loading && totalLessons > 0 && (
          <div className="card resume">
            <div className="resume__body">
              <span className="resume__kicker">Programa completo</span>
              <h2 className="resume__title">Viste todas las clases publicadas.</h2>
              <p className="resume__sub">Cuando subamos una clase nueva, te aparece acá.</p>
            </div>
          </div>
        )
      )}

      <nav className="htabs" aria-label="Vistas del campus">
        <div className="htabs__bar" role="tablist">
          {TABS.map(({ k, label, short }) => (
            <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="home-panel" className={`htab${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>
              <span className="topbar__long">{label}</span>
              <span className="topbar__short">{short}</span>
              {k === 'anuncios' && !canUse(profile, 'ads') && <><LockIcon width={13} height={13} /><span className="solo-lector">Bloqueado en tu plan</span></>}
            </button>
          ))}
          <Link to="/test-builder" className="htab htab--tb">Test Builder</Link>
          <Link to="/ia" className="htab htab--ia">
            <GenesisOrb size={22} tone="white" /> Genesis AI
            {!canUse(profile, 'ai') && <><LockIcon width={13} height={13} /><span className="solo-lector">Bloqueado en tu plan</span></>}
          </Link>
        </div>
      </nav>

      <div id="home-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="home__panel">
        {tab === 'recorrido' && (
          <section className="trail" ref={trailRef}>
            <p className="trail__head">El recorrido del programa, paso a paso</p>
            <div className="trail__barrow">
              <div className="trail__bar"><span style={{ width: `${overallPercent}%` }} /></div>
              <span className="trail__count"><strong>{completedCount}</strong> / {totalLessons}</span>
            </div>
            <div className="trail__chips">
              {modules.map((m) => {
                const p = moduleProgress(m);
                return (
                  <button key={m.id} type="button" aria-pressed={focusModule?.id === m.id} className={`stage${focusModule?.id === m.id ? ' is-on' : ''}${p.percent === 100 ? ' is-done' : ''}`} onClick={() => setFocus(focusModule?.id === m.id ? null : m.id)}>
                    <span className="stage__n">{p.percent === 100 ? <Check width={12} height={12} /> : pad(m.number)}</span>
                    {m.title}
                  </button>
                );
              })}
            </div>
            <ProgramMap modules={modules} isCompleted={isCompleted} current={resume ? { moduleId: resume.module.id, lessonId: resume.lesson.id } : undefined} focus={focusModule?.id} onFocus={setFocus} bleedFrom={trailRef} />
            {focusModule && (
              <div className="card stage-panel">
                <ModuleCover id={focusModule.id} number={focusModule.number} coverUrl={focusModule.coverUrl} className="stage-panel__cover" />
                <div className="stage-panel__body">
                  <span className="resume__kicker">Módulo {pad(focusModule.number)} · {focusModule.lessons.length} clases · {formatMinutes(moduleDuration(focusModule))}</span>
                  <h3 className="stage-panel__title">{focusModule.title}</h3>
                  {focusModule.subtitle && <p className="resume__sub">{focusModule.subtitle}</p>}
                  <ol className="stage-panel__list">
                    {focusModule.lessons.map((l, i) => {
                      const done = isCompleted(focusModule.id, l.id);
                      const now = resume?.lesson.id === l.id && resume.module.id === focusModule.id;
                      return (
                        <li key={l.id}>
                          <Link to={`/modulos/${focusModule.id}/${l.id}`} className={`stage-lesson${done ? ' is-done' : ''}${now ? ' is-now' : ''}`}>
                            <span className="stage-lesson__n">{done ? <Check width={12} height={12} /> : pad(i + 1)}</span>
                            <span className="stage-lesson__t">{l.title}</span>
                            <span className="stage-lesson__d">{l.duration ? `${l.duration} min` : ''}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                  <Link to={`/modulos/${focusModule.id}`} className="stage-panel__more">Abrir el módulo <ArrowRight width={14} height={14} /></Link>
                </div>
              </div>
            )}
          </section>
        )}

        {tab === 'modulos' && (
          <section className="home__covers">
            {todos.map((m) => {
              const p = moduleProgress(m);
              if (m.locked) {
                return (
                  <Link key={m.id} to={`/modulos/${m.id}`} className="card mini-cover is-locked" aria-label={`${m.title} (bloqueado)`}>
                    <ModuleCover id={m.id} number={m.number} coverUrl={m.coverUrl} />
                    <span className="mini-cover__num">Módulo {pad(m.number)}</span>
                    <span className="mini-cover__title">{m.title}</span>
                    <span className="mini-cover__lock"><LockIcon width={18} height={18} /></span>
                  </Link>
                );
              }
              return (
                <Link key={m.id} to={`/modulos/${m.id}`} className={`card spot mini-cover${resume?.module.id === m.id ? ' is-current' : ''}`}>
                  <ModuleCover id={m.id} number={m.number} coverUrl={m.coverUrl} />
                  <span className="mini-cover__num">Módulo {pad(m.number)}</span>
                  <span className="mini-cover__title">{m.title}</span>
                  <span className="mini-cover__pct">{p.percent} %</span>
                </Link>
              );
            })}
          </section>
        )}

        {tab === 'baul' && <ToolboxView />}
        {tab === 'anuncios' && <AdsLibraryPage embedded />}
      </div>
    </div>
  );
}
