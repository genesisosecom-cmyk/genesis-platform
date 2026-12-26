// Edge Function: landings del low ticket (Fast Roadmap + Test Builder), su cobro por Whop y el acceso al campus.
//
//   POST /lp/evento     { landing, event, session, plan?, utm?, titular? }   → registra visita, llegada a la oferta o clic
//   GET  /lp/checkout?landing=&plan=&session=&utm_source=…         → crea el checkout en Whop con la landing y un
//                                                                     código de acceso (claim) en la metadata, y
//                                                                     redirige al pago. Whop devuelve al comprador a
//                                                                     /activar?c=<claim>
//   GET  /lp/activar?c=                                             → estado del código: pendiente, listo, existe, usado
//   POST /lp/activar    { c, full_name, password, email? }          → crea la cuenta del campus con acceso al low ticket
//   POST /lp/whop                                                   → webhook de Whop: payment.succeeded guarda la venta
//                                                                     y el acceso; membership.updated da de baja o
//                                                                     reactiva la cuenta según el estado
//   GET  /lp/descarga   (con la sesión del campus)                  → qué versión de la app hay para Windows y Mac
//   POST /lp/descarga   { os } (con la sesión del campus)           → link de descarga propio de ese usuario, 10 minutos
//   GET  /lp/bajar?t=                                               → canjea el link y redirige al instalador
//
// Pública (desplegar con --no-verify-jwt). Secrets:
//   WHOP_API_KEY          clave de la API de Whop (crear checkouts). Sin ella el checkout igual funciona, con el
//                         link directo del plan, pero sin landing ni código de acceso: el alta se hace a mano.
//   WHOP_WEBHOOK_SECRET   secreto del webhook de Whop (eventos de pagos y membresías).
//   WHOP_PLAN_BASE        id del plan de USD 49 (plan_…).
//   WHOP_PLAN_PRO         id del plan de USD 78 (plan_…).
//   SITE_URL              (opcional) dominio del campus; por defecto https://genesis-platform-pi.vercel.app
//   APP_DOWNLOAD_BASE     (opcional) dirección pública del bucket con los instaladores de la app.
//   APP_CANAL             (opcional) carpeta del bucket que se ofrece: "alumnos" (por defecto) o "prueba".
// Las claves nunca salen de acá: no van en las respuestas, ni en los errores, ni en los logs.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const LANDINGS = new Set(['digital', 'producto', 'vsl', 'vsl2', 'vsl3']);
const EVENTS = new Set(['visita', 'oferta', 'click']);
const PLANS = new Set(['base', 'pro']);
const TITULARES = new Set(['t1', 't2', 't3']);
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
// Módulos del low ticket: Fast Roadmap. Día cero es solo de la mentoría.
const LOW_TICKET_MODULES = ['4df41864-48a3-4b56-b893-fd28bff3a7d6'];
// Estados de la membresía de Whop que dan acceso.
const ACTIVE = new Set(['active', 'trialing', 'past_due']);

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const API_KEY = env('WHOP_API_KEY');
const HOOK_SECRET = env('WHOP_WEBHOOK_SECRET');
const PLAN_ID: Record<string, string> = { base: env('WHOP_PLAN_BASE'), pro: env('WHOP_PLAN_PRO') };
const SITE = (env('SITE_URL') || 'https://genesis-platform-pi.vercel.app').replace(/\/$/, '');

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
function newClaim() {
  const a = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(28)), (b) => a[b % a.length]).join('');
}
const pick = (o: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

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
  const titular = TITULARES.has(String(b.titular)) ? String(b.titular) : null;
  // La visita y la llegada a la oferta valen una vez por sesión (índice único): el duplicado se ignora.
  const { error } = await db.from('lp_events').insert({ landing, event, session, plan, utm, titular });
  if (error && error.code !== '23505') console.error('lp_events', error.message);
  return json({ ok: true });
}

// ---------- Checkout: crea la sesión de Whop con la landing y el código de acceso en la metadata ----------
async function checkout(url: URL) {
  const p = url.searchParams;
  const landing = LANDINGS.has(p.get('landing') ?? '') ? p.get('landing')! : null;
  const plan = PLANS.has(p.get('plan') ?? '') ? p.get('plan')! : 'base';
  const session = clean(p.get('session'), 64);
  const titular = TITULARES.has(p.get('titular') ?? '') ? p.get('titular')! : null;
  const planId = PLAN_ID[plan];
  if (!planId) return json({ error: 'falta configurar el plan' }, 503);
  const direct = `https://whop.com/checkout/${encodeURIComponent(planId)}/`;
  if (!API_KEY) return Response.redirect(direct, 302);
  const claim = newClaim();
  const metadata = { landing, titular, plan, session, claim, ...utmOf(p) };
  const redirect_url = `${SITE}/activar?c=${claim}`;
  // La API documenta dos formas del mismo pedido (plan_id y variant_id): se prueba una y después la otra.
  const bodies = [
    { mode: 'payment', plan_id: planId, metadata, redirect_url },
    { mode: 'payment', variant_id: planId, metadata, redirect_url },
  ];
  for (const body of bodies) {
    try {
      const r = await fetch('https://api.whop.com/api/v1/checkout_configurations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const c = await r.json().catch(() => ({}));
      const to = typeof c?.purchase_url === 'string' ? c.purchase_url : '';
      if (r.ok && to) return Response.redirect(to.startsWith('http') ? to : `https://${to}`, 302);
      console.error('whop checkout', r.status, JSON.stringify(c?.error ?? c).slice(0, 300));
    } catch (e) {
      console.error('whop checkout', e instanceof Error ? e.message : String(e));
    }
  }
  return Response.redirect(direct, 302);
}

// ---------- Acceso al campus ----------
async function profileByEmail(email: string) {
  const { data } = await db.from('profiles').select('id, modules_restricted, active').ilike('email', email).maybeSingle();
  return data as { id: string; modules_restricted: boolean; active: boolean } | null;
}
/** Suma los módulos del low ticket a una cuenta restringida. A una cuenta sin restricción (alumno completo) no la toca. */
async function grantModules(profile: { id: string; modules_restricted: boolean }) {
  if (!profile.modules_restricted) return;
  const rows = LOW_TICKET_MODULES.map((module_id) => ({ user_id: profile.id, module_id }));
  const { error } = await db.from('member_module_access').upsert(rows, { onConflict: 'user_id,module_id', ignoreDuplicates: true });
  if (error) console.error('grant', error.message);
}
/**
 * Plan y estado de una cuenta restringida según sus compras de Whop que siguen activas:
 * alguna del plan completo → 'pro'; alguna otra → 'base'. Si la cuenta la creó la compra y no le queda
 * ninguna activa, se desactiva. A un alumno completo (sin restricción) no se le toca nada.
 */
async function syncPlan(profileId: string) {
  const { data: p } = await db.from('profiles').select('modules_restricted, role').eq('id', profileId).maybeSingle();
  if (!p || !p.modules_restricted || p.role === 'superadmin') return;
  const { data: rows } = await db.from('whop_access').select('plan, status, created_user').eq('profile_id', profileId);
  const live = (rows ?? []).filter((r) => r.status !== 'baja');
  const createdByWhop = (rows ?? []).some((r) => r.created_user);
  const plan = live.some((r) => r.plan === 'pro') ? 'pro' : live.length || createdByWhop ? 'base' : null;
  const update: Record<string, unknown> = { plan };
  if (createdByWhop) update.active = live.length > 0;
  const { error } = await db.from('profiles').update(update).eq('id', profileId);
  if (error) console.error('syncPlan', error.message);
}

async function activarEstado(url: URL) {
  const c = clean(url.searchParams.get('c'), 80);
  if (c.length < 16) return json({ status: 'invalido' });
  const { data } = await db.from('whop_access').select('status, email').eq('claim', c).maybeSingle();
  // Whop puede tardar unos segundos en avisar el pago: mientras tanto, pendiente.
  if (!data) return json({ status: 'pendiente' });
  if (data.status === 'baja') return json({ status: 'baja' });
  if (data.status === 'activado') return json({ status: 'usado', email: data.email });
  if (data.email && (await profileByEmail(data.email))) return json({ status: 'existe', email: data.email });
  return json({ status: 'listo', email: data.email });
}

async function activar(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const c = clean(b.c, 80);
  const fullName = String(b.full_name ?? '').trim().slice(0, 120);
  const password = String(b.password ?? '');
  const { data: row } = await db.from('whop_access').select('*').eq('claim', c).maybeSingle();
  if (!row) return json({ error: 'Todavía no nos llegó tu pago. Esperá unos segundos y probá de nuevo.' }, 404);
  if (row.status !== 'pagado') return json({ error: 'Este acceso ya se activó. Entrá con tu mail y tu contraseña.' }, 409);
  const email = String(row.email || b.email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Escribí un mail válido' }, 400);

  const now = new Date().toISOString();
  const existing = await profileByEmail(email);
  if (existing) {
    await grantModules(existing);
    await db.from('whop_access').update({ status: 'activado', email, profile_id: existing.id, activated_at: now }).eq('claim', c);
    await syncPlan(existing.id);
    return json({ ok: true, existing: true, email });
  }
  if (password.length < 8) return json({ error: 'La contraseña tiene que tener al menos 8 caracteres' }, 400);
  if (!fullName) return json({ error: 'Escribí tu nombre' }, 400);

  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error || !data.user) {
    console.error('activar createUser', error?.message);
    return json({ error: 'No pudimos crear tu cuenta. Escribinos y te la activamos.' }, 500);
  }
  const id = data.user.id;
  await db.from('profiles').update({ full_name: fullName, role: 'member', active: true, modules_restricted: true, must_change_password: false, plan: row.plan === 'pro' ? 'pro' : 'base' }).eq('id', id);
  await grantModules({ id, modules_restricted: true });
  await db.from('whop_access').update({ status: 'activado', email, profile_id: id, created_user: true, activated_at: now }).eq('claim', c);
  await syncPlan(id);
  return json({ ok: true, email });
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

function planOf(meta: Record<string, unknown>, planId: string) {
  if (PLANS.has(String(meta.plan))) return String(meta.plan);
  if (planId && planId === PLAN_ID.pro) return 'pro';
  if (planId && planId === PLAN_ID.base) return 'base';
  return null;
}

async function pago(e: Record<string, unknown>) {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const meta = (d.metadata ?? {}) as Record<string, unknown>;
  const landing = LANDINGS.has(String(meta.landing)) ? String(meta.landing) : null;
  const planId = String(d.variant_id ?? d.plan_id ?? pick(d, 'plan', 'id') ?? '');
  const plan = planOf(meta, planId);
  // Whop manda el total como { amount: "49.00", currency: "usd" }.
  const amount = Number(pick(d, 'total', 'amount') ?? (typeof d.total !== 'object' ? d.total : undefined) ?? d.subtotal ?? NaN);
  const email = (str(d.customer_email) ?? str(pick(d, 'user', 'email')) ?? '').toLowerCase().slice(0, 200) || null;
  const paymentId = String(d.id ?? e.id ?? crypto.randomUUID());
  const membershipId = str(d.membership_id) ?? str(pick(d, 'membership', 'id'));
  const { error } = await db.from('lp_sales').upsert({
    whop_id: paymentId,
    landing,
    titular: TITULARES.has(String(meta.titular)) ? String(meta.titular) : null,
    session: meta.session ? clean(meta.session, 64) : null,
    plan,
    amount: Number.isFinite(amount) ? amount : null,
    currency: String(d.currency ?? pick(d, 'total', 'currency') ?? 'usd').toUpperCase().slice(0, 8),
    email,
    utm: utmOf(meta),
    raw: e,
  }, { onConflict: 'whop_id', ignoreDuplicates: true });
  if (error) {
    console.error('lp_sales', error.message);
    return json({ error: 'no se pudo guardar' }, 500);
  }

  // Renovación de una suscripción que ya tiene acceso: solo se reactiva si estaba de baja.
  const now = new Date().toISOString();
  if (membershipId) {
    const { data: prev } = await db.from('whop_access').select('claim, status, profile_id, created_user')
      .eq('membership_id', membershipId).limit(1).maybeSingle();
    if (prev) {
      const status = prev.status === 'baja' ? (prev.profile_id ? 'activado' : 'pagado') : prev.status;
      await db.from('whop_access').update({ paid_at: now, status }).eq('claim', prev.claim);
      if (prev.profile_id) await syncPlan(prev.profile_id);
      return json({ ok: true });
    }
  }

  // Compra nueva. Sin código (link directo o tienda de Whop) se arma uno igual, para el alta a mano desde el admin.
  const claim = typeof meta.claim === 'string' && meta.claim.length >= 16 ? clean(meta.claim, 80) : `whop_${clean(paymentId, 60)}`;
  const row: Record<string, unknown> = {
    claim, paid_at: now, status: 'pagado', email, whop_user_id: str(pick(d, 'user', 'id')), membership_id: membershipId,
    payment_id: paymentId, plan, landing,
  };
  // Si ya tiene cuenta en el campus con ese mail, el acceso queda activo sin que haga nada.
  const existing = email ? await profileByEmail(email) : null;
  if (existing) {
    await grantModules(existing);
    Object.assign(row, { status: 'activado', profile_id: existing.id, activated_at: now });
  }
  const { error: accErr } = await db.from('whop_access').upsert(row, { onConflict: 'claim', ignoreDuplicates: true });
  if (accErr) console.error('whop_access', accErr.message);
  if (existing) await syncPlan(existing.id);
  return json({ ok: true });
}

/** membership.updated (y activated): con la membresía vencida o cancelada se desactiva la cuenta creada por la compra. */
async function membresia(e: Record<string, unknown>) {
  const d = (e.data ?? {}) as Record<string, unknown>;
  const id = str(d.id);
  const status = String(d.status ?? '');
  if (!id || !status) return json({ ok: true, ignored: 'sin estado' });
  const on = ACTIVE.has(status);
  const { data: rows } = await db.from('whop_access').select('claim, status, profile_id, created_user').eq('membership_id', id);
  for (const r of rows ?? []) {
    if (!on && r.status !== 'baja') await db.from('whop_access').update({ status: 'baja' }).eq('claim', r.claim);
    else if (on && r.status === 'baja') await db.from('whop_access').update({ status: r.profile_id ? 'activado' : 'pagado' }).eq('claim', r.claim);
    else continue;
    if (r.profile_id) await syncPlan(r.profile_id);
  }
  return json({ ok: true });
}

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
  if (type === 'payment.succeeded') return await pago(e);
  if (type.startsWith('membership.')) return await membresia(e);
  return json({ ok: true, ignored: type });
}

// ---------- Descarga de la app de escritorio ----------
// Los instaladores viven en un bucket público (la app instalada los necesita para actualizarse sola), así que
// lo que cuida el acceso es el login adentro de la app. Acá el link sale con la sesión del comprador, vence y
// queda registrado en app_downloads.
const APP_BASE = (env('APP_DOWNLOAD_BASE') || 'https://pub-7a7810ebbb354b3a8896407dc25f3bd8.r2.dev').replace(/\/$/, '');
const APP_CANAL = env('APP_CANAL') === 'prueba' ? 'prueba' : 'alumnos';
const LINK_MIN = 10;
const LINK_USOS = 5;
const LINKS_POR_DIA = 20;

type Instalador = { version: string; file: string; size: number | null };
/** Lee latest.yml / latest-mac.yml del canal: versión, archivo que se baja (.exe o .dmg) y su peso. */
async function instalador(canal: string, os: string): Promise<Instalador | null> {
  try {
    const r = await fetch(`${APP_BASE}/${canal}/${os === 'mac' ? 'latest-mac.yml' : 'latest.yml'}?x=${Date.now()}`);
    if (!r.ok) return null;
    const yml = await r.text();
    const version = /^version:\s*(.+)$/m.exec(yml)?.[1].trim();
    const files = [...yml.matchAll(/-\s*url:\s*(\S+)[\s\S]*?size:\s*(\d+)/g)].map((m) => ({ file: m[1], size: Number(m[2]) }));
    const f = os === 'mac' ? files.find((x) => x.file.endsWith('.dmg')) : files.find((x) => x.file.endsWith('.exe'));
    const file = f?.file ?? (os === 'mac' ? null : /^path:\s*(.+)$/m.exec(yml)?.[1].trim());
    if (!version || !file || !/^[\w.\-]+$/.test(file)) return null;
    return { version, file, size: f?.size ?? null };
  } catch {
    return null;
  }
}
/** El usuario del campus que hace el pedido (por su sesión), solo si su cuenta está activa. */
async function usuario(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: p } = await db.from('profiles').select('id, active, role').eq('id', data.user.id).maybeSingle();
  return p && p.active ? (p as { id: string; active: boolean; role: string | null }) : null;
}
/** El canal de prueba solo lo puede pedir un superadmin (para ver la página antes de publicar la de alumnos). */
const canalDe = (pedido: unknown, u: { role: string | null }) => (pedido === 'prueba' && u.role === 'superadmin' ? 'prueba' : APP_CANAL);

async function descargaInfo(req: Request, url: URL) {
  const u = await usuario(req);
  if (!u) return json({ error: 'sin sesión' }, 401);
  const canal = canalDe(url.searchParams.get('canal'), u);
  const [win, mac] = await Promise.all([instalador(canal, 'win'), instalador(canal, 'mac')]);
  const ver = (i: Instalador | null) => (i ? { version: i.version, size: i.size } : null);
  return json({ win: ver(win), mac: ver(mac), minutos: LINK_MIN });
}

async function descargaLink(req: Request) {
  const u = await usuario(req);
  if (!u) return json({ error: 'sin sesión' }, 401);
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const os = b.os === 'mac' ? 'mac' : b.os === 'win' ? 'win' : null;
  if (!os) return json({ error: 'datos inválidos' }, 400);
  const canal = canalDe(b.canal, u);
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db.from('app_downloads').select('id', { count: 'exact', head: true }).eq('user_id', u.id).gte('created_at', desde);
  if ((count ?? 0) >= LINKS_POR_DIA) return json({ error: 'Pediste muchos links hoy. Probá de nuevo mañana o escribinos.' }, 429);
  const i = await instalador(canal, os);
  if (!i) return json({ error: 'no publicada' }, 404);
  const token = newClaim() + newClaim();
  const { error } = await db.from('app_downloads').insert({
    user_id: u.id, os, canal, version: i.version, file: i.file, token,
    expires_at: new Date(Date.now() + LINK_MIN * 60 * 1000).toISOString(),
  });
  if (error) {
    console.error('app_downloads', error.message);
    return json({ error: 'No pudimos armar tu link' }, 500);
  }
  return json({ url: `${SITE}/api/lp/bajar?t=${token}`, version: i.version, minutos: LINK_MIN });
}

async function bajar(url: URL) {
  const vencido = Response.redirect(`${SITE}/descargar?vencido=1`, 302);
  const t = clean(url.searchParams.get('t'), 80);
  if (t.length < 40) return vencido;
  const { data: row } = await db.from('app_downloads').select('id, canal, file, expires_at, uses').eq('token', t).maybeSingle();
  if (!row || new Date(row.expires_at).getTime() < Date.now() || row.uses >= LINK_USOS) return vencido;
  await db.from('app_downloads').update({ uses: row.uses + 1, last_used_at: new Date().toISOString() }).eq('id', row.id);
  return Response.redirect(`${APP_BASE}/${row.canal}/${row.file}`, 302);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.split('/').filter(Boolean).pop();
  try {
    if (route === 'evento' && req.method === 'POST') return await evento(req);
    if (route === 'checkout' && req.method === 'GET') return await checkout(url);
    if (route === 'activar' && req.method === 'GET') return await activarEstado(url);
    if (route === 'activar' && req.method === 'POST') return await activar(req);
    if (route === 'whop' && req.method === 'POST') return await whop(req);
    if (route === 'descarga' && req.method === 'GET') return await descargaInfo(req, url);
    if (route === 'descarga' && req.method === 'POST') return await descargaLink(req);
    if (route === 'bajar' && req.method === 'GET') return await bajar(url);
    return json({ error: 'no existe' }, 404);
  } catch (e) {
    console.error('lp', e instanceof Error ? e.message : String(e));
    return json({ error: 'error interno' }, 500);
  }
});
