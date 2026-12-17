import { useSearchParams } from 'react-router-dom';
import Explore from '../ads/Explore';
import BrandScraper from '../ads/BrandScraper';
import { useAuth } from '../auth/AuthContext';
import { canUse, UPGRADE_URL } from '../access/plan';
import { LockedPanel } from '../access/Locked';

/** Anuncios: Explorar (la biblioteca de GetHookd) y Brand Scraper (el Funnel Hacking de una marca). */
export default function AdsLibraryPage({ embedded = false }: { embedded?: boolean }) {
  const { profile } = useAuth();
  const open = canUse(profile, 'ads');
  const [params, setParams] = useSearchParams();
  const mode = params.get('modo') === 'marcas' ? 'marcas' : 'explorar';
  const brandId = Number(params.get('marca')) || null;
  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) (v == null ? p.delete(k) : p.set(k, v));
    setParams(p, { replace: true });
  };
  const openBrand = (id: number | null) => go({ modo: 'marcas', marca: id ? String(id) : null });

  return (
    <div className={embedded ? 'ads' : 'ads fade-in'}>
      <header className={`page__header page__header--center${embedded ? ' page__header--embedded' : ''}`}>
        <span className="badge badge--soon">En vivo · GetHookd</span>
        {embedded ? <h2 className="page__title page__title--sm">Anuncios que están escalando</h2> : <h1 className="page__title">Anuncios que están escalando</h1>}
      </header>

      <div className="ads__modes" role="tablist" aria-label="Herramientas de anuncios">
        <button type="button" role="tab" aria-selected={mode === 'explorar'} className={`ads__mode${mode === 'explorar' ? ' is-on' : ''}`} onClick={() => go({ modo: null, marca: null })}>
          Explorar anuncios
        </button>
        <button type="button" role="tab" aria-selected={mode === 'marcas'} className={`ads__mode${mode === 'marcas' ? ' is-on' : ''}`} onClick={() => go({ modo: 'marcas' })}>
          Brand Scraper <span className="ads__mode-tag">Funnel Hacking</span>
        </button>
      </div>

      {!open ? (
        <LockedPanel
          title={mode === 'explorar' ? 'Explorar anuncios' : 'Brand Scraper'}
          text="Los anuncios que están escalando en otros países y el Funnel Hacking de cada marca son parte del plan completo, junto con Genesis AI."
          cta="Pasarme al plan completo"
          href={UPGRADE_URL}
        />
      ) : mode === 'explorar' ? <Explore onBrand={(id) => openBrand(id)} /> : <BrandScraper brandId={brandId} onPick={openBrand} />}
    </div>
  );
}
