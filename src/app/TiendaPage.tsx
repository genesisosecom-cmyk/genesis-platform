import { useMemo } from 'react';
import StoreView from '../store/StoreView';
import ConnectStore from '../store/ConnectStore';
import { ShopifyAuto } from '../testbuilder/Conexiones';
import { desktopShopify } from '../testbuilder/desktop';
import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import type { StoreResponse } from '../store/api';

/** Conectar la tienda desde la app: Claude crea la app de Shopify y la conecta. Los pasos a mano quedan como alternativa. */
function ConectarDesdeLaApp({ onConnected }: { onConnected: (r?: StoreResponse) => void }) {
  return (
    <>
      <section className="glass panel">
        <h3 className="panel__title">Conectá tu tienda</h3>
        <p className="muted">Iniciás sesión en Shopify y la app hace el resto. Usá la cuenta dueña de la tienda.</p>
        <ShopifyAuto onConectada={async () => onConnected()} />
        <VerTutorial t={TUTORIALES.shopify} />
      </section>
      <details className="tienda-a-mano">
        <summary>Prefiero conectarla a mano (10 minutos)</summary>
        <ConnectStore onConnected={onConnected} />
      </details>
    </>
  );
}

export default function TiendaPage() {
  const conectar = useMemo(() => (desktopShopify() ? (listo: (r?: StoreResponse) => void) => <ConectarDesdeLaApp onConnected={listo} /> : undefined), []);
  return (
    <div className="fade-in">
      <header className="page__header">
        <span className="eyebrow">04 · Mi tienda</span>
        <h1 className="page__title">Mi tienda</h1>
        <p className="page__lead">Conectá tu tienda Shopify y seguí tus ventas, pedidos y productos sin salir del campus.</p>
      </header>
      <StoreView conectar={conectar} />
    </div>
  );
}
