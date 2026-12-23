// Edge Function: la tienda Shopify de cada alumno dentro del campus.
//
// Cómo se conecta: el alumno crea una app en su propio Dev Dashboard de Shopify (misma
// organización que la tienda), la instala y pega acá el dominio .myshopify.com, el Client ID y
// el Client secret. Con el «client credentials grant» pedimos un token de 24 h y lo renovamos
// solos cuando vence. No hace falta app pública ni revisión de Shopify.
//
// Secret: SHOPIFY_ENCRYPTION_KEY (32 bytes en base64: `openssl rand -base64 32`). Cifra el
// Client secret y el token en la tabla shopify_connections. Credenciales y tokens nunca salen
// de acá: no van en respuestas, errores ni logs.
//
// Datos: los pedidos de los últimos 60 días (lo que deja ver read_orders) se traen con una
// exportación masiva (bulk operation), que no consume el límite de la API, y se guardan ya
// resumidos 30 minutos. El navegador arma 7 / 30 / 60 días y la comparación con lo anterior.
//
// Acciones (POST, JSON):
//   { action: 'status', user_id? }                         → estado de la conexión
//   { action: 'connect', shop, client_id, client_secret }  → conecta la tienda del que llama
//   { action: 'disconnect', user_id? }                     → borra la conexión y lo guardado
//   { action: 'dashboard', user_id?, refresh? }            → datos; puede volver { pending: true }
//   { action: 'build', op, input, user_id? }               → arma la tienda (ver BUILD_OPS)
//     product_go_live activa productos y los pone en la Tienda online: el campus solo lo manda después de que
//     el alumno lo confirma en una ventana de la app (acción shopify_activar_productos), nunca el agente solo.
// user_id (ver o armar la tienda de otro) solo para superadmin.
//
// Armado: el agente de Tienda arma la tienda del alumno con permisos de escritura. Nunca toca lo
// que ve el público: el tema se trabaja en una copia sin publicar, los productos se crean en
// borrador y publicar el tema y sacar la contraseña quedan para el alumno. Activar productos y ponerlos en el
// canal de venta se hace solo con la confirmación del alumno en la app.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';
import { addDays, dayIn, summarize, WINDOW_DAYS, type Dashboard } from './summary.ts';
import { faltan, separar, tienePermiso } from './permisos.ts';

const API_VERSION = '2026-10';
const CACHE_MINUTES = 30;
const POLL_MS = 2000;
const POLL_MAX_MS = 20000;
const OP_STALE_MINUTES = 15;
const LOW_STOCK = 5;
export const REQUIRED_SCOPES = ['read_orders', 'read_products'];
/** Para que el sistema arme la tienda. No se piden al conectar: sin ellos el dashboard sigue andando. */
export const BUILD_SCOPES = ['write_products', 'read_themes', 'write_themes', 'write_online_store_pages', 'write_legal_policies'];
/** Para poner productos en un canal de venta (la Tienda online). Se pide solo en esa operación. */
export const PUBLISH_SCOPES = ['write_publications'];
const MAX_BUILD_BYTES = 1_500_000;
const MAX_GO_LIVE = 20;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Error con un mensaje que se le puede mostrar al alumno tal cual. */
class ShopifyError extends Error {}

// ---------- Cifrado (AES-GCM) ----------

const KEY_B64 = (Deno.env.get('SHOPIFY_ENCRYPTION_KEY') ?? '').trim();
let keyPromise: Promise<CryptoKey> | null = null;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function key() {
  if (!keyPromise) {
    const raw = unb64(KEY_B64);
    if (raw.length !== 32) throw new Error('SHOPIFY_ENCRYPTION_KEY tiene que ser de 32 bytes en base64');
    keyPromise = crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  return keyPromise;
}
async function encrypt(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(plain)));
  return `v1:${b64(iv)}:${b64(ct)}`;
}
async function decrypt(box: string) {
  const [v, iv, ct] = box.split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('Formato cifrado desconocido');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(), unb64(ct));
  return new TextDecoder().decode(pt);
}

// ---------- Validación ----------

/** Acepta «mitienda», «mitienda.myshopify.com», la URL del admin o admin.shopify.com/store/mitienda. */
export function normalizeShop(input: unknown): string | null {
  let s = String(input ?? '').trim().toLowerCase();
  const admin = s.match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = admin[1];
  s = s.replace(/^https?:\/\//, '').split(/[/?#]/)[0];
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) s = `${s}.myshopify.com`;
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s) ? s : null;
}
/** Dominio propio (mitienda.com) → su .myshopify.com, leyendo /meta.json que publica cada tienda Shopify. */
async function resolveCustomDomain(input: unknown): Promise<string | null> {
  const host = String(input ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0];
  // Solo nombres de dominio públicos: nada de IPs, puertos ni nombres sin punto.
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
  try {
    const res = await fetch(`https://${host}/meta.json`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const meta = await res.json().catch(() => null);
    return normalizeShop(meta?.myshopify_domain);
  } catch {
    return null;
  }
}
const validId = (s: unknown) => typeof s === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(s.trim());
const validSecret = (s: unknown) => typeof s === 'string' && /^\S{8,256}$/.test(s.trim());

// ---------- Shopify ----------

interface Token { access_token: string; scope: string; expires_in: number }

async function requestToken(shop: string, clientId: string, secret: string): Promise<Token> {
  let res: Response;
  try {
    res = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret }),
      redirect: 'manual',
    });
  } catch {
    throw new ShopifyError('No se pudo conectar con Shopify. Probá de nuevo en un rato.');
  }
  if (res.status === 404 || (res.status >= 300 && res.status < 400)) {
    throw new ShopifyError(`No encontramos la tienda ${shop}. Revisá el dominio .myshopify.com.`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    const code = String(body.error ?? '');
    const desc = String(body.error_description ?? body.errors ?? '').slice(0, 300);
    // Sin credenciales: solo el código y la descripción que devuelve Shopify, para diagnosticar.
    console.error(`shopify token: ${shop} ${res.status} ${code} ${desc}`);
    if (code === 'application_cannot_be_found') {
      throw new ShopifyError('Shopify no encuentra ninguna app con ese ID de cliente. Copialo de nuevo desde la tarjeta «Credenciales» de la app en el Dev Dashboard.');
    }
    if (/client secret/i.test(desc)) {
      throw new ShopifyError('El secreto del cliente no corresponde a esa app. Copialo de nuevo con el botón de copiar de «Secreto del cliente» (no el ID de cliente). Si lo regeneraste, usá el nuevo.');
    }
    throw new ShopifyError(
      'Shopify rechazó la conexión. Revisá que la app esté instalada en esta tienda (botón «App de prueba» en la tarjeta «Instalaciones») ' +
        'y que la hayas creado entrando al Dev Dashboard desde el admin de esta misma tienda.' + (desc ? ` Shopify dice: «${desc}».` : ''),
    );
  }
  return { access_token: String(body.access_token), scope: String(body.scope ?? ''), expires_in: Number(body.expires_in ?? 86399) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GraphQL Admin API. Reintenta si Shopify frena por límite de uso. */
async function gql<T = Record<string, unknown>>(shop: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
        redirect: 'manual',
      });
    } catch {
      throw new ShopifyError('No se pudo conectar con Shopify. Probá de nuevo en un rato.');
    }
    if (res.status === 401 || res.status === 403) throw new AuthError();
    if (res.status === 429 && attempt < 4) { await sleep(2000 * (attempt + 1)); continue; }
    const body = await res.json().catch(() => ({}));
    const errors = (body.errors ?? []) as { message?: string; extensions?: { code?: string } }[];
    if (errors.some((e) => e.extensions?.code === 'THROTTLED') && attempt < 4) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok || errors.length) {
      const msg = errors.map((e) => e.message).filter(Boolean).join(' · ') || `Shopify respondió ${res.status}`;
      if (/access denied|not approved|protected customer data/i.test(msg)) {
        throw new ShopifyError(`Shopify no dio acceso a estos datos (${msg}). Revisá los permisos de la app en el Dev Dashboard.`);
      }
      throw new ShopifyError(`Shopify respondió con un error: ${msg}`);
    }
    return body.data as T;
  }
}
class AuthError extends ShopifyError {
  constructor() {
    super('Shopify dejó de aceptar las credenciales (¿desinstalaste la app o regeneraste el Client secret?). Volvé a conectar la tienda.');
  }
}

// ---------- Conexión ----------

interface Conn {
  user_id: string;
  shop_domain: string;
  client_id: string;
  client_secret_enc: string;
  access_token_enc: string | null;
  token_expires_at: string | null;
  scopes: string[];
  shop_name: string | null;
  currency: string | null;
  timezone: string | null;
  status: 'ok' | 'error';
  last_error: string | null;
  pending_op: { id: string; started_at: string } | null;
  dashboard: Dashboard | null;
  dashboard_at: string | null;
  connected_at: string;
}

async function loadConn(db: SupabaseClient, userId: string) {
  const { data, error } = await db.from('shopify_connections').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`No se pudo leer la conexión: ${error.message}`);
  return data as Conn | null;
}
async function patchConn(db: SupabaseClient, userId: string, patch: Partial<Conn>) {
  const { error } = await db.from('shopify_connections').update({ ...patch, updated_at: new Date().toISOString() }).eq('user_id', userId);
  if (error) console.error('shopify: no se pudo actualizar la conexión:', error.message);
}

/** Lo que el navegador puede ver de la conexión (nunca credenciales). */
function publicConn(c: Conn | null) {
  if (!c) return { conectada: false };
  const missing = faltan(c.scopes, REQUIRED_SCOPES);
  return {
    conectada: true,
    faltan_permisos_armado: faltan(c.scopes, BUILD_SCOPES),
    tienda: { dominio: c.shop_domain, nombre: c.shop_name, moneda: c.currency, zona: c.timezone },
    estado: c.status,
    error: c.last_error,
    permisos: c.scopes,
    faltan_permisos: missing,
    conectada_el: c.connected_at,
  };
}

/** Token vigente: usa el guardado o pide uno nuevo con las credenciales. */
async function tokenFor(db: SupabaseClient, c: Conn): Promise<string> {
  if (c.access_token_enc && c.token_expires_at && Date.parse(c.token_expires_at) - Date.now() > 5 * 60_000) {
    return decrypt(c.access_token_enc);
  }
  try {
    const t = await requestToken(c.shop_domain, c.client_id, await decrypt(c.client_secret_enc));
    const scopes = await permisosEfectivos(c.shop_domain, t.access_token, separar(t.scope));
    await patchConn(db, c.user_id, {
      access_token_enc: await encrypt(t.access_token),
      token_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      scopes,
      status: 'ok',
      last_error: null,
    });
    c.scopes = scopes;
    return t.access_token;
  } catch (e) {
    if (e instanceof ShopifyError) await patchConn(db, c.user_id, { status: 'error', last_error: e.message, access_token_enc: null, token_expires_at: null });
    throw e;
  }
}

/** Corre una consulta con el token; si Shopify lo rechaza, pide uno nuevo una vez. */
async function withToken<T>(db: SupabaseClient, c: Conn, run: (token: string) => Promise<T>): Promise<T> {
  try {
    return await run(await tokenFor(db, c));
  } catch (e) {
    if (!(e instanceof AuthError)) throw e;
    c.access_token_enc = null;
    c.token_expires_at = null;
    try {
      return await run(await tokenFor(db, c));
    } catch (e2) {
      if (e2 instanceof AuthError) await patchConn(db, c.user_id, { status: 'error', last_error: e2.message, access_token_enc: null, token_expires_at: null });
      throw e2;
    }
  }
}

const SHOP_QUERY = `{ shop { name currencyCode ianaTimezone myshopifyDomain } }`;

/** Lecturas mínimas para comprobar un permiso de lectura con una consulta real (sin traer datos de nadie). */
const PRUEBA_LECTURA: Record<string, string> = {
  read_products: `{ products(first: 1) { nodes { id } } }`,
  read_orders: `{ orders(first: 1) { nodes { id } } }`,
};

/**
 * Los permisos que la tienda le dio de verdad a la instalación: los del token más los de
 * currentAppInstallation.accessScopes. Si igual falta uno de lectura obligatorio, se prueba con una lectura
 * real: si Shopify la deja pasar, el permiso está (no se valida de menos); si la rechaza, falta de verdad.
 */
async function permisosEfectivos(shop: string, token: string, delToken: string[]): Promise<string[]> {
  const todos = new Set(delToken);
  try {
    const r = await gql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>(shop, token, `{ currentAppInstallation { accessScopes { handle } } }`);
    for (const a of r.currentAppInstallation?.accessScopes ?? []) if (a?.handle) todos.add(String(a.handle));
  } catch (e) {
    console.error('shopify: no se pudieron leer los permisos de la instalación:', (e as Error).message);
  }
  for (const s of REQUIRED_SCOPES) {
    if (tienePermiso([...todos], s) || !PRUEBA_LECTURA[s]) continue;
    try {
      await gql(shop, token, PRUEBA_LECTURA[s]);
      todos.add(s);
      console.log(`shopify: ${shop} ${s} no vino en la lista pero la lectura real anduvo`);
    } catch {
      // Shopify no dejó leer: el permiso falta de verdad.
    }
  }
  return [...todos];
}

async function connect(db: SupabaseClient, userId: string, body: Record<string, unknown>) {
  const shop = normalizeShop(body.shop) ?? (await resolveCustomDomain(body.shop));
  if (!shop) throw new ShopifyError('No encontramos una tienda Shopify con ese dominio. Usá el que termina en .myshopify.com: está en el admin de Shopify, en Configuración → Dominios.');
  if (!validId(body.client_id)) throw new ShopifyError('El Client ID no parece válido. Copialo de nuevo desde el Dev Dashboard.');
  if (!validSecret(body.client_secret)) throw new ShopifyError('El Client secret no parece válido. Copialo de nuevo desde el Dev Dashboard.');
  const clientId = String(body.client_id).trim();
  const secret = String(body.client_secret).trim();
  if (secret === clientId) throw new ShopifyError('Pegaste el ID de cliente en los dos campos. En «Secreto del cliente» va el otro valor de la tarjeta «Credenciales».');

  const { data: other } = await db.from('shopify_connections').select('user_id').eq('shop_domain', shop).neq('user_id', userId).maybeSingle();
  if (other) throw new ShopifyError('Esta tienda ya está conectada a otra cuenta del campus. Escribile al equipo si es tuya.');

  // Siempre un token nuevo al conectar: así trae los permisos de la versión que esté aprobada hoy en la tienda.
  const t = await requestToken(shop, clientId, secret);
  const scopes = await permisosEfectivos(shop, t.access_token, separar(t.scope));
  const missing = faltan(scopes, REQUIRED_SCOPES);
  if (missing.length) {
    throw new ShopifyError(
      `A la app le faltan permisos en esta tienda: ${missing.join(', ')}. Agregalos en la versión de la app en el Dev Dashboard y publicala. ` +
        'Si ya están en la versión, falta aprobarlos en la tienda: en el Dev Dashboard, Distribución, generá el link de instalación para esta tienda, ' +
        'abrilo y aprobá la actualización de permisos. Después volvé a conectar.',
    );
  }
  const info = await gql<{ shop: { name: string; currencyCode: string; ianaTimezone: string } }>(shop, t.access_token, SHOP_QUERY);

  const prev = await loadConn(db, userId);
  const sameShop = prev?.shop_domain === shop;
  const row = {
    user_id: userId,
    shop_domain: shop,
    client_id: clientId,
    client_secret_enc: await encrypt(secret),
    access_token_enc: await encrypt(t.access_token),
    token_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
    scopes,
    shop_name: info.shop.name,
    currency: info.shop.currencyCode,
    timezone: info.shop.ianaTimezone,
    status: 'ok',
    last_error: null,
    pending_op: sameShop ? prev?.pending_op ?? null : null,
    dashboard: sameShop ? prev?.dashboard ?? null : null,
    dashboard_at: sameShop ? prev?.dashboard_at ?? null : null,
    connected_at: sameShop ? prev!.connected_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const { error } = await db.from('shopify_connections').upsert(row);
  if (error) {
    if (error.code === '23505') throw new ShopifyError('Esta tienda ya está conectada a otra cuenta del campus. Escribile al equipo si es tuya.');
    throw new Error(`No se pudo guardar la conexión: ${error.message}`);
  }
  return loadConn(db, userId);
}

// ---------- Datos de la tienda ----------

function bulkQuery(since: string) {
  // Bulk operations piden la forma edges/node. Sin datos personales de los compradores.
  return `{
    orders(query: "created_at:>=${since}") {
      edges { node {
        id name createdAt cancelledAt test
        displayFinancialStatus displayFulfillmentStatus
        totalPriceSet { shopMoney { amount } }
        totalRefundedSet { shopMoney { amount } }
        lineItems { edges { node { title quantity discountedTotalSet { shopMoney { amount } } product { id } } } }
      } }
    }
  }`;
}

const RUN_BULK = `mutation($q: String!) {
  bulkOperationRunQuery(query: $q) { bulkOperation { id status } userErrors { field message } }
}`;
const BULK_STATUS = `query($id: ID!) {
  node(id: $id) { ... on BulkOperation { id status errorCode objectCount url partialDataUrl } }
}`;
const PRODUCTS_QUERY = `{
  productsCount(query: "status:active") { count }
  products(first: 100, query: "status:active", sortKey: INVENTORY_TOTAL) { nodes { id title totalInventory tracksInventory } }
}`;

async function loadProducts(shop: string, token: string) {
  try {
    const r = await gql<{ productsCount: { count: number }; products: { nodes: { title: string; totalInventory: number | null; tracksInventory: boolean }[] } }>(shop, token, PRODUCTS_QUERY);
    return {
      activos: r.productsCount.count,
      stock_bajo: r.products.nodes
        .filter((p) => p.tracksInventory && (p.totalInventory ?? 0) <= LOW_STOCK)
        .slice(0, 10)
        .map((p) => ({ titulo: p.title, stock: p.totalInventory ?? 0 })),
    };
  } catch (e) {
    if (e instanceof AuthError) throw e;
    // Sin read_products/read_inventory o un producto raro: el resto del tablero sigue igual.
    console.error('shopify: productos:', (e as Error).message);
    return { activos: null, stock_bajo: null };
  }
}

type DashResult = { pending: true } | { pending: false; dashboard: Dashboard; at: string };

async function dashboard(db: SupabaseClient, c: Conn, refresh: boolean): Promise<DashResult> {
  const fresh = c.dashboard && c.dashboard_at && Date.now() - Date.parse(c.dashboard_at) < CACHE_MINUTES * 60_000;
  if (!c.pending_op && fresh && !refresh) return { pending: false, dashboard: c.dashboard!, at: c.dashboard_at! };

  return withToken(db, c, async (token) => {
    const tz = c.timezone || 'UTC';
    const hasta = dayIn(tz)(new Date().toISOString());

    let op = c.pending_op;
    if (op && Date.now() - Date.parse(op.started_at) > OP_STALE_MINUTES * 60_000) op = null;
    if (!op) {
      // Un día de margen (zona horaria) y después se filtra por el día local de la tienda.
      const since = addDays(hasta, -WINDOW_DAYS);
      const r = await gql<{ bulkOperationRunQuery: { bulkOperation: { id: string } | null; userErrors: { message: string }[] } }>(c.shop_domain, token, RUN_BULK, { q: bulkQuery(since) });
      const started = r.bulkOperationRunQuery.bulkOperation;
      if (!started) {
        const msg = r.bulkOperationRunQuery.userErrors.map((e) => e.message).join(' · ');
        // Otra exportación de esta app en la tienda: esperamos y se reintenta en el próximo pedido.
        if (/already in progress|in progress/i.test(msg)) return { pending: true };
        throw new ShopifyError(`Shopify no pudo empezar a exportar los pedidos: ${msg || 'sin detalle'}`);
      }
      op = { id: started.id, started_at: new Date().toISOString() };
      await patchConn(db, c.user_id, { pending_op: op });
    }

    const until = Date.now() + POLL_MAX_MS;
    for (;;) {
      const s = await gql<{ node: { status: string; errorCode: string | null; url: string | null; partialDataUrl: string | null } | null }>(c.shop_domain, token, BULK_STATUS, { id: op.id });
      const st = s.node?.status ?? 'FAILED';
      if (st === 'COMPLETED') {
        let jsonl = '';
        if (s.node?.url) {
          const res = await fetch(s.node.url);
          if (!res.ok) throw new ShopifyError('No se pudo descargar la exportación de Shopify. Probá de nuevo.');
          jsonl = await res.text();
        }
        const products = await loadProducts(c.shop_domain, token);
        const dash: Dashboard = { ...summarize(jsonl, tz, hasta, c.currency || 'USD'), ...products };
        const at = new Date().toISOString();
        await patchConn(db, c.user_id, { dashboard: dash, dashboard_at: at, pending_op: null });
        return { pending: false, dashboard: dash, at };
      }
      if (['FAILED', 'CANCELED', 'EXPIRED', 'CANCELING'].includes(st)) {
        await patchConn(db, c.user_id, { pending_op: null });
        throw new ShopifyError(`La exportación de pedidos de Shopify falló${s.node?.errorCode ? ` (${s.node.errorCode})` : ''}. Probá de nuevo.`);
      }
      if (Date.now() > until) return { pending: true };
      await sleep(POLL_MS);
    }
  });
}

// ---------- Armado de la tienda ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const gid = (kind: string, v: unknown) => {
  const t = String(v ?? '').trim();
  if (new RegExp(`^gid://shopify/${kind}/\\d+$`).test(t)) return t;
  if (/^\d+$/.test(t)) return `gid://shopify/${kind}/${t}`;
  throw new ShopifyError(`Falta un ${kind} válido.`);
};
const userErrors = (r: { userErrors?: { field?: string[]; message: string }[] } | null | undefined) => {
  const e = r?.userErrors ?? [];
  if (e.length) throw new ShopifyError(`Shopify no lo aceptó: ${e.map((x) => (x.field?.length ? `${x.field.join('.')}: ` : '') + x.message).join(' · ')}`);
};
const POLICY_TYPES = ['REFUND_POLICY', 'PRIVACY_POLICY', 'TERMS_OF_SERVICE', 'SHIPPING_POLICY', 'CONTACT_INFORMATION'];
// Solo archivos de tema de texto, dentro de las carpetas de un tema.
const THEME_FILE = /^(sections|snippets|templates|templates\/customers|layout|config|locales|assets|blocks)\/[A-Za-z0-9._-]{1,120}$/;

/** Un tema que se puede tocar: nunca el publicado. */
async function editableTheme(shop: string, token: string, id: string) {
  const r = await gql<{ theme: { id: string; name: string; role: string } | null }>(shop, token, `query($id: ID!) { theme(id: $id) { id name role } }`, { id });
  if (!r.theme) throw new ShopifyError('No encontré ese tema en la tienda.');
  if (r.theme.role === 'MAIN') throw new ShopifyError('Ese es el tema publicado: el armado se hace en una copia. Duplicalo primero con theme_duplicate.');
  return r.theme;
}
const preview = (shop: string, themeId: string) => `https://${shop}/?preview_theme_id=${themeId.split('/').pop()}`;

const BUILD_OPS: Record<string, (shop: string, token: string, input: Obj) => Promise<unknown>> = {
  async theme_list(shop, token) {
    const r = await gql<{ themes: { nodes: { id: string; name: string; role: string; updatedAt: string }[] } }>(shop, token, `{ themes(first: 20) { nodes { id name role updatedAt } } }`);
    return { temas: r.themes.nodes.map((t) => ({ ...t, publicado: t.role === 'MAIN', vista_previa: preview(shop, t.id) })) };
  },
  async theme_duplicate(shop, token, input) {
    const id = gid('OnlineStoreTheme', input.theme_id);
    const name = String(input.name ?? '').trim().slice(0, 50) || 'Genesis – copia de trabajo';
    const r = await gql<{ themeDuplicate: { newTheme: { id: string; name: string; role: string } | null; userErrors: { field?: string[]; message: string }[] } }>(
      shop, token, `mutation($id: ID!, $name: String) { themeDuplicate(id: $id, name: $name) { newTheme { id name role } userErrors { field message } } }`, { id, name });
    userErrors(r.themeDuplicate);
    const t = r.themeDuplicate.newTheme!;
    return { tema: t, vista_previa: preview(shop, t.id) };
  },
  async theme_files_read(shop, token, input) {
    const id = gid('OnlineStoreTheme', input.theme_id);
    const names = (Array.isArray(input.files) ? input.files : []).map(String).filter((f) => THEME_FILE.test(f)).slice(0, 10);
    if (!names.length) throw new ShopifyError('Pasá files con rutas de tema, por ejemplo templates/product.json.');
    const r = await gql<{ theme: { files: { nodes: { filename: string; body: { content?: string } }[] } } | null }>(shop, token,
      `query($id: ID!, $f: [String!]) { theme(id: $id) { files(filenames: $f, first: 10) { nodes { filename body { ... on OnlineStoreThemeFileBodyText { content } } } } } }`, { id, f: names });
    if (!r.theme) throw new ShopifyError('No encontré ese tema en la tienda.');
    return { archivos: r.theme.files.nodes.map((f) => ({ archivo: f.filename, contenido: f.body?.content ?? null })) };
  },
  async theme_files_write(shop, token, input) {
    const theme = await editableTheme(shop, token, gid('OnlineStoreTheme', input.theme_id));
    const files = (Array.isArray(input.files) ? input.files : []).slice(0, 20).map((f) => {
      if (!isObj(f) || !THEME_FILE.test(String(f.filename)) || typeof f.content !== 'string') throw new ShopifyError('Cada archivo lleva filename (ruta del tema) y content (texto).');
      return { filename: String(f.filename), body: { type: 'TEXT', value: f.content } };
    });
    if (!files.length) throw new ShopifyError('No hay archivos para subir.');
    const r = await gql<{ themeFilesUpsert: { upsertedThemeFiles: { filename: string }[] | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
      `mutation($id: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) { themeFilesUpsert(themeId: $id, files: $files) { upsertedThemeFiles { filename } userErrors { field message } } }`, { id: theme.id, files });
    userErrors(r.themeFilesUpsert);
    return { tema: theme.name, subidos: (r.themeFilesUpsert.upsertedThemeFiles ?? []).map((f) => f.filename), vista_previa: preview(shop, theme.id) };
  },
  async product_set(shop, token, input) {
    const product = isObj(input.product) ? { ...input.product } : null;
    if (!product || typeof product.title !== 'string') throw new ShopifyError('Falta product con al menos title.');
    // Lo nuevo queda en borrador; activarlo lo decide el alumno. En una edición no se toca el estado.
    delete product.status;
    if (product.id) product.id = gid('Product', product.id);
    else product.status = 'DRAFT';
    const r = await gql<{ productSet: { product: { id: string; title: string; status: string; handle: string } | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
      `mutation($input: ProductSetInput!) { productSet(synchronous: true, input: $input) { product { id title status handle } userErrors { field message } } }`, { input: product });
    userErrors(r.productSet);
    return { producto: r.productSet.product };
  },
  async page_upsert(shop, token, input) {
    const page: Obj = {};
    if (typeof input.title === 'string') page.title = input.title.slice(0, 255);
    if (typeof input.body === 'string') page.body = input.body;
    if (typeof input.handle === 'string') page.handle = input.handle.slice(0, 255);
    if (input.id) {
      const r = await gql<{ pageUpdate: { page: { id: string; title: string; handle: string } | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
        `mutation($id: ID!, $page: PageUpdateInput!) { pageUpdate(id: $id, page: $page) { page { id title handle } userErrors { field message } } }`, { id: gid('Page', input.id), page });
      userErrors(r.pageUpdate);
      return { pagina: r.pageUpdate.page };
    }
    if (!page.title) throw new ShopifyError('Una página nueva lleva title.');
    const r = await gql<{ pageCreate: { page: { id: string; title: string; handle: string } | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
      `mutation($page: PageCreateInput!) { pageCreate(page: $page) { page { id title handle } userErrors { field message } } }`, { page: { ...page, isPublished: true } });
    userErrors(r.pageCreate);
    return { pagina: r.pageCreate.page };
  },
  async product_go_live(shop, token, input) {
    const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).map((v) => gid('Product', v)))].slice(0, MAX_GO_LIVE);
    if (!ids.length) throw new ShopifyError('Pasá ids con los productos a activar.');
    const canal = input.canal !== false;
    let onlineStore: string | null = null;
    if (canal) {
      const r = await gql<{ publications: { nodes: { id: string; catalog: { title: string } | null }[] } }>(shop, token,
        `{ publications(first: 25) { nodes { id catalog { title } } } }`);
      onlineStore = r.publications.nodes.find((p) => /^(online store|tienda online)$/i.test(p.catalog?.title?.trim() ?? ''))?.id ?? null;
      if (!onlineStore) throw new ShopifyError('No encontré el canal Tienda online en esta tienda. Revisá en Shopify, en Canales de venta, que esté agregado.');
    }
    const hechos: { id: string; titulo: string; estado: string; en_tienda_online: boolean }[] = [];
    for (const id of ids) {
      const u = await gql<{ productUpdate: { product: { id: string; title: string; status: string } | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
        `mutation($p: ProductUpdateInput!) { productUpdate(product: $p) { product { id title status } userErrors { field message } } }`, { p: { id, status: 'ACTIVE' } });
      userErrors(u.productUpdate);
      let enTienda = false;
      if (onlineStore) {
        const pub = await gql<{ publishablePublish: { userErrors: { field?: string[]; message: string }[] } }>(shop, token,
          `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`, { id, input: [{ publicationId: onlineStore }] });
        userErrors(pub.publishablePublish);
        enTienda = true;
      }
      hechos.push({ id, titulo: u.productUpdate.product?.title ?? '', estado: u.productUpdate.product?.status ?? 'ACTIVE', en_tienda_online: enTienda });
    }
    return { productos: hechos };
  },
  async policy_update(shop, token, input) {
    const type = String(input.type ?? '');
    if (!POLICY_TYPES.includes(type) || typeof input.body !== 'string') throw new ShopifyError(`Pasá type (${POLICY_TYPES.join(', ')}) y body.`);
    const r = await gql<{ shopPolicyUpdate: { shopPolicy: { type: string; url: string } | null; userErrors: { field?: string[]; message: string }[] } }>(shop, token,
      `mutation($p: ShopPolicyInput!) { shopPolicyUpdate(shopPolicy: $p) { shopPolicy { type url } userErrors { field message } } }`, { p: { type, body: input.body } });
    userErrors(r.shopPolicyUpdate);
    return { politica: r.shopPolicyUpdate.shopPolicy };
  },
};

async function build(db: SupabaseClient, c: Conn, op: unknown, input: unknown) {
  const run = BUILD_OPS[String(op)];
  if (!run) throw new ShopifyError(`Operación desconocida. Las que hay: ${Object.keys(BUILD_OPS).join(', ')}.`);
  if (!isObj(input ?? {})) throw new ShopifyError('input tiene que ser un objeto.');
  if (JSON.stringify(input ?? {}).length > MAX_BUILD_BYTES) throw new ShopifyError('Es demasiado para una sola vez: mandalo en partes.');
  // Si faltan permisos con un token guardado, se pide uno nuevo: trae los permisos que el alumno haya agregado.
  if (faltan(c.scopes, BUILD_SCOPES).length) { c.access_token_enc = null; c.token_expires_at = null; }
  const extra = String(op) === 'product_go_live' && (input as Obj)?.canal !== false ? PUBLISH_SCOPES : [];
  if (extra.length && faltan(c.scopes, extra).length) { c.access_token_enc = null; c.token_expires_at = null; }
  return withToken(db, c, async (token) => {
    const sinCanal = faltan(c.scopes, extra);
    if (sinCanal.length) {
      throw new ShopifyError(
        `Para poner los productos a la venta en la Tienda online, la app de Shopify necesita el permiso ${sinCanal.join(', ')}. ` +
          'Agregalo en la versión de la app en el Dev Dashboard (o tocá Conectar Shopify en la app de Genesis, que lo agrega solo), ' +
          'aprobá la actualización de permisos en la tienda y volvé a conectar la tienda en el campus.',
      );
    }
    const missing = faltan(c.scopes, BUILD_SCOPES);
    if (missing.length) {
      throw new ShopifyError(`Para armar la tienda, la app de Shopify necesita estos permisos: ${missing.join(', ')}. Agregalos en la versión de la app en el Dev Dashboard, publicá la versión y probá de nuevo.`);
    }
    return run(c.shop_domain, token, (input ?? {}) as Obj);
  });
}

// ---------- Handler ----------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return json({ error: 'No autenticado' }, 401);
  const { data: me } = await db.from('profiles').select('role, active, must_change_password').eq('id', caller.user.id).single();
  if (!me || !me.active || me.must_change_password) return json({ error: 'Sin permisos' }, 403);
  const isAdmin = me.role === 'superadmin';

  if (!KEY_B64) return json({ ok: false, falta: ['SHOPIFY_ENCRYPTION_KEY'] });

  const body = await req.json().catch(() => ({}));
  let userId = caller.user.id;
  if (body.user_id && body.user_id !== userId) {
    if (!isAdmin) return json({ error: 'Sin permisos' }, 403);
    if (typeof body.user_id !== 'string') return json({ error: 'user_id inválido' }, 400);
    userId = body.user_id;
  }

  try {
    switch (body.action) {
      case 'status':
        return json({ ok: true, ...publicConn(await loadConn(db, userId)) });
      case 'connect': {
        if (userId !== caller.user.id) return json({ error: 'Cada alumno conecta su propia tienda' }, 403);
        return json({ ok: true, ...publicConn(await connect(db, userId, body)) });
      }
      case 'disconnect': {
        const { error } = await db.from('shopify_connections').delete().eq('user_id', userId);
        if (error) throw new Error(error.message);
        return json({ ok: true, conectada: false });
      }
      case 'dashboard': {
        const c = await loadConn(db, userId);
        if (!c) return json({ ok: true, conectada: false });
        const r = await dashboard(db, c, body.refresh === true);
        const fresh = await loadConn(db, userId);
        if (r.pending) return json({ ok: true, ...publicConn(fresh), pending: true, dashboard: c.dashboard, actualizado: c.dashboard_at });
        return json({ ok: true, ...publicConn(fresh), pending: false, dashboard: r.dashboard, actualizado: r.at });
      }
      case 'build': {
        const c = await loadConn(db, userId);
        if (!c) return json({ ok: false, error: 'Primero conectá la tienda en Mi tienda.', conectada: false });
        const result = await build(db, c, body.op, body.input);
        return json({ ok: true, op: body.op, ...(result as Obj) });
      }
      default:
        return json({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    const msg = (e as Error).message;
    console.error('shopify:', body.action, msg);
    if (e instanceof ShopifyError) {
      const c = body.action === 'connect' ? null : await loadConn(db, userId).catch(() => null);
      return json({ ok: false, error: msg, ...(c ? publicConn(c) : {}) });
    }
    return json({ ok: false, error: 'Error interno. Probá de nuevo en un rato.' }, 500);
  }
});
