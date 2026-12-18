import { useEffect } from 'react';
import IaSection from '../brand/IaSection';

/** Genesis AI: página propia, con el cerebro entero girando. */
export default function IaPage() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="iap">
      <IaSection />
    </div>
  );
}
