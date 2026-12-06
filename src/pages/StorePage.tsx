import StoreView from '../store/StoreView';

export default function StorePage() {
  return (
    <div className="fade-in">
      <header className="page__header">
        <span className="eyebrow">04 · Mi tienda</span>
        <h1 className="page__title">Mi tienda</h1>
        <p className="page__lead">Conectá tu tienda Shopify y seguí tus ventas, pedidos y productos sin salir del campus.</p>
      </header>
      <StoreView />
    </div>
  );
}
