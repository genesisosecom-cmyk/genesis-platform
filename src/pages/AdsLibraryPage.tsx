import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { LockedPanel } from '../access/Locked';
import { canUse, UPGRADE_URL } from '../access/plan';
import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import Explore from '../ads/Explore';
import BrandScraper from '../ads/BrandScraper';

/** Anuncios: Explorar (la biblioteca de GetHookd) y Brand Scraper (el Funnel Hacking de una marca). */
export default function AdsLibraryPage({ embedded = false }: { embedded?: boolean }) {
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const mode = params.get('modo') === 'marcas' ? 'marcas' : 'explorar';
  const brandId = Number(params.get('marca')) || null;
  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v == null ? p.delete(k) : p.set(k, v));
    setParams(p, { replace: true });
  };
  const openBrand = (id: number | null) => go({ modo: 'marcas', marca: id ? String(id) : null });

  if (!location.pathname.startsWith('/demo') && !canUse(profile, 'ads')) {
    return (
      <LockedPanel
        title="Ad Radar y Funnel Hacking son parte del Plan completo"
        text="Buscás los anuncios que están escalando y desarmás el embudo de una marca. Tu plan ya incluye el Fast Roadmap y el Test Builder con sus 13 agentes."
        cta="Pasarme al Plan completo"
        href={UPGRADE_URL}
      />
    );
  }

  // Con una marca abierta el encabezado se achica, para que el mapa entre en la primera pantalla.
  const conMarca = mode === 'marcas' && brandId ? ' ads--marca' : '';

  return (
    <div className={(embedded ? 'ads ads--embedded' : 'ads fade-in') + conMarca}>
      <header className="ads__hero">
        <div className="ads__hero-txt">
          <span className="ads__live"><i aria-hidden="true" />En vivo · GetHookd</span>
          {embedded ? <h2 className="ads__title">Anuncios que están escalando</h2> : <h1 className="ads__title">Anuncios que están escalando</h1>}
          <p className="ads__lead">
            {mode === 'explorar'
              ? 'Buscá entre los anuncios activos de Meta y filtrá por nicho, formato y rendimiento.'
              : 'Buscá una marca y mirá sus funnels: qué anuncios corre, a qué página manda y qué promete.'}
          </p>
          <VerTutorial t={TUTORIALES.anuncios} />
        </div>
        <div className="ads__modes" role="tablist" aria-label="Herramientas de anuncios">
          <button type="button" role="tab" aria-selected={mode === 'explorar'} className={`ads__mode${mode === 'explorar' ? ' is-on' : ''}`} onClick={() => go({ modo: null, marca: null })}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>
            Explorar anuncios
          </button>
          <button type="button" role="tab" aria-selected={mode === 'marcas'} className={`ads__mode${mode === 'marcas' ? ' is-on' : ''}`} onClick={() => go({ modo: 'marcas' })}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" /></svg>
            Brand Scraper <span className="ads__mode-tag">Funnel Hacking</span>
          </button>
        </div>
      </header>

      {mode === 'explorar' ? <Explore onBrand={(id) => openBrand(id)} /> : <BrandScraper brandId={brandId} onPick={openBrand} />}
    </div>
  );
}
