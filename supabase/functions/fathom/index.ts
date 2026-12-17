// Edge Function: banco de llamadas de Fathom (Admin → Ventas → Llamadas).
//
// Pública (desplegar con --no-verify-jwt): el webhook de Fathom no manda JWT. Cada ruta se valida:
//   POST /fathom                 { action, … }  → solo superadmin (JWT del panel)
//     · connect    { api_key, owner_id? }  valida la key, crea el webhook en Fathom y trae el último mes.
//                                 Una cuenta por closer (owner_id = sales_reps.id): reemplaza solo la de ese closer
//     · sync       { id? }       vuelve a pedir las llamadas desde la última sincronización
//     · disconnect { id? }       borra el webhook en Fathom y la key (las llamadas quedan)
//     · backfill   (interno)     sigue un backfill largo; header x-internal = service role key
//   POST /fathom/webhook?c=<id>   «New meeting content ready» de Fathom; firma verificada con el
//                                 secreto del webhook (webhook-id / webhook-timestamp / webhook-signature)
//
// La API key y el secreto del webhook viven en private.fathom_connections (se leen con la RPC
// fathom_conn, solo service_role). Nunca salen en respuestas, errores ni logs (redact()).
// Docs: https://developers.fathom.ai (base https://api.fathom.ai/external/v1, header X-Api-Key).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };

const API = 'https://api.fathom.ai/external/v1';
const BACKFILL_DAYS = 30;
/** Un backfill corta a este tiempo y sigue en otra invocación (límite de las Edge Functions). */
const SLICE_MS = 100_000;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SELF = `${SUPABASE_URL}/functions/v1/fathom`;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

interface Conn {
  id: string;
  api_key: string;
  webhook_id: string | null;
  webhook_secret: string | null;
  account_email: string | null;
  last_sync_at: string | null;
  backfill_count: number;
}

let secrets: string[] = [];
/** Saca la key y los secretos de cualquier texto. */
const redact = (t: string) => secrets.reduce((s, k) => (k ? s.split(k).join('…') : s), String(t ?? ''));

async function conn(action: 'get' | 'create' | 'update' | 'delete', p: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc('fathom_conn', { p_action: action, p });
  if (error) throw new Error(`fathom_conn ${action}: ${error.message}`);
  if (action === 'get' && data) secrets = [data.api_key, data.webhook_secret].filter(Boolean);
  return data;
}

class FathomError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

/** Llamada a la API de Fathom. Reintenta los 429 (respeta Retry-After) hasta 4 veces. */
async function fathom(key: string, path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { ...init, headers: { 'X-Api-Key': key, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    } catch (e) {
      throw new FathomError(0, `No se pudo conectar con Fathom: ${(e as Error).message}`);
    }
    if (res.status === 429 && attempt < 4) {
      const wait = Math.min(60, Number(res.headers.get('retry-after')) || 15);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (res.status === 204) return {};
    const text = await res.text();
    if (!res.ok) {
      const msg = res.status === 401 ? 'La API key no es válida (Fathom respondió 401).' : `Fathom respondió ${res.status}: ${text.slice(0, 300)}`;
      throw new FathomError(res.status, redact(msg));
    }
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return {};
    }
  }
}

const meetingsQuery = (since: string, cursor?: string | null) => {
  const qs = new URLSearchParams({
    created_after: since,
    include_summary: 'true', include_transcript: 'true', include_action_items: 'true',
    include_highlights: 'true', include_crm_matches: 'true',
  });
  if (cursor) qs.set('cursor', cursor);
  return `/meetings?${qs}`;
};

async function save(meeting: Record<string, unknown>, connId: string, source: 'webhook' | 'sync') {
  const { data, error } = await db.rpc('fathom_upsert_call', { p: meeting, p_connection: connId, p_source: source });
  if (error) throw new Error(`fathom_upsert_call: ${error.message}`);
  return data as { ok: boolean; nueva?: boolean };
}

/**
 * Trae las llamadas creadas desde `since`, página por página. Si se acerca al límite de tiempo,
 * se vuelve a llamar a sí misma con el cursor para seguir.
 */
async function backfill(c: Conn, since: string, cursor: string | null, count: number) {
  const started = Date.now();
  const syncStart = new Date().toISOString();
  try {
    do {
      const page = await fathom(c.api_key, meetingsQuery(since, cursor));
      const items = (page.items as Record<string, unknown>[]) ?? [];
      for (const m of items) {
        const r = await save(m, c.id, 'sync');
        if (r.ok) count++;
        if (!c.account_email && m.recorded_by) {
          const rb = m.recorded_by as { email?: string; name?: string };
          await conn('update', { id: c.id, account_email: rb.email ?? null, account_name: rb.name ?? null });
          c.account_email = rb.email ?? null;
        }
      }
      cursor = (page.next_cursor as string | null) ?? null;
      await conn('update', { id: c.id, backfill_count: count });
      if (cursor && Date.now() - started > SLICE_MS) {
        // Sigue en otra invocación (no se espera la respuesta).
        EdgeRuntime.waitUntil(fetch(SELF, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-internal': SERVICE_KEY },
          body: JSON.stringify({ action: 'backfill', id: c.id, since, cursor, count }),
        }).catch((e) => console.error('fathom: no se pudo seguir el backfill:', (e as Error).message)));
        return;
      }
    } while (cursor);
    await conn('update', { id: c.id, sync_status: 'ok', sync_error: null, last_sync_at: syncStart, backfill_count: count });
  } catch (e) {
    const msg = redact((e as Error).message);
    console.error('fathom backfill:', msg);
    await conn('update', { id: c.id, sync_status: 'error', sync_error: msg, backfill_count: count });
  }
}

// ---------- Webhook de Fathom ----------

const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

async function validSignature(secret: string, id: string, ts: string, body: string, header: string) {
  if (!secret || !id || !ts || !header) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const raw = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return header.split(' ').map((s) => s.split(',').pop() ?? '').some((sig) => {
    if (sig.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  });
}

async function onWebhook(req: Request) {
  const id = new URL(req.url).searchParams.get('c') ?? '';
  const body = await req.text();
  const c = /^[0-9a-f-]{36}$/i.test(id) ? ((await conn('get', { id })) as Conn | null) : null;
  if (!c || c.id !== id) return json({ ok: false, error: 'Conexión desconocida' }, 404);
  const ok = await validSignature(c.webhook_secret ?? '', req.headers.get('webhook-id') ?? '', req.headers.get('webhook-timestamp') ?? '', body, req.headers.get('webhook-signature') ?? '');
  if (!ok) return json({ ok: false, error: 'Firma inválida' }, 401);
  let meeting: Record<string, unknown>;
  try {
    meeting = JSON.parse(body);
  } catch {
    return json({ ok: false, error: 'Body inválido' }, 400);
  }
  const r = await save(meeting, c.id, 'webhook');
  return json(r, r.ok ? 200 : 400);
}

// ---------- Acciones del panel ----------

async function connect(apiKey: string, user: { id: string; name: string }, owner: { id: string; name: string } | null) {
  const key = apiKey.trim();
  secrets = [key];
  // Validar la key (una página sin transcripciones: no es un pedido «pesado»).
  const probe = await fathom(key, `/meetings?created_after=${encodeURIComponent(new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString())}`);
  const first = ((probe.items as Record<string, unknown>[]) ?? [])[0]?.recorded_by as { email?: string; name?: string } | undefined;

  // Una conexión por closer: si ese closer ya tenía una, se borra su webhook en Fathom.
  const old = (await conn('get', { owner: owner?.id ?? '' })) as Conn | null;
  if (old?.webhook_id) await fathom(old.api_key, `/webhooks/${old.webhook_id}`, { method: 'DELETE' }).catch((e) => console.error('fathom: no se pudo borrar el webhook viejo:', redact((e as Error).message)));
  secrets = [key];

  const { id } = (await conn('create', { api_key: key, account_email: first?.email ?? null, account_name: first?.name ?? null, connected_by: user.id, connected_by_name: user.name, owner_id: owner?.id ?? null, owner_name: owner?.name ?? null })) as { id: string };
  const destination = `${SELF}/webhook?c=${id}`;
  const payload = (triggered_for: string[]) => JSON.stringify({ destination_url: destination, include_transcript: true, include_summary: true, include_action_items: true, include_crm_matches: true, triggered_for });
  let hook: Record<string, unknown>;
  try {
    try {
      hook = await fathom(key, '/webhooks', { method: 'POST', body: payload(['my_recordings', 'shared_external_recordings', 'my_shared_with_team_recordings']) });
    } catch (e) {
      // my_shared_with_team_recordings es solo de los planes Team.
      if ((e as FathomError).status !== 400) throw e;
      hook = await fathom(key, '/webhooks', { method: 'POST', body: payload(['my_recordings', 'shared_external_recordings']) });
    }
  } catch (e) {
    // Sin webhook no queda vinculada: se borra la conexión a medias.
    await conn('delete', { id });
    throw e;
  }
  await conn('update', { id, webhook_id: String(hook.id ?? ''), webhook_secret: String(hook.secret ?? '') });

  const c = (await conn('get', { id })) as Conn;
  const since = new Date(Date.now() - BACKFILL_DAYS * 86_400_000).toISOString();
  EdgeRuntime.waitUntil(backfill(c, since, null, 0));
  return { ok: true, id, cuenta: first?.email ?? null };
}

async function admin(req: Request) {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  const { data: caller } = await db.auth.getUser(jwt);
  if (!caller.user) return null;
  const { data: me } = await db.from('profiles').select('role, active, must_change_password, full_name, email').eq('id', caller.user.id).single();
  if (!me || me.role !== 'superadmin' || !me.active || me.must_change_password) return null;
  return { id: caller.user.id, name: String(me.full_name || me.email || '') };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  secrets = [];
  try {
    if (new URL(req.url).pathname.endsWith('/webhook')) return await onWebhook(req);

    const body = await req.json().catch(() => ({}));
    if (body.action === 'backfill') {
      if (req.headers.get('x-internal') !== SERVICE_KEY) return json({ error: 'Sin permisos' }, 403);
      const c = (await conn('get', { id: body.id })) as Conn | null;
      if (!c) return json({ error: 'Conexión desconocida' }, 404);
      EdgeRuntime.waitUntil(backfill(c, body.since, body.cursor ?? null, Number(body.count) || 0));
      return json({ ok: true });
    }

    const user = await admin(req);
    if (!user) return json({ error: 'Sin permisos' }, 403);

    if (body.action === 'connect') {
      if (typeof body.api_key !== 'string' || body.api_key.trim().length < 10) return json({ error: 'Pegá la API key de Fathom' }, 400);
      let owner: { id: string; name: string } | null = null;
      if (typeof body.owner_id === 'string' && body.owner_id) {
        const { data: rep } = await db.from('sales_reps').select('id, name').eq('id', body.owner_id).maybeSingle();
        if (!rep) return json({ error: 'No existe ese closer' }, 400);
        owner = rep as { id: string; name: string };
      }
      return json(await connect(body.api_key, user, owner));
    }
    const c = (await conn('get', typeof body.id === 'string' && body.id ? { id: body.id } : {})) as Conn | null;
    if (!c) return json({ error: 'No hay ninguna cuenta de Fathom vinculada' }, 400);
    if (body.action === 'sync') {
      // Desde la última sincronización (con un día de margen) o el último mes.
      const from = c.last_sync_at ? Date.parse(c.last_sync_at) - 86_400_000 : Date.now() - BACKFILL_DAYS * 86_400_000;
      await conn('update', { id: c.id, sync_status: 'sincronizando', sync_error: null });
      EdgeRuntime.waitUntil(backfill(c, new Date(from).toISOString(), null, 0));
      return json({ ok: true });
    }
    if (body.action === 'disconnect') {
      if (c.webhook_id) await fathom(c.api_key, `/webhooks/${c.webhook_id}`, { method: 'DELETE' }).catch((e) => console.error('fathom: no se pudo borrar el webhook:', redact((e as Error).message)));
      await conn('delete', { id: c.id });
      return json({ ok: true });
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    const msg = redact((e as Error).message);
    console.error('fathom:', msg);
    return json({ ok: false, error: msg }, e instanceof FathomError ? 502 : 500);
  }
});
