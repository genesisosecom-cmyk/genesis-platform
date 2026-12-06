import { useState, type FormEvent } from 'react';
import { connectStore, type StoreResponse } from './api';

const SCOPES = 'read_orders,read_products,read_inventory';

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
  const appUrl = `${window.location.origin}/tienda`;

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
        <ol className="store-steps">
          <li>
            <strong>Creá la app.</strong> En el admin de tu tienda andá a <em>Configuración → Apps → Desarrollar apps</em> y tocá <em>Crear app</em> (te lleva al Dev Dashboard de Shopify). Ponele de nombre <em>Genesis Campus</em>.
          </li>
          <li>
            <strong>Dale permisos de lectura.</strong> En la app, creá una versión. En <em>Access scopes</em> pegá:
            <div className="store-code"><code>{SCOPES}</code><Copy text={SCOPES} /></div>
            Si te pide <em>App URL</em>, usá:
            <div className="store-code"><code>{appUrl}</code><Copy text={appUrl} /></div>
            Si aparece la opción de mostrarla dentro del admin de Shopify (<em>Embed app</em>), desactivala. Publicá la versión con <em>Release</em>.
          </li>
          <li>
            <strong>Instalala en tu tienda.</strong> En la app, entrá a <em>Installs → Install app</em>, elegí tu tienda y confirmá.
          </li>
          <li>
            <strong>Copiá las credenciales.</strong> En <em>Settings</em> de la app están el <em>Client ID</em> y el <em>Client secret</em>. Pegalos acá abajo junto con el dominio de tu tienda.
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
          <span className="muted store-hint">Está en <em>Configuración → Dominios</em>. Es el que termina en .myshopify.com, no tu dominio propio.</span>
        </label>
        <label className="store-field">
          <span className="eyebrow">Client ID</span>
          <input className="field" value={clientId} onChange={(e) => setClientId(e.target.value)} required autoComplete="off" spellCheck={false} />
        </label>
        <label className="store-field">
          <span className="eyebrow">Client secret</span>
          <input className="field" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} required autoComplete="new-password" spellCheck={false} />
        </label>
        {error && <p className="state--error" role="alert">{error}</p>}
        <button className="btn btn--primary btn--lg" disabled={busy}>{busy ? 'Conectando…' : 'Conectar tienda'}</button>
      </form>
    </div>
  );
}
