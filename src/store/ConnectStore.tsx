import { useState, type FormEvent } from 'react';
import { connectStore, type StoreResponse } from './api';
import { EN_LA_APP } from '../lib/enLaApp';

// Lectura para el dashboard. En la app se suma escritura para que el agente de Tienda arme la tienda (en una copia del tema y con productos en borrador).
const SCOPES = !EN_LA_APP
  ? 'read_orders,read_products,read_inventory'
  : 'read_orders,read_products,read_inventory,write_products,read_themes,write_themes,write_online_store_pages,write_legal_policies,read_publications,write_publications';

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--sm"
      onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
    >
      {done ? 'Copiado' : 'Copiar'}
    </button>
  );
}

/** Tutorial + formulario para conectar la tienda con las credenciales de la app del alumno. */
export default function ConnectStore({ onConnected, reconnectDomain }: { onConnected: (r: StoreResponse) => void; reconnectDomain?: string }) {
  const [shop, setShop] = useState(reconnectDomain ?? '');
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await connectStore(shop, clientId, secret);
    setBusy(false);
    if (!r.ok || !r.conectada) return setError(r.error ?? 'No se pudo conectar la tienda.');
    setSecret('');
    onConnected(r);
  };

  return (
    <div className="store-connect">
      <section className="glass panel">
        <h3 className="panel__title">Cómo conectar tu tienda (10 minutos)</h3>
        <p className="muted">Lo hace el dueño de la tienda. Vas a crear una app privada en tu cuenta de Shopify que solo puede <strong>leer</strong> pedidos y productos, y pegar acá sus credenciales.</p>
        <div className="store-before">
          <strong>Antes de empezar</strong>
          <ul>
            <li>Entrá con la cuenta dueña de la tienda.</li>
            <li>Si tu tienda está en prueba gratis, se conecta igual, pero Shopify no te deja recibir pedidos reales hasta que elijas un plan. Mientras tanto vas a ver tus pedidos de prueba.</li>
            <li>Si tenés varias tiendas, fijate cuál vas a conectar: el dominio .myshopify.com la identifica.</li>
          </ul>
        </div>
        <ol className="store-steps">
          <li>
            <strong>Abrí el Dev Dashboard desde tu tienda.</strong> En el admin de Shopify andá a <em>Configuración → Apps → Desarrollo de apps</em> y tocá <em>Desarrollar apps en Dev Dashboard</em>. Entrar desde ahí asegura que la app quede en la misma cuenta que tu tienda.
          </li>
          <li>
            <strong>Creá la app.</strong> En el Dev Dashboard, en <em>Apps</em>, tocá <em>Crear app</em> (en la barra de abajo, «Obtener credenciales de API»). En el formulario <em>Crear una app</em>:
            <ul className="store-sub">
              <li><em>Nombre de la app</em>: Genesis Campus.</li>
              <li><em>URL de la app</em>: dejá la que viene (https://example.com).</li>
              <li><em>Incrustar app en el panel de control de Shopify</em>: <strong>desmarcala</strong> (viene marcada).</li>
              <li><em>Alcances</em>: pegá esto:
                <div className="store-code"><code>{SCOPES}</code><Copy text={SCOPES} /></div>
              </li>
              <li>Lo demás dejalo como está.</li>
            </ul>
            Tocá <em>Crear app</em> arriba a la derecha y, en la ventana <em>Lanzar versión</em>, tocá <em>Lanzar</em>.
          </li>
          <li>
            <strong>Instalala en tu tienda.</strong> En la página de la app, en la tarjeta <em>Instalaciones</em>, tocá <em>App de prueba</em>. Elegí tu tienda y tocá <em>Instalar</em>. Al final Shopify te lleva a una página de example.com: es normal, cerrala y volvé al Dev Dashboard.
          </li>
          <li>
            <strong>Copiá las credenciales.</strong> En la misma página de la app, en la tarjeta <em>Credenciales</em>, copiá el <em>ID de cliente</em> y el <em>Secreto del cliente</em> con sus botones de copiar. Pegalos acá junto con el dominio de tu tienda.
          </li>
        </ol>
        <p className="muted store-note">
          Las credenciales se guardan cifradas y nunca se muestran de nuevo. Solo leemos los pedidos y productos de los últimos 60 días, sin nombres ni datos de tus compradores.
          Podés desconectar cuando quieras; para cortar el acceso del todo, desinstalá la app en Shopify.
        </p>
      </section>

      <form className="glass panel store-form" onSubmit={submit}>
        <h3 className="panel__title">{reconnectDomain ? 'Volver a conectar' : 'Conectar'}</h3>
        <label className="store-field">
          <span className="eyebrow">Dominio de la tienda</span>
          <input className="field" placeholder="mitienda.myshopify.com" value={shop} onChange={(e) => setShop(e.target.value)} required autoComplete="off" />
          <span className="muted store-hint">Es el que termina en .myshopify.com (admin de Shopify → <em>Configuración → Dominios</em>). Si pegás tu dominio propio, lo buscamos solos.</span>
        </label>
        <label className="store-field">
          <span className="eyebrow">ID de cliente (Client ID)</span>
          <input className="field" value={clientId} onChange={(e) => setClientId(e.target.value)} required autoComplete="off" spellCheck={false} />
        </label>
        <label className="store-field">
          <span className="eyebrow">Secreto del cliente (Client secret)</span>
          <input className="field" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} required autoComplete="new-password" spellCheck={false} />
        </label>
        {error && <p className="state--error" role="alert">{error}</p>}
        <button className="btn btn--primary btn--lg" disabled={busy}>{busy ? 'Conectando…' : 'Conectar tienda'}</button>
      </form>
    </div>
  );
}
