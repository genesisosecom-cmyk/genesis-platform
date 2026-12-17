// Edge Function: la cuenta de Meta de cada alumno dentro del Test Builder.
//
// El alumno pega el token de su usuario del sistema (creado con su propia app en su Business
// Manager). Se comprueba contra la Graph API, se cifra y se guarda en tb_meta_tokens. Desde ahí
// los agentes y el tracker leen su cuenta, en la web o en la app de escritorio.
//
// Secret: META_TOKEN_KEY (32 bytes en base64: `openssl rand -base64 32`). El token nunca sale de
// acá: no va en respuestas, errores ni logs, y las URLs de paginación de Meta (que lo llevan) no
// se devuelven.
//
// Solo lectura. Las rutas y los parámetros salen de una lista cerrada, la misma que usa la app de
// escritorio; nada de "method" ni de campos que devuelvan tokens. Subir campañas sigue siendo un
// botón del alumno en la Fábrica (con confirmación de la app), no algo que pase por acá.
//
// Acciones (POST, JSON), siempre sobre la cuenta del que llama:
//   { action: 'status' }                       → estado (sin el token)
//   { action: 'save_token', token }            → comprueba, cifra y guarda
//   { action: 'set_ad_account', id }           → comprueba el acceso y guarda la cuenta
//   { action: 'clear' }                        → borra todo
//   { action: 'get', path, params? }           → lectura a la Graph API con el token del alumno
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

const META_VERSION = (Deno.env.get('META_VERSION') ?? 'v25.0').trim();
const GRAPH = `https://graph.facebook.com/${META_VERSION}`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Error con un mensaje que se le puede mostrar al alumno tal cual. */
class MetaError extends Error {}

// ---------- Cifrado (AES-GCM) ----------

const KEY_B64 = (Deno.env.get('META_TOKEN_KEY') ?? '').trim();
let keyPromise: Promise<CryptoKey> | null = null;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function key() {
  if (!keyPromise) {
    const raw = unb64(KEY_B64);
    if (raw.length !== 32) throw new Error('META_TOKEN_KEY tiene que ser de 32 bytes en base64');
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

// ---------- Graph API ----------

/** Rutas de solo lectura (las mismas que acepta la app de escritorio). */
export const READ_PATHS = [
  /^me$/,
  /^me\/adaccounts$/,
  /^act_\d{5,25}$/,
  /^act_\d{5,25}\/(insights|adsets|ads|campaigns|adspixels|promote_pages)$/,
  /^\d{5,25}$/,
  /^\d{5,25}\/(insights|stats)$/,
];
export const READ_PARAMS = new Set(['fields', 'level', 'time_increment', 'time_range', 'limit', 'after', 'date_preset', 'filtering', 'breakdowns', 'action_attribution_windows']);

/** Deja solo lo que se puede leer; tira error si la ruta o un campo no se permiten. */
export function safeRead(path: unknown, params: unknown) {
  const p = String(path ?? '').replace(/^\/+/, '');
  if (!READ_PATHS.some((re) => re.test(p))) throw new MetaError(`Ruta de Meta no permitida: ${p.slice(0, 80)}`);
  const safe: Record<string, unknown> = {};
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
      if (!READ_PARAMS.has(k) || v == null) continue;
      if (k === 'fields' && (typeof v !== 'string' || /token|secret|access/i.test(v))) throw new MetaError('Ese campo de Meta no se puede leer desde el campus.');
      safe[k] = v;
    }
  }
  return { path: p, params: safe };
}

/** Saca de un texto cualquier cosa que se parezca al token. */
const redact = (s: string, tok: string) => (tok ? s.split(tok).join('[token]') : s).replace(/access_token=[^&\s"]+/g, 'access_token=[token]');

async function graph(path: string, params: Record<string, unknown>, tok: string) {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(25_000) });
  } catch {
    throw new MetaError('Meta no respondió. Probá de nuevo en un rato.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error ?? {};
    throw new MetaError(redact(`Meta respondió: ${e.message ?? res.statusText}${e.code ? ` (código ${e.code})` : ''}`, tok));
  }
  // Las URLs de paginación llevan el token: se devuelve solo el cursor.
  if (body.paging) body.paging = { cursors: body.paging.cursors, ...(body.paging.next ? { next: true } : {}) };
  return body;
}

// ---------- Datos ----------

type Row = {
  user_id: string; token_enc: string; meta_user_id: string | null; meta_user_name: string | null;
  ad_account: string | null; account_name: string | null; currency: string | null;
  status: string; last_error: string | null; saved_at: string;
};

async function load(db: SupabaseClient, userId: string): Promise<Row | null> {
  const { data, error } = await db.from('tb_meta_tokens').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Row | null;
}

/** Lo que ve el campus: lo mismo que devuelve la app de escritorio, sin el token. */
const pub = (r: Row | null) => ({
  connected: Boolean(r),
  user: r?.meta_user_id ? { id: r.meta_user_id, name: r.meta_user_name ?? '' } : null,
  adAccount: r?.ad_account ?? null,
  accountName: r?.account_name ?? null,
  currency: r?.currency ?? null,
  version: META_VERSION,
  savedAt: r?.saved_at ?? null,
  error: r?.status === 'error' ? r.last_error : null,
  where: 'campus' as const,
});

async function markError(db: SupabaseClient, userId: string, msg: string) {
  await db.from('tb_meta_tokens').update({ status: 'error', last_error: msg.slice(0, 300), updated_at: new Date().toISOString() }).eq('user_id', userId);
}

// ---------- Handler ----------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return json({ error: 'No autenticado' }, 401);
  const { data: me } = await db.from('profiles').select('active, must_change_password').eq('id', caller.user.id).single();
  if (!me || !me.active || me.must_change_password) return json({ error: 'Sin permisos' }, 403);

  // Sin la clave, el campus sigue con la app de escritorio.
  if (!KEY_B64) return json({ ok: false, falta: ['META_TOKEN_KEY'] });

  const userId = caller.user.id;
  const body = await req.json().catch(() => ({}));

  try {
    switch (body.action) {
      case 'status':
        return json({ ok: true, ...pub(await load(db, userId)) });

      case 'save_token': {
        const tok = String(body.token ?? '').trim();
        if (!/^[A-Za-z0-9_-]{40,600}$/.test(tok)) throw new MetaError('Eso no parece un token de Meta. Copialo entero desde el usuario del sistema.');
        const who = await graph('me', { fields: 'id,name' }, tok);
        const prev = await load(db, userId);
        const row = {
          user_id: userId,
          token_enc: await encrypt(tok),
          meta_user_id: String(who.id ?? ''),
          meta_user_name: String(who.name ?? ''),
          // Si cambia el usuario del sistema, la cuenta elegida se vuelve a elegir.
          ad_account: prev && prev.meta_user_id === String(who.id ?? '') ? prev.ad_account : null,
          account_name: prev && prev.meta_user_id === String(who.id ?? '') ? prev.account_name : null,
          currency: prev && prev.meta_user_id === String(who.id ?? '') ? prev.currency : null,
          status: 'ok', last_error: null,
          saved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        const { error } = await db.from('tb_meta_tokens').upsert(row);
        if (error) throw new Error(error.message);
        return json({ ok: true, ...pub(await load(db, userId)) });
      }

      case 'set_ad_account': {
        const r = await load(db, userId);
        if (!r) throw new MetaError('Primero pegá el token de Meta.');
        const clean = String(body.id ?? '').replace(/^act_/, '');
        if (!/^\d{5,25}$/.test(clean)) throw new MetaError('Cuenta publicitaria inválida.');
        const act = `act_${clean}`;
        const tok = await decrypt(r.token_enc);
        let acc: Record<string, unknown>;
        try {
          acc = await graph(act, { fields: 'name,currency' }, tok);
        } catch (e) {
          if (e instanceof MetaError) await markError(db, userId, e.message);
          throw e;
        }
        const { error } = await db.from('tb_meta_tokens').update({
          ad_account: act, account_name: String(acc.name ?? ''), currency: String(acc.currency ?? ''),
          status: 'ok', last_error: null, updated_at: new Date().toISOString(),
        }).eq('user_id', userId);
        if (error) throw new Error(error.message);
        return json({ ok: true, ...pub(await load(db, userId)) });
      }

      case 'clear': {
        const { error } = await db.from('tb_meta_tokens').delete().eq('user_id', userId);
        if (error) throw new Error(error.message);
        return json({ ok: true, ...pub(null) });
      }

      case 'get': {
        const r = await load(db, userId);
        if (!r) throw new MetaError('Meta no está conectado. Está en Configuración, en el tutorial del token.');
        const { path, params } = safeRead(body.path, body.params);
        const tok = await decrypt(r.token_enc);
        try {
          const data = await graph(path, params, tok);
          if (r.status === 'error') await db.from('tb_meta_tokens').update({ status: 'ok', last_error: null }).eq('user_id', userId);
          return json({ ok: true, data });
        } catch (e) {
          // Token vencido o revocado (190) o sin permisos (200, 10): queda marcado para que Configuración lo muestre.
          if (e instanceof MetaError && /código (190|200|10)\)/.test(e.message)) await markError(db, userId, e.message);
          throw e;
        }
      }

      default:
        return json({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    if (e instanceof MetaError) return json({ ok: false, error: e.message });
    console.error('meta-alumno:', body.action, (e as Error).message);
    return json({ ok: false, error: 'Error interno. Probá de nuevo en un rato.' }, 500);
  }
});
