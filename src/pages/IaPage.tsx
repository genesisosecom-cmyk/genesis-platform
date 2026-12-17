import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import IaSection from '../brand/IaSection';
import { useAuth } from '../auth/AuthContext';
import { canUse, UPGRADE_URL } from '../access/plan';
import { LockedPanel } from '../access/Locked';

/** Genesis AI: página propia, con el cerebro entero girando. */
export default function IaPage() {
  const { profile } = useAuth();
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="iap">
      <Link to="/" className="iap__back">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
        Volver al campus
      </Link>
      {canUse(profile, 'ai') ? (
        <IaSection />
      ) : (
        <LockedPanel
          title="Genesis AI"
          text="Respuestas a cualquier duda del método, con el cerebro de Genesis. Es parte del plan completo, junto con el Brand Scraper."
          cta="Pasarme al plan completo"
          href={UPGRADE_URL}
        />
      )}
    </div>
  );
}
