// Edge Function: landings del low ticket (Fast Roadmap + Test Builder) y su cobro por Whop.
//
//   POST /lp/evento     { landing, event, session, plan?, utm? }   → registra visita, llegada a la oferta o clic
//   GET  /lp/checkout?landing=&plan=&session=&utm_source=…         → crea el checkout en Whop con la landing en la
//                                                                     metadata y redirige al pago
//   POST /lp/whop                                                   → webhook de Whop: guarda la venta con su landing
//
// Pública (desplegar con --no-verify-jwt). Secrets:
//   WHOP_API_KEY          clave de la API de Whop (permiso checkout_configuration:create). Sin ella el checkout
//                         igual funciona, con el link directo del plan, pero la venta no queda atribuida a la landing.
//   WHOP_WEBHOOK_SECRET   secreto del webhook de Whop (eventos payment.succeeded).
//   WHOP_PLAN_BASE        id del plan de USD 49 (plan_…).
//   WHOP_PLAN_PRO         id del plan de USD 78 (plan_…).
// Las claves nunca salen de acá: no van en las respuestas, ni en los errores, ni en los logs.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const LANDINGS = new Set(['digital', 'producto', 'vsl']);
const EVENTS = new Set(['visita', 'oferta', 'click']);
const PLANS = new Set(['base', 'pro']);
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const API_KEY = env('WHOP_API_KEY');
const HOOK_SECRET = env('WHOP_WEBHOOK_SECRET');
const PLAN_ID: Record<string, string> = { base: env('WHOP_PLAN_BASE'), pro: env('WHOP_PLAN_PRO') };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const clean = (v: unknown, max = 120) => String(v ?? '').replace(/[^\w.\-@ ]/g, '').slice(0, max);
function utmOf(src: Record<string, unknown> | URLSearchParams) {
  const out: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = src instanceof URLSearchParams ? src.get(k) : src[k];
    if (v) out[k] = clean(v, k === 'fbclid' ? 200 : 120);
  }
  return out;
}

// ---------- Eventos de la landing ----------
async function evento(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const landing = String(b.landing ?? ''), event = String(b.event ?? ''), session = clean(b.session, 64);
  if (!LANDINGS.has(landing) || !EVENTS.has(event) || session.length < 8) return json({ error: 'datos inválidos' }, 400);
  const plan = PLANS.has(String(b.plan)) ? String(b.plan) : null;
  const utm = utmOf((b.utm as Record<string, unknown>) ?? {});
  // La visita y la llegada a la oferta valen una vez por sesión (índice único): el duplicado se ignora.
  const { error } = await db.from('lp_events').insert({ landing, event, session, plan, utm });
  if (error && error.code !== '23505') console.error('lp_events', error.message);
  return json({ ok: true });
}

// ---------- Checkout: crea la sesión de Whop con la landing en la metadata ----------
async function checkout(url: URL) {
  const p = url.searchParams;
  const landing = LANDINGS.has(p.get('landing') ?? '') ? p.get('landing')! : null;
  const plan = PLANS.has(p.get('plan') ?? '') ? p.get('plan')! : 'base';
  const session = clean(p.get('session'), 64);
  const planId = PLAN_ID[plan];
  if (!planId) return json({ error: 'falta configurar el plan' }, 503);
  const direct = `https://whop.com/checkout/${encodeURIComponent(planId)}/`;
  if (!API_KEY) return Response.redirect(direct, 302);
  try {
    const r = await fetch('https://api.whop.com/api/v1/checkout_configurations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan_id: planId, metadata: { landing, plan, session, ...utmOf(p) } }),
    });
    const c = await r.json().catch(() => ({}));
    const to = typeof c?.purchase_url === 'string' ? c.purchase_url : '';
    if (!r.ok || !to) {
      console.error('whop checkout', r.status, JSON.stringify(c?.error ?? c).slice(0, 300));
      return Response.redirect(direct, 302);
    }
    return Response.redirect(to.startsWith('http') ? to : `https://${to}`, 302);
  } catch (e) {
    console.error('whop checkout', e instanceof Error ? e.message : String(e));
    return Response.redirect(direct, 302);
  }
}

// ---------- Webhook de Whop (Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature) ----------
const enc = new TextEncoder();
function keyBytes(secret: string) {
  if (secret.startsWith('whsec_')) {
    const bin = atob(secret.slice(6));
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  }
  return enc.encode(secret);
}
async function verify(req: Request, body: string) {
  if (!HOOK_SECRET) return false;
  const id = req.headers.get('webhook-id') ?? '', ts = req.headers.get('webhook-timestamp') ?? '';
  const sigs = (req.headers.get('webhook-signature') ?? '').split(' ').map((s) => s.split(',')[1]).filter(Boolean);
  if (!id || !ts || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const key = await crypto.subtle.importKey('raw', keyBytes(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${ts}.${body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return sigs.some((s) => s === expected);
}

const pick = (o: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);

async function whop(req: Request) {
  const body = await req.text();
  if (!(await verify(req, body))) return json({ error: 'firma inválida' }, 401);
  let e: Record<string, unknown>;
  try {
    e = JSON.parse(body);
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const type = String(e.type ?? e.action ?? '');
  if (type !== 'payment.succeeded') return json({ ok: true, ignored: type });
  const d = (e.data ?? {}) as Record<string, unknown>;
  const meta = ((d.metadata ?? pick(d, 'checkout_configuration', 'metadata') ?? {}) as Record<string, unknown>);
  const landing = LANDINGS.has(String(meta.landing)) ? String(meta.landing) : null;
  const planId = String(pick(d, 'plan', 'id') ?? d.plan_id ?? '');
  const plan = PLANS.has(String(meta.plan)) ? String(meta.plan)
    : planId && planId === PLAN_ID.pro ? 'pro' : planId && planId === PLAN_ID.base ? 'base' : null;
  const amount = Number(d.total ?? d.final_amount ?? d.subtotal ?? d.usd_total ?? NaN);
  const row = {
    whop_id: String(d.id ?? e.id ?? crypto.randomUUID()),
    landing,
    session: meta.session ? clean(meta.session, 64) : null,
    plan,
    amount: Number.isFinite(amount) ? amount : null,
    currency: String(d.currency ?? 'usd').toUpperCase().slice(0, 8),
    email: String(pick(d, 'user', 'email') ?? pick(d, 'member', 'email') ?? '').slice(0, 200) || null,
    utm: utmOf(meta),
    raw: e,
  };
  const { error } = await db.from('lp_sales').upsert(row, { onConflict: 'whop_id', ignoreDuplicates: true });
  if (error) {
    console.error('lp_sales', error.message);
    return json({ error: 'no se pudo guardar' }, 500);
  }
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split('/').filter(Boolean).pop();
  try {
    if (route === 'evento' && req.method === 'POST') return await evento(req);
    if (route === 'checkout' && req.method === 'GET') return await checkout(url);
    if (route === 'whop' && req.method === 'POST') return await whop(req);
    return json({ error: 'no existe' }, 404);
  } catch (e) {
    console.error('lp', e instanceof Error ? e.message : String(e));
    return json({ error: 'error interno' }, 500);
  }
});
