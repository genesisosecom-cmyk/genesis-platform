// Edge Function: landings del low ticket (Fast Roadmap + Test Builder), su cobro por Whop y el acceso al campus.
//
//   POST /lp/evento     { landing, event, session, plan?, utm?, titular? }   → registra visita, llegada a la oferta o clic
//   GET  /lp/checkout?landing=&plan=&session=&utm_source=…         → crea el checkout en Whop con la landing y un
//                                                                     código de acceso (claim) en la metadata, lo deja
//                                                                     en una cookie y redirige al pago. Whop devuelve
//                                                                     al comprador a /activar?c=<claim>&payment_id=…
//   POST /lp/pago       { claim, landing, titular, plan, session, ic, utm }  → en las landings con el pago adentro, alguien
//                                                                     empezó a pagar: guarda de qué anuncio vino y
//                                                                     avisa a Meta. El acceso no pasa por acá
//   GET  /lp/activar?c=&p=                                          → estado de la compra: pendiente, listo, usado, baja.
//                                                                     c: uno o varios códigos; p: id del pago de Whop
//   POST /lp/activar    { c, full_name, password, email? }          → crea la cuenta del campus con acceso al low ticket
//   POST /lp/activar    { c, sumar: true } (con sesión)             → suma la compra a la cuenta con la que entró
//   GET  /lp/ayuda                                                  → qué formas de recuperar el acceso están prendidas
//   POST /lp/recuperar  { email, para? }                            → manda el link para activar la compra (para: 'compra')
//                                                                     o para cambiar la contraseña. Apagado sin mails
//   POST /lp/reenviar   { c } o con la sesión                       → vuelve a mandar el mail para seguir en la computadora
//   GET  /lp/mejorar    (con la sesión del campus)                  → cómo se pasa esta cuenta del plan de USD 49 al de 78:
//                                                                     pagando la diferencia o con un checkout nuevo
//   POST /lp/mejorar    (con la sesión del campus)                  → cobra la diferencia y cambia el plan en Whop, sobre
//                                                                     la misma suscripción
//   POST /lp/whop                                                   → webhook de Whop. Todo evento queda en whop_eventos;
//                                                                     los pagos dan acceso, las membresías lo sacan o lo
//                                                                     devuelven. El reembolso total y el contracargo
//                                                                     perdido también terminan el acceso; el parcial y
//                                                                     el contracargo abierto solo quedan anotados
//   POST /lp/interno    { accion } (header x-lp-clave)              → estado de la conexión con Whop, y repaso: busca
//                                                                     pagos, reembolsos y bajas que el webhook no avisó,
//                                                                     y accesos con el período vencido. Lo llama el cron
//   GET  /lp/descarga   (con la sesión del campus)                  → qué versión de la app hay para Windows y Mac
//   POST /lp/descarga   { os } (con la sesión del campus)           → link de descarga propio de ese usuario, 10 minutos
//   GET  /lp/bajar?t=                                               → canjea el link y redirige al instalador
//
// Pública (desplegar con --no-verify-jwt). Secrets:
//   WHOP_API_KEY          clave de la API de Whop (crear checkouts y revisar pagos). Sin ella el checkout igual
//                         funciona, con el link directo del plan, pero sin landing ni código de acceso.
//   WHOP_WEBHOOK_SECRET   secreto del webhook de Whop.
//   WHOP_PLAN_BASE        id del plan de USD 49 (plan_…).
//   WHOP_PLAN_PRO         id del plan de USD 78 (plan_…).
//   WHOP_PRODUCTOS        (opcional) ids de producto de Whop del low ticket, separados por coma.
//   SITE_URL              (opcional) dominio del campus cuando el pedido no dice de cuál viene (webhook, mails); por
//                         defecto https://genesis-platform-pi.vercel.app. Los dominios válidos están en SITIOS.
//   SITE_MAIL             (opcional) dirección que llevan los links de los mails; por defecto https://app.genesisecom.com
//   META_CAPI_TOKEN       (opcional) token de la API de conversiones de Meta: avisa las compras al píxel. Ver meta.ts.
//   APP_DOWNLOAD_BASE     (opcional) dirección pública del bucket con los instaladores de la app.
//   APP_CANAL             (opcional) carpeta del bucket que se ofrece: "alumnos" (por defecto) o "prueba".
// Las claves nunca salen de acá: no van en las respuestas, ni en los errores, ni en los logs.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { configurar, correosPrendidos, enviar, remitente, type TipoCorreo } from './correos.ts';
import { avisarCheckout, avisarCompra, hayToken, navegadorDe, pixel, type Navegador } from './meta.ts';

// checkout-completa y checkout-corta llevan el pago adentro (public/lp/pago.js).
const LANDINGS = new Set(['digital', 'producto', 'vsl', 'vsl2', 'vsl3', 'checkout-completa', 'checkout-corta']);
const EVENTS = new Set(['visita', 'oferta', 'click', 'fijo']);
const PLANS = new Set(['base', 'pro']);
const TITULARES = new Set(['t1', 't2', 't3']);
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'];
// Módulos del low ticket: Fast Roadmap. Día cero es solo de la mentoría.
const LOW_TICKET_MODULES = ['4df41864-48a3-4b56-b893-fd28bff3a7d6'];
// Estados de la membresía de Whop que dan acceso. 'completed' es una compra única: conserva el acceso.
const ACTIVE = new Set(['active', 'trialing', 'past_due', 'completed']);
// Los que lo sacan. Cualquier otro estado (unresolved, drafted…) se guarda y no cambia nada.
const ENDED = new Set(['canceled', 'expired']);
// Cómo llama Whop al cobro de la diferencia cuando una suscripción cambia de plan.
const CAMBIO_DE_PLAN = 'variant_change';
// Los dos planes se cobran cada 4 semanas.
const DIAS_PERIODO = 28;

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const API_KEY = env('WHOP_API_KEY');
const HOOK_SECRET = env('WHOP_WEBHOOK_SECRET');
const PLAN_ID: Record<string, string> = { base: env('WHOP_PLAN_BASE'), pro: env('WHOP_PLAN_PRO') };
const PRODUCTOS = new Set((env('WHOP_PRODUCTOS') || 'prod_bNpPCb5oNq7iK').split(',').map((x) => x.trim()).filter(Boolean));
const WHOP = env('WHOP_API_URL') || 'https://api.whop.com/api/v1';
const SITE = (env('SITE_URL') || 'https://genesis-platform-pi.vercel.app').replace(/\/$/, '');
// El campus vive en más de una dirección. Cada comprador vuelve a la misma en la que empezó: ahí quedaron la cookie de
// su compra y su sesión. Solo se aceptan estas, así nadie puede armar un link que lo mande a otro sitio.
const SITIOS = new Set([SITE, 'https://genesis-platform-pi.vercel.app', 'https://app.genesisecom.com']);
// Los mails se abren en otro aparato, así que no importa dónde compró: van siempre a la dirección corta. El link lleva
// el código de la compra, no depende de la cookie.
const SITE_MAIL = (env('SITE_MAIL') || 'https://app.genesisecom.com').replace(/\/$/, '');
const linkCompra = (claim: string) => `${SITE_MAIL}/activar?c=${claim}`;
/** De qué dirección del campus viene el pedido: `desde` lo agrega vercel.json; si no está, el origen que manda el navegador. */
function sitioDe(req: Request) {
  const origen = (v: string | null) => {
    try {
      return v ? new URL(v).origin : '';
    } catch {
      return '';
    }
  };
  const desde = new URL(req.url).searchParams.getAll('desde').map((h) => origen(`https://${h}`));
  return [...desde, origen(req.headers.get('origin')), origen(req.headers.get('referer'))].find((o) => SITIOS.has(o)) ?? SITE;
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

// Los ajustes que no son secretos viven en private.lp_config y se releen cada minuto: así se prenden o apagan los mails
// sin volver a publicar. Si la lectura falla, quedan los últimos.
let ajustesHasta = 0;
let ajustes: Record<string, string> = {};
async function cargarAjustes() {
  if (ajustesHasta > Date.now()) return;
  ajustesHasta = Date.now() + 60_000;
  const { data, error } = await db.rpc('lp_config');
  if (!error && data && typeof data === 'object') configurar((ajustes = data as Record<string, string>));
  else {
    ajustesHasta = 0;
    console.error('lp_config', error?.message);
  }
}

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
/** Whop manda los montos como { amount: "49.00", currency } en la API actual y como número en la anterior. */
const monto = (v: unknown): number | null => {
  const n = Number(v && typeof v === 'object' ? (v as Record<string, unknown>).amount : v ?? NaN);
  return Number.isFinite(n) ? n : null;
};
const fecha = (v: unknown): string | null => {
  const t = typeof v === 'number' ? v * (v < 1e12 ? 1000 : 1) : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
type Obj = Record<string, unknown>;

/** Lectura de la API de Whop. null si no hay clave, si no hay permiso o si Whop no contesta a tiempo. */
async function leerWhop(path: string, ms = 5000): Promise<{ status: number; data: Obj | null }> {
  if (!API_KEY) return { status: 0, data: null };
  try {
    const r = await fetch(`${WHOP}${path}`, { headers: { Authorization: `Bearer ${API_KEY}` }, signal: AbortSignal.timeout(ms) });
    return { status: r.status, data: r.ok ? ((await r.json()) as Obj) : null };
  } catch {
    return { status: 0, data: null };
  }
}

/** Deja una tarea corriendo después de responder (los mails no demoran al comprador ni al webhook). */
function despues(tarea: Promise<unknown>) {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  const segura = tarea.catch((e) => console.error('despues', e instanceof Error ? e.message : String(e)));
  if (rt) rt.waitUntil(segura);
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
  const titular = TITULARES.has(String(b.titular)) ? String(b.titular) : null;
  // La visita y la llegada a la oferta valen una vez por sesión (índice único): el duplicado se ignora.
  const { error } = await db.from('lp_events').insert({ landing, event, session, plan, utm, titular });
  if (error && error.code !== '23505') console.error('lp_events', error.message);
  return json({ ok: true });
}

// ---------- Checkout: crea la sesión de Whop con la landing y el código de acceso en la metadata ----------
// El código también queda en una cookie del navegador: si la persona cierra la pestaña después de pagar, /activar
// lo encuentra solo. Guarda los últimos 5, porque se puede tocar "comprar" más de una vez antes de pagar.
const COOKIE = 'gz_compra';
const claimsDe = (v: unknown) => [...new Set(String(v ?? '').split(/[.,]/).filter((x) => /^[\w-]{16,80}$/.test(x)))].slice(0, 5);
const cookieDe = (req: Request) => claimsDe(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.get('cookie') ?? '')?.[1]);
const ir = (to: string, extra: Record<string, string> = {}) => new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', ...extra } });

async function checkout(req: Request, url: URL) {
  const p = url.searchParams;
  const landing = LANDINGS.has(p.get('landing') ?? '') ? p.get('landing')! : null;
  const plan = PLANS.has(p.get('plan') ?? '') ? p.get('plan')! : 'base';
  const session = clean(p.get('session'), 64);
  const titular = TITULARES.has(p.get('titular') ?? '') ? p.get('titular')! : null;
  const planId = PLAN_ID[plan];
  if (!planId) return json({ error: 'falta configurar el plan' }, 503);
  const direct = `https://whop.com/checkout/${encodeURIComponent(planId)}/`;
  const navegador = hayToken() ? navegadorDe(req, p, `${sitioDe(req)}${landing ? `/lp/${landing}` : '/'}`) : null;
  // La landing agrega `ic` al tocar pagar. El píxel avisa lo mismo desde el navegador con ese id y Meta cuenta uno solo:
  // así el checkout iniciado llega aunque el celular cambie de página antes de que el píxel termine.
  const ic = clean(p.get('ic'), 100);
  if (ic.length >= 8 && navegador?.ua) {
    despues((async () => {
      const id = await pixel(SITE_MAIL);
      const r = id ? await avisarCheckout(id, { evento: ic, plan, nav: navegador }) : { ok: true, detalle: '' };
      if (!r.ok) console.error('meta checkout', r.detalle);
    })());
  }
  if (!API_KEY) return ir(direct);
  const claim = newClaim();
  // Un alumno que se pasa de plan desde el campus: la compra va a su cuenta aunque pague con otro mail.
  const cuenta = (await cuentaDeFirma(p.get('cuenta'))) ? p.get('cuenta') : null;
  const metadata = { landing, titular, plan, session, claim, ...(cuenta ? { cuenta } : {}), ...utmOf(p) };
  const redirect_url = `${sitioDe(req)}/activar?c=${claim}`;
  const cookie = `${COOKIE}=${[claim, ...cookieDe(req)].slice(0, 5).join('.')}; Path=/; Max-Age=${60 * 86400}; Secure; SameSite=Lax`;
  // La API documenta dos formas del mismo pedido (plan_id y variant_id): se prueba una y después la otra.
  const bodies = [
    { mode: 'payment', plan_id: planId, metadata, redirect_url },
    { mode: 'payment', variant_id: planId, metadata, redirect_url },
  ];
  for (const body of bodies) {
    try {
      const r = await fetch(`${WHOP}/checkout_configurations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      });
      const c = await r.json().catch(() => ({}));
      const to = typeof c?.purchase_url === 'string' ? c.purchase_url : '';
      if (r.ok && to) {
        despues((async () => {
          const { error } = await db.from('lp_checkouts').insert({
            claim, landing, titular, plan, session: session || null, utm: utmOf(p),
            navegador,
          });
          if (error) console.error('lp_checkouts', error.message);
        })());
        return ir(to.startsWith('http') ? to : `https://${to}`, { 'Set-Cookie': cookie });
      }
      console.error('whop checkout', r.status, JSON.stringify(c?.error ?? c).slice(0, 300));
    } catch (e) {
      console.error('whop checkout', e instanceof Error ? e.message : String(e));
    }
  }
  return ir(direct);
}

/**
 * Las landings con el pago adentro crean la sesión de Whop desde el navegador, con la misma metadata que arma checkout().
 * Cuando la persona toca el formulario avisan acá: se guarda el pago empezado y el navegador, para que la compra le
 * llegue a Meta con el anuncio del que vino. Un claim ya guardado no se pisa.
 */
async function pagoEmpezado(req: Request) {
  let b: Obj;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const claim = claimsDe(b.claim)[0] ?? '', landing = String(b.landing ?? ''), plan = String(b.plan ?? ''), session = clean(b.session, 64);
  if (claim.length < 20 || !LANDINGS.has(landing) || !PLANS.has(plan) || session.length < 8) return json({ error: 'datos inválidos' }, 400);
  const utm = utmOf((b.utm as Record<string, unknown>) ?? {});
  const navegador = hayToken() ? navegadorDe(req, new URLSearchParams(utm), `${sitioDe(req)}/lp/${landing}`) : null;
  const { error } = await db.from('lp_checkouts').insert({
    claim, landing, titular: TITULARES.has(String(b.titular)) ? String(b.titular) : null, plan, session, utm, navegador,
  });
  if (error?.code === '23505') return json({ ok: true });
  if (error) throw new Error(`lp_checkouts: ${error.message}`);
  // Si el aviso del pago llegó antes que este, la compra quedó sin navegador: vuelve a la cola del repaso.
  await db.from('lp_meta_compras').update({ estado: 'error' }).eq('claim', claim).eq('estado', 'vencido').eq('detalle', 'sin datos del navegador');
  const ic = clean(b.ic, 100);
  if (ic.length >= 8 && navegador?.ua) {
    despues((async () => {
      const id = await pixel(SITE_MAIL);
      const r = id ? await avisarCheckout(id, { evento: ic, plan, nav: navegador }) : { ok: true, detalle: '' };
      if (!r.ok) console.error('meta checkout', r.detalle);
    })());
  }
  return json({ ok: true });
}

// ---------- De qué cuenta del campus es un checkout ----------
// El link de pago se abre en el navegador, donde no está la sesión de la app: lleva la cuenta firmada. La firma viaja en
// la metadata del pago y se vuelve a revisar al cobrarlo, así nadie puede sumarle una compra a una cuenta ajena.
const FIRMA_DIAS = 7;
async function firmaDe(texto: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`cuenta|${env('SUPABASE_SERVICE_ROLE_KEY')}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(texto)));
  return Array.from(h.slice(0, 20), (x) => x.toString(16).padStart(2, '0')).join('');
}
async function firmarCuenta(id: string) {
  const base = `${id}.${Math.floor(Date.now() / 1000) + FIRMA_DIAS * 86400}`;
  return `${base}.${await firmaDe(base)}`;
}
/** El id de la cuenta si la firma es buena. Al cobrar no importa que haya vencido: el pago pudo empezar antes. */
async function cuentaDeFirma(v: unknown, venceImporta = true): Promise<string | null> {
  const m = /^([0-9a-f-]{36})\.(\d{10})\.([0-9a-f]{40})$/.exec(String(v ?? ''));
  if (!m || (venceImporta && Number(m[2]) * 1000 < Date.now())) return null;
  return (await firmaDe(`${m[1]}.${m[2]}`)) === m[3] ? m[1] : null;
}

// ---------- Acceso al campus ----------
type Perfil = { id: string; email: string; modules_restricted: boolean; active: boolean; role: string | null; plan: string | null };
type Acceso = {
  claim: string; created_at: string; paid_at: string | null; status: string; email: string | null; membership_id: string | null;
  plan: string | null; profile_id: string | null; created_user: boolean; cancel_at_period_end: boolean | null;
};

async function perfilPorMail(email: string | null) {
  if (!email) return null;
  const { data, error } = await db.rpc('lp_perfil_por_mail', { p_email: email });
  if (error) throw new Error(`perfil: ${error.message}`);
  return ((data ?? []) as Perfil[])[0] ?? null;
}
/** Suma los módulos del low ticket a una cuenta restringida. A una cuenta sin restricción (alumno completo) no la toca. */
async function grantModules(id: string) {
  const rows = LOW_TICKET_MODULES.map((module_id) => ({ user_id: id, module_id }));
  const { error } = await db.from('member_module_access').upsert(rows, { onConflict: 'user_id,module_id', ignoreDuplicates: true });
  if (error) throw new Error(`módulos: ${error.message}`);
}
/** ¿Es alumno de la mentoría? Su acceso no depende de Whop, aunque haya entrado comprando el low ticket. */
async function enMentoria(id: string) {
  const { count, error } = await db.from('clients').select('id', { count: 'exact', head: true }).eq('profile_id', id).eq('status', 'activo').in('program', ['Genesis Lite', 'Genesis OS']);
  if (error) throw new Error(`mentoría: ${error.message}`);
  return Boolean(count);
}
/** Los módulos que sumó una compra se van cuando no queda ninguna compra viva, y vuelven con la siguiente. */
async function modulosDeCompra(id: string, rows: { claim: string; modulos: string[] | null; activated_at: string | null }[], viva: boolean) {
  const sumados = [...new Set(rows.flatMap((r) => r.modulos ?? []))];
  if (!sumados.length) return;
  if (viva) {
    const { error } = await db.from('member_module_access').upsert(sumados.map((module_id) => ({ user_id: id, module_id })), { onConflict: 'user_id,module_id', ignoreDuplicates: true });
    if (error) throw new Error(`módulos: ${error.message}`);
    return;
  }
  const { error } = await db.from('member_module_access').delete().eq('user_id', id).in('module_id', sumados);
  if (error) throw new Error(`módulos: ${error.message}`);
}
/**
 * Plan y estado de una cuenta según sus compras de Whop que siguen activas.
 * - Cuenta que maneja la compra (created_user): el plan es el mayor de sus compras activas, y sin ninguna se desactiva.
 *   Si después entró a la mentoría, deja de depender de la compra.
 * - Cuenta que ya existía: la compra puede subirle el plan si tenía uno, nunca bajarlo de lo que tenía ni ponerle uno.
 *   Las cuentas de la mentoría no tienen plan (todo abierto): ponerles 'base' les cerraría herramientas. Cuando la
 *   compra termina, vuelve a lo que tenía antes.
 */
async function syncPlan(profileId: string) {
  const { data: p } = await db.from('profiles').select('modules_restricted, role, plan').eq('id', profileId).maybeSingle();
  if (!p || p.role === 'superadmin') return;
  const { data, error: e1 } = await db.from('whop_access').select('claim, plan, status, created_user, modulos, activated_at, previo').eq('profile_id', profileId);
  if (e1) throw new Error(`accesos: ${e1.message}`);
  const rows = data ?? [];
  const live = rows.filter((r) => r.status !== 'baja');
  const pro = live.some((r) => r.plan === 'pro');
  const update: Record<string, unknown> = {};
  if (!p.modules_restricted) return;
  if (rows.some((r) => r.created_user)) {
    if (await enMentoria(profileId)) Object.assign(update, { plan: null });
    else Object.assign(update, { plan: pro ? 'pro' : 'base', active: live.length > 0 });
  } else {
    await modulosDeCompra(profileId, rows, live.length > 0);
    if (p.plan === 'base' && pro) update.plan = 'pro';
    else if (p.plan === 'pro' && !pro && rows.some((r) => (r.previo as { plan?: string } | null)?.plan === 'base')) update.plan = 'base';
  }
  if (!Object.keys(update).length) return;
  const { error } = await db.from('profiles').update(update).eq('id', profileId);
  if (error) throw new Error(`plan: ${error.message}`);
}

/** Suma una compra pagada a una cuenta que ya existe. */
async function sumarA(perfil: Perfil, claim: string) {
  const cambio: Record<string, unknown> = { status: 'activado', profile_id: perfil.id, activated_at: new Date().toISOString() };
  if (perfil.role !== 'superadmin') {
    if (!perfil.active) {
      const { count } = await db.from('whop_access').select('claim', { count: 'exact', head: true }).eq('profile_id', perfil.id).eq('created_user', true);
      if (!count) {
        // Cuenta vieja apagada: pagó el low ticket, así que vuelve con el low ticket y nada más. Queda anotado lo que tenía.
        const { data: mods } = await db.from('member_module_access').select('module_id').eq('user_id', perfil.id);
        cambio.previo = { active: false, modules_restricted: perfil.modules_restricted, plan: perfil.plan, modules: (mods ?? []).map((m) => m.module_id) };
        cambio.created_user = true;
        const { error } = await db.from('member_module_access').delete().eq('user_id', perfil.id);
        if (error) throw new Error(`módulos previos: ${error.message}`);
        const { error: e2 } = await db.from('profiles').update({ modules_restricted: true, active: true }).eq('id', perfil.id);
        if (e2) throw new Error(`reactivar: ${e2.message}`);
        perfil = { ...perfil, modules_restricted: true, active: true };
      }
    }
    if (!cambio.created_user && perfil.modules_restricted) {
      // Cuenta que ya existía: se anota qué le sumó la compra, para sacarlo si termina, y el plan que tenía.
      const { data: tiene } = await db.from('member_module_access').select('module_id').eq('user_id', perfil.id);
      const nuevos = LOW_TICKET_MODULES.filter((m) => !(tiene ?? []).some((t) => t.module_id === m));
      const { data: otras } = await db.from('whop_access').select('previo').eq('profile_id', perfil.id).not('previo', 'is', null).limit(1);
      cambio.modulos = nuevos;
      cambio.previo = otras?.[0]?.previo ?? { active: true, modules_restricted: true, plan: perfil.plan };
    }
    if (perfil.modules_restricted) await grantModules(perfil.id);
  }
  const { error } = await db.from('whop_access').update(cambio).eq('claim', claim).eq('status', 'pagado');
  if (error) throw new Error(`acceso: ${error.message}`);
  await syncPlan(perfil.id);
}

const CAMPOS = 'claim, created_at, paid_at, status, email, membership_id, plan, profile_id, created_user, cancel_at_period_end';
const PAGO_ID = /^pay_\w{8,40}$/;

/** Estado de una compra para /activar. Con varios códigos (cookie) gana el que todavía falta activar. */
async function activarEstado(url: URL) {
  const claims = claimsDe(url.searchParams.get('c'));
  const pago = PAGO_ID.test(url.searchParams.get('p') ?? '') ? url.searchParams.get('p')! : null;
  if (!claims.length && !pago) return json({ status: 'invalido' });

  const buscar = async () => {
    const out: { row: Acceso; porCodigo: boolean }[] = [];
    if (pago) {
      const { data } = await db.from('whop_access').select(CAMPOS).eq('payment_id', pago).limit(1);
      for (const row of (data ?? []) as Acceso[]) out.push({ row, porCodigo: claims.includes(row.claim) });
    }
    if (claims.length) {
      const { data } = await db.from('whop_access').select(CAMPOS).in('claim', claims);
      for (const row of (data ?? []) as Acceso[]) if (!out.some((x) => x.row.claim === row.claim)) out.push({ row, porCodigo: true });
    }
    return out;
  };
  let filas = await buscar();
  // El aviso de Whop no llegó: se le pregunta a Whop por el pago con el que volvió el comprador.
  if (pago && !filas.length && url.searchParams.get('v') === '1' && (await confirmarPago(pago))) filas = await buscar();

  // La membresía puede avisar un segundo antes que el pago, y es el pago el que trae el mail.
  const lista = (r: Acceso) => Boolean(r.paid_at) || Date.now() - Date.parse(r.created_at) > 60_000;
  const orden: Record<string, number> = { pagado: 0, activado: 1, baja: 2 };
  // El pago con el que acaba de volver manda por encima de los códigos guardados.
  filas.sort((a, b) => orden[a.row.status] - orden[b.row.status] || Date.parse(b.row.created_at) - Date.parse(a.row.created_at));
  let f = filas.find((x) => lista(x.row));
  if (!f) return json({ status: 'pendiente' });

  if (f.row.status === 'pagado') {
    const perfil = await perfilPorMail(f.row.email);
    if (!perfil) return json({ status: 'listo', c: f.row.claim, email: f.row.email, plan: f.row.plan });
    await sumarA(perfil, f.row.claim);
    f = { ...f, row: { ...f.row, status: 'activado', profile_id: perfil.id, created_user: false } };
  }
  if (f.row.status === 'baja') return json({ status: 'baja' });
  // Compró el plan completo y sigue pagando el otro: son dos suscripciones, hay que avisarle.
  let doble = false;
  if (f.row.profile_id) {
    const { data } = await db.from('whop_access').select('membership_id, plan, cancel_at_period_end').eq('profile_id', f.row.profile_id).neq('status', 'baja');
    const vivas = (data ?? []).filter((r) => r.membership_id && !r.cancel_at_period_end);
    doble = new Set(vivas.map((r) => r.membership_id)).size > 1 && vivas.some((r) => r.plan === 'pro') && vivas.some((r) => r.plan !== 'pro');
  }
  let email: string | null = null;
  if (f.porCodigo && f.row.profile_id) {
    const { data } = await db.from('profiles').select('email').eq('id', f.row.profile_id).maybeSingle();
    email = data?.email ?? f.row.email;
  }
  return json({ status: 'usado', c: f.porCodigo ? f.row.claim : undefined, email, plan: f.row.plan, sumada: !f.row.created_user, doble });
}

/** Consulta un pago en Whop y, si está cobrado y es del low ticket, lo procesa como si hubiera llegado el aviso. */
let consultas: number[] = [];
async function confirmarPago(id: string) {
  consultas = consultas.filter((t) => Date.now() - t < 60_000);
  if (consultas.length >= 40) return false;
  consultas.push(Date.now());
  const { data } = await leerWhop(`/payments/${id}`);
  const d = data && typeof data.data === 'object' && data.data ? (data.data as Obj) : data;
  if (!d || d.id !== id) return false;
  return await procesarPagoLeido(d);
}

async function activar(req: Request) {
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const c = claimsDe(b.c)[0] ?? '';
  const { data } = c ? await db.from('whop_access').select(CAMPOS).eq('claim', c).maybeSingle() : { data: null };
  const row = data as Acceso | null;
  if (!row) return json({ error: 'Todavía no nos llegó tu pago. Esperá unos segundos y probá de nuevo.' }, 404);
  if (row.status === 'baja') return json({ error: 'Esta suscripción no está activa.', codigo: 'baja' }, 409);
  if (row.status !== 'pagado') return json({ error: 'Este acceso ya se activó. Entrá con tu mail y tu contraseña.', codigo: 'usado' }, 409);

  // Con sesión: suma la compra a la cuenta con la que entró, aunque haya pagado con otro mail.
  if (b.sumar === true) {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!u.user) return json({ error: 'Entrá con tu cuenta para sumarle la compra.' }, 401);
    const { data: p } = await db.from('profiles').select('id, email, modules_restricted, active, role, plan').eq('id', u.user.id).maybeSingle();
    if (!p) return json({ error: 'No encontramos tu cuenta.' }, 404);
    await sumarA(p as Perfil, row.claim);
    return json({ ok: true, existing: true, email: p.email });
  }

  const fullName = String(b.full_name ?? '').trim().slice(0, 120);
  const password = String(b.password ?? '');
  const email = String(b.email || row.email || '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) return json({ error: 'Escribí un mail válido' }, 400);

  const existing = await perfilPorMail(email);
  if (existing) {
    // Con el mail de la compra se suma sola. Con otro mail tiene que entrar primero: así se sabe que la cuenta es suya.
    if (email !== (row.email ?? '').toLowerCase()) return json({ error: 'Ese mail ya tiene una cuenta. Entrá con ella y sumale esta compra.', codigo: 'entrar' }, 409);
    await sumarA(existing, row.claim);
    return json({ ok: true, existing: true, email });
  }
  if (password.length < 8) return json({ error: 'La contraseña tiene que tener al menos 8 caracteres' }, 400);
  if (!fullName) return json({ error: 'Escribí tu nombre' }, 400);

  const { data: nuevo, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
  if (error || !nuevo.user) {
    // Doble toque en el botón: el primero ya la creó.
    const { data: otra } = await db.from('whop_access').select('status').eq('claim', c).maybeSingle();
    if (otra?.status === 'activado' || (await perfilPorMail(email))) return json({ error: 'Tu cuenta ya está creada. Entrá con tu mail y tu contraseña.', codigo: 'usado' }, 409);
    console.error('activar createUser', error?.message);
    if (/password/i.test(error?.message ?? '')) return json({ error: 'Esa contraseña es muy fácil de adivinar. Probá con otra.' }, 400);
    return json({ error: 'No pudimos crear tu cuenta. Probá de nuevo en un minuto.', codigo: 'fallo' }, 500);
  }
  const id = nuevo.user.id;
  // Una cuenta nueva nace sin restricciones: si no se le puede poner el plan, no puede quedar abierta.
  const { error: e2 } = await db.from('profiles').update({
    full_name: fullName, role: 'member', active: true, modules_restricted: true, must_change_password: false, plan: row.plan === 'pro' ? 'pro' : 'base',
  }).eq('id', id);
  if (e2) {
    console.error('activar perfil', e2.message);
    await db.auth.admin.deleteUser(id);
    return json({ error: 'No pudimos crear tu cuenta. Probá de nuevo en un minuto.', codigo: 'fallo' }, 500);
  }
  await grantModules(id);
  const { error: e3 } = await db.from('whop_access').update({
    status: 'activado', email: row.email ?? email, profile_id: id, created_user: true, activated_at: new Date().toISOString(),
  }).eq('claim', c);
  if (e3) throw new Error(`activar acceso: ${e3.message}`);
  await syncPlan(id);
  // El mail de la compra salió a la dirección con la que pagó. Si eligió entrar con otra, también le llega ahí.
  if (row.email && email !== row.email.toLowerCase()) despues(correo('activar', email, linkCompra(c), c, 'compra'));
  return json({ ok: true, email });
}

// ---------- Mails de acceso (apagados hasta que haya remitente; ver correos.ts) ----------
/**
 * Manda un mail y lo anota. Los de una compra ('compra') salen una sola vez por persona aunque lleguen varios avisos a
 * la vez: lo asegura el índice único de lp_correos. Si falla, queda en 'error' y el repaso vuelve a probar.
 */
async function correo(tipo: TipoCorreo, para: string, link: string, claim: string | null, origen: string): Promise<boolean> {
  if (!correosPrendidos()) return false;
  const { data, error } = await db.from('lp_correos').insert({ email: para.toLowerCase(), tipo, claim, origen }).select('id').single();
  if (error?.code === '23505') return true;
  if (error) throw new Error(`lp_correos: ${error.message}`);
  const r = await enviar(tipo, para, link, origen === 'compra' ? `${tipo}/${claim}/${para.toLowerCase()}`.slice(0, 250) : null);
  if (!r.ok) console.error('correo', tipo, r.detalle);
  await db.from('lp_correos').update({ estado: r.ok ? 'enviado' : 'error', detalle: r.detalle }).eq('id', data.id);
  return r.ok;
}

const POR_MAIL_HORA = 3;
const POR_ORIGEN_HORA = 12;
async function huella(req: Request) {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'sin-ip';
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${ip}|${env('SUPABASE_SERVICE_ROLE_KEY').slice(-24)}`)));
  return Array.from(h.slice(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Link para activar la compra o para cambiar la contraseña. Responde siempre igual: no dice si el mail existe. */
async function recuperar(req: Request) {
  if (!correosPrendidos()) return json({ error: 'apagado' }, 503);
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await req.text());
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const email = String(b.email ?? '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) return json({ error: 'Escribí un mail válido' }, 400);
  const origen = await huella(req);
  despues((async () => {
    if (await muchosPedidos(email, origen)) return;
    const perfil = await perfilPorMail(email);
    if (!perfil || b.para === 'compra') {
      // Sin cuenta, o la pide desde "Activá tu compra": el link de la compra sirve para las dos cosas, elegir la
      // contraseña o entrar y bajar la app.
      const compras = db.from('whop_access').select('claim').neq('status', 'baja');
      const { data } = await (perfil ? compras.eq('profile_id', perfil.id) : compras.eq('email', email).eq('status', 'pagado')).order('paid_at', { ascending: false }).limit(1);
      const claim = data?.[0]?.claim;
      if (claim) await correo('activar', perfil?.email ?? email, linkCompra(claim), claim, origen);
      if (claim || !perfil) return;
    }
    // El link lleva el código a una página nuestra y se usa recién al guardar la contraseña. El link directo de Supabase
    // se gasta con solo abrirlo, y hay correos que abren los links antes que la persona.
    const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email: perfil.email });
    if (error || !data.properties?.hashed_token) return console.error('recuperar', error?.message);
    await correo('clave', perfil.email, `${SITE_MAIL}/actualizar-clave?t=${encodeURIComponent(data.properties.hashed_token)}`, null, origen);
  })());
  return json({ ok: true });
}

async function muchosPedidos(email: string, origen: string) {
  const hora = new Date(Date.now() - 3600_000).toISOString();
  const [a, o] = await Promise.all([
    db.from('lp_correos').select('id', { count: 'exact', head: true }).eq('email', email.toLowerCase()).neq('origen', 'compra').gte('at', hora),
    db.from('lp_correos').select('id', { count: 'exact', head: true }).eq('origen', origen).gte('at', hora),
  ]);
  return (a.count ?? 0) >= POR_MAIL_HORA || (o.count ?? 0) >= POR_ORIGEN_HORA;
}

/** Vuelve a mandar el mail para seguir en la computadora, siempre a la dirección de la cuenta o de la compra. */
async function reenviar(req: Request) {
  if (!correosPrendidos()) return json({ error: 'apagado' }, 503);
  const b = (await req.json().catch(() => ({}))) as Obj;
  const c = claimsDe(b.c)[0];
  const u = c ? null : await usuario(req);
  if (!c && !u) return json({ error: 'sin sesión' }, 401);
  const compras = db.from('whop_access').select('claim, status, email, profile_id, created_user').neq('status', 'baja');
  const { data } = await (c ? compras.eq('claim', c) : compras.eq('profile_id', u!.id)).order('paid_at', { ascending: false }).limit(1);
  const row = data?.[0];
  if (!row) return json({ error: 'No encontramos tu compra.' }, 404);
  const { data: p } = row.profile_id ? await db.from('profiles').select('email').eq('id', row.profile_id).maybeSingle() : { data: null };
  const para = (p?.email ?? row.email) as string | null;
  if (!para) return json({ error: 'No encontramos tu mail.' }, 404);
  const origen = await huella(req);
  if (await muchosPedidos(para, origen)) return json({ error: 'Ya te lo mandamos varias veces. Mirá en correo no deseado o probá en una hora.' }, 429);
  const salio = await correo(row.status === 'pagado' || row.created_user ? 'activar' : 'sumada', para, linkCompra(row.claim), row.claim, origen);
  return salio ? json({ ok: true, email: para }) : json({ error: 'No pudimos mandar el mail. Probá de nuevo en un rato.' }, 502);
}

/** Mails de una compra que no salieron (Resend caído, tope del día): se prueba de nuevo durante dos días. */
async function reintentarCorreos(res: { mails: number }) {
  if (!correosPrendidos()) return;
  await db.from('lp_correos').update({ estado: 'error', detalle: 'cortado' }).eq('estado', 'enviando').lt('at', new Date(Date.now() - 5 * 60_000).toISOString());
  // created_at y no paid_at: una renovación no es una compra nueva.
  const { data } = await db.from('whop_access').select('claim, email, status, created_user').neq('status', 'baja').not('email', 'is', null)
    .gte('created_at', new Date(Date.now() - 48 * 3600_000).toISOString()).lt('created_at', new Date(Date.now() - 2 * 60_000).toISOString()).limit(200);
  for (const a of data ?? []) {
    const { data: hechos } = await db.from('lp_correos').select('estado').eq('claim', a.claim).eq('origen', 'compra').eq('email', a.email.toLowerCase());
    if ((hechos ?? []).some((x) => x.estado !== 'error') || (hechos ?? []).length >= 12) continue;
    if (await correo(a.status === 'pagado' || a.created_user ? 'activar' : 'sumada', a.email, linkCompra(a.claim), a.claim, 'compra')) res.mails++;
    else return; // si no sale uno, no sale ninguno: queda para el próximo repaso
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
  if (!(Math.abs(Date.now() / 1000 - Number(ts)) <= 600)) return false;
  const key = await crypto.subtle.importKey('raw', keyBytes(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${ts}.${body}`)));
  const expected = btoa(String.fromCharCode(...mac));
  return sigs.some((s) => s === expected);
}

const varianteDe = (d: Obj) => String(d.variant_id ?? d.plan_id ?? pick(d, 'plan', 'id') ?? pick(d, 'variant', 'id') ?? '');
const productoDe = (d: Obj) => String(d.product_id ?? pick(d, 'product', 'id') ?? '');
const planPorId = (id: string) => (id && id === PLAN_ID.pro ? 'pro' : id && id === PLAN_ID.base ? 'base' : null);
/** El plan lo dice la variante cobrada. La metadata es la del checkout original: después de un cambio de plan queda vieja. */
const planOf = (d: Obj, meta: Obj) => planPorId(varianteDe(d)) ?? (PLANS.has(String(meta.plan)) ? String(meta.plan) : null);
/** La cuenta de Whop puede vender otras cosas: esas no dan acceso al low ticket ni cuentan como venta de acá. */
const esLowTicket = (d: Obj, meta: Obj) =>
  Boolean(planPorId(varianteDe(d))) || PRODUCTOS.has(productoDe(d)) || (typeof meta.claim === 'string' && PLANS.has(String(meta.plan)));
const metaDe = (d: Obj) => (d.metadata && typeof d.metadata === 'object' ? (d.metadata as Obj) : {});
const mailDe = (d: Obj) =>
  (str(d.customer_email) ?? str(pick(d, 'user', 'email')) ?? str(pick(d, 'buyer', 'email')) ?? str(pick(d, 'payment', 'user', 'email')) ?? '').trim().toLowerCase().slice(0, 200) || null;

/** Lo que pasó después con un cobro: reembolsos y contracargos. El acceso lo decide revisarCorte. */
async function actualizarVenta(id: string, d: Obj) {
  const u: Record<string, unknown> = {};
  const devuelto = monto(d.refunded_amount);
  if (devuelto != null && devuelto > 0) Object.assign(u, { refunded_amount: devuelto, refunded_at: fecha(d.refunded_at) ?? new Date().toISOString() });
  const disputa = fecha(d.dispute_created_at);
  if (disputa) u.disputed_at = disputa;
  const sub = String(d.substatus ?? '');
  // Whop dice si se devolvió entero. Comparar montos no alcanza: en otra moneda el total puede variar unos centavos.
  if (sub === 'refunded' || sub === 'auto_refunded') Object.assign(u, { reembolso_total: true, refunded_at: fecha(d.refunded_at) ?? new Date().toISOString() });
  else if (sub === 'partially_refunded') u.reembolso_total = false;
  if (sub.startsWith('dispute')) u.dispute_status = sub.replace(/^dispute_?/, '') || 'abierta';
  if (!Object.keys(u).length) return;
  const { error } = await db.from('lp_sales').update(u).eq('whop_id', id);
  if (error) throw new Error(`venta: ${error.message}`);
}

/** Pone o saca el corte por reembolso total o contracargo perdido, según cómo quedó el último cobro. */
async function revisarCorte(membershipId: string | null, paymentId: string | null) {
  const { data, error } = await db.rpc('lp_revisar_corte', { p_membership: membershipId, p_payment: paymentId });
  if (error) throw new Error(`corte: ${error.message}`);
  for (const r of (data ?? []) as Acceso[]) await aplicar(r);
}
/** Lleva a la cuenta el estado de un acceso que cambió. */
async function aplicar(r: Acceso, meta: Obj = {}) {
  if (r.status === 'baja') {
    if (r.profile_id) await syncPlan(r.profile_id);
  } else await completar(r, meta);
}

/** Un cobro que salió bien: guarda la venta y da (o renueva) el acceso. Se puede repetir sin duplicar nada. */
async function pago(e: Obj, conAcceso = true) {
  const d = (e.data ?? {}) as Obj;
  const meta = metaDe(d);
  if (!esLowTicket(d, meta)) return;
  const landing = LANDINGS.has(String(meta.landing)) ? String(meta.landing) : null;
  const plan = planOf(d, meta);
  const amount = monto(d.total) ?? monto(d.subtotal);
  const email = mailDe(d);
  const paymentId = str(d.id);
  if (!paymentId) throw new Error('pago sin id');
  const membershipId = str(d.membership_id) ?? str(pick(d, 'membership', 'id'));
  const paidAt = fecha(d.paid_at) ?? fecha(e.timestamp) ?? new Date().toISOString();
  const { error } = await db.from('lp_sales').upsert({
    whop_id: paymentId,
    at: paidAt,
    landing,
    titular: TITULARES.has(String(meta.titular)) ? String(meta.titular) : null,
    session: meta.session ? clean(meta.session, 64) : null,
    plan,
    amount,
    currency: String(pick(d, 'total', 'currency') ?? d.currency ?? 'usd').toUpperCase().slice(0, 8),
    email,
    utm: utmOf(meta),
    membership_id: membershipId,
    billing_reason: str(d.billing_reason),
    raw: e,
  }, { onConflict: 'whop_id', ignoreDuplicates: true });
  if (error) throw new Error(`lp_sales: ${error.message}`);
  await actualizarVenta(paymentId, d);
  // El aviso del reembolso o del contracargo pudo llegar antes que el del pago.
  await anotarReembolso(paymentId);
  await anotarContracargo(paymentId);
  despues(compraAMeta(paymentId));
  if (!conAcceso) return;

  // Sin código (link directo o tienda de Whop) se arma uno igual: con él, el equipo le puede pasar su link.
  const claim = claimsDe(meta.claim)[0] ?? `whop_${clean(paymentId, 60)}`;
  // El cobro de la diferencia puede salir bien y el cambio no aplicarse (Whop lo devuelve): ahí el plan lo dice la suscripción.
  const planPago = d.billing_reason === CAMBIO_DE_PLAN ? null : plan;
  const { data, error: e2 } = await db.rpc('lp_registrar_acceso', {
    p: { claim, paid_at: paidAt, email, whop_user_id: str(pick(d, 'user', 'id')) ?? str(d.user_id), membership_id: membershipId, payment_id: paymentId, plan: planPago, landing },
  });
  if (e2) throw new Error(`acceso: ${e2.message}`);
  await completar((Array.isArray(data) ? data[0] : data) as Acceso, meta);
  await revisarCorte(membershipId, paymentId);
}

// ---------- Meta: aviso de compra (ver meta.ts) ----------
// Meta rechaza eventos de más de 7 días. Se corta un día antes.
const META_DIAS = 6;
/**
 * Avisa a Meta el primer cobro de una suscripción que empezó en nuestra landing. Las renovaciones no son compras.
 * Corre aparte: si Meta falla, el acceso y los mails salen igual y el repaso vuelve a probar.
 */
async function compraAMeta(paymentId: string) {
  if (!hayToken()) return;
  const { data: v } = await db.from('lp_sales').select('at, amount, billing_reason, membership_id, claim:raw->data->metadata->>claim').eq('whop_id', paymentId).maybeSingle();
  const venta = v as { at: string; amount: number | null; billing_reason: string | null; membership_id: string | null; claim: string | null } | null;
  if (!venta?.claim || !(Number(venta.amount) > 0) || Date.now() - Date.parse(venta.at) > META_DIAS * 86400_000) return;
  if (venta.billing_reason && !['subscription_create', 'one_time'].includes(venta.billing_reason)) return;
  if (venta.membership_id) {
    const { count } = await db.from('lp_sales').select('id', { count: 'exact', head: true }).eq('membership_id', venta.membership_id).neq('whop_id', paymentId).lt('at', venta.at);
    if (count) return;
  }
  if ((await pixel(SITE_MAIL)) === '') return; // píxel sin configurar
  const { error } = await db.from('lp_meta_compras').insert({ payment_id: paymentId, claim: venta.claim, at: venta.at });
  if (error?.code === '23505') return;
  if (error) throw new Error(`lp_meta_compras: ${error.message}`);
  await mandarAMeta(paymentId);
}

async function mandarAMeta(paymentId: string): Promise<boolean> {
  const cerrar = (estado: string, detalle: string) => db.from('lp_meta_compras').update({ estado, detalle, tocado_at: new Date().toISOString() }).eq('payment_id', paymentId);
  const [{ data: m }, { data: v }, id] = await Promise.all([
    db.from('lp_meta_compras').select('claim').eq('payment_id', paymentId).maybeSingle(),
    db.from('lp_sales').select('at, amount, currency, plan, email').eq('whop_id', paymentId).maybeSingle(),
    pixel(SITE_MAIL),
  ]);
  if (!m || !v) return false;
  const { data: c } = await db.from('lp_checkouts').select('navegador').eq('claim', m.claim).maybeSingle();
  const nav = (c?.navegador ?? null) as Navegador | null;
  // Meta exige el navegador en los eventos de un sitio web: sin ese dato no hay qué mandar.
  if (!nav?.ua || !id) {
    await cerrar(nav?.ua ? 'error' : 'vencido', nav?.ua ? 'sin píxel' : 'sin datos del navegador');
    return false;
  }
  const r = await avisarCompra(id, { pago: paymentId, at: v.at, valor: Number(v.amount), moneda: v.currency, plan: v.plan, email: v.email, nav });
  await cerrar(r.ok ? 'enviado' : 'error', r.detalle);
  if (r.ok) await db.from('lp_checkouts').update({ navegador: null }).eq('claim', m.claim);
  else console.error('meta', r.detalle);
  return r.ok;
}

/** Compras que Meta no recibió: se prueba de nuevo en cada repaso, hasta que ya no las acepta. */
async function repasarMeta(res: { meta: number }) {
  const limite = new Date(Date.now() - META_DIAS * 86400_000).toISOString();
  await db.from('lp_checkouts').update({ navegador: null }).not('navegador', 'is', null).lt('at', new Date(Date.now() - 7 * 86400_000).toISOString());
  if (!hayToken()) return;
  await db.from('lp_meta_compras').update({ estado: 'vencido' }).in('estado', ['enviando', 'error']).lt('at', limite);
  const cortado = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data } = await db.from('lp_meta_compras').select('payment_id, intentos').or(`estado.eq.error,and(estado.eq.enviando,tocado_at.lt.${cortado})`).order('at').limit(20);
  for (const x of data ?? []) {
    // El contador hace de turno: si dos repasos se pisan, manda uno solo.
    const { data: mio } = await db.from('lp_meta_compras').update({ estado: 'enviando', intentos: x.intentos + 1, tocado_at: new Date().toISOString() }).eq('payment_id', x.payment_id).eq('intentos', x.intentos).select('payment_id');
    if (mio?.length && (await mandarAMeta(x.payment_id))) res.meta++;
  }
}

/**
 * Con el acceso guardado: si el pago salió del campus va a esa cuenta; si no, y el mail ya tiene cuenta, se suma solo.
 * Si no hay cuenta, queda esperando su contraseña.
 */
async function completar(row: Acceso, meta: Obj = {}) {
  if (row.status === 'activado' && row.profile_id) return await syncPlan(row.profile_id);
  if (row.status !== 'pagado') return;
  const cuenta = await cuentaDeFirma(meta.cuenta, false);
  if (cuenta) {
    const { data, error } = await db.from('profiles').select('id, email, modules_restricted, active, role, plan').eq('id', cuenta).maybeSingle();
    if (error) throw new Error(`cuenta: ${error.message}`);
    if (data) return await sumarA(data as Perfil, row.claim);
  }
  if (!row.email) return;
  const perfil = await perfilPorMail(row.email);
  if (perfil) {
    await sumarA(perfil, row.claim);
    despues(correo('sumada', row.email, linkCompra(row.claim), row.claim, 'compra'));
  } else {
    despues(correo('activar', row.email, linkCompra(row.claim), row.claim, 'compra'));
  }
}

/** Cambio de estado de una membresía: cancelada o vencida saca el acceso; activa lo devuelve. */
async function membresia(e: Obj) {
  const d = (e.data ?? {}) as Obj;
  const id = str(d.id), status = str(d.status);
  if (!id || !status) return;
  const cambio = {
    membership_id: id, status, at: fecha(d.updated_at) ?? fecha(e.timestamp), plan: planPorId(varianteDe(d)),
    cancel_at_period_end: typeof d.cancel_at_period_end === 'boolean' ? d.cancel_at_period_end : null,
    renews_at: fecha(d.current_period_end) ?? fecha(d.renewal_period_end), whop_user_id: str(d.user_id) ?? str(pick(d, 'user', 'id')),
  };
  const guardar = async () => {
    const { data, error } = await db.rpc('lp_membresia', { p: cambio });
    if (error) throw new Error(`membresía: ${error.message}`);
    return (data ?? []) as Acceso[];
  };
  let rows = await guardar();
  const meta = metaDe(d);
  if (!rows.length && ACTIVE.has(status) && esLowTicket(d, meta)) {
    // Membresía sin pago (cupón del 100 %, alta a mano en Whop) o que llegó antes que el aviso del pago.
    const { count } = await db.from('whop_access').select('claim', { count: 'exact', head: true }).eq('membership_id', id);
    if (count) return;
    const claim = claimsDe(meta.claim)[0] ?? `whop_${clean(id, 60)}`;
    const { error } = await db.rpc('lp_registrar_acceso', {
      p: { claim, email: mailDe(d), whop_user_id: cambio.whop_user_id, membership_id: id, plan: planOf(d, meta), landing: LANDINGS.has(String(meta.landing)) ? String(meta.landing) : null },
    });
    if (error) throw new Error(`acceso: ${error.message}`);
    rows = await guardar();
  }
  for (const r of rows) await aplicar(r, meta);
}

/** Reembolso: queda anotado en la venta y, si es del total, termina el acceso. */
async function reembolso(pagoId: string | null) {
  if (!pagoId) return;
  const { data } = await leerWhop(`/payments/${pagoId}`, 3000);
  if (data && data.id === pagoId && monto(data.refunded_amount)) await actualizarVenta(pagoId, data);
  else await anotarReembolso(pagoId);
  await revisarCorte(null, pagoId);
}
/** Sin poder leer el pago: se suma lo que dicen los avisos, uno por reembolso. */
async function anotarReembolso(pagoId: string) {
  const { data: ev } = await db.from('whop_eventos').select('objeto_id, amount, estado, at').eq('payment_id', pagoId).like('tipo', 'refund.%').order('at');
  const porId = new Map<string, { amount: number | null; estado: string | null; at: string }>();
  for (const x of ev ?? []) porId.set(x.objeto_id ?? '', x);
  const hechos = [...porId.values()].filter((x) => x.estado === 'succeeded');
  if (!hechos.length) return;
  await actualizarVenta(pagoId, { refunded_amount: hechos.reduce((a, x) => a + Number(x.amount ?? 0), 0), refunded_at: hechos[hechos.length - 1].at });
}

/** Contracargo: el estado de la venta es el del último aviso, aunque hayan llegado desordenados. Perdido termina el acceso. */
async function contracargo(pagoId: string | null) {
  if (!pagoId) return;
  await anotarContracargo(pagoId);
  await revisarCorte(null, pagoId);
}
async function anotarContracargo(pagoId: string) {
  const { data: ev } = await db.from('whop_eventos').select('estado, at').eq('payment_id', pagoId).like('tipo', 'dispute.%').order('at', { ascending: false });
  if (!ev?.length) return;
  const { error } = await db.from('lp_sales').update({ dispute_status: ev[0].estado, disputed_at: ev[ev.length - 1].at }).eq('whop_id', pagoId);
  if (error) throw new Error(`contracargo: ${error.message}`);
}

/** La fila de whop_eventos: lo que el admin necesita ver, más el evento completo. */
async function fila(id: string, tipo: string, e: Obj) {
  const d = (e.data ?? {}) as Obj;
  const fam = tipo.split('.')[0];
  const paymentId = fam === 'payment' ? str(d.id) : str(d.payment_id) ?? str(pick(d, 'payment', 'id'));
  const membershipId = fam === 'membership' ? str(d.id) : str(d.membership_id) ?? str(pick(d, 'membership', 'id')) ?? str(pick(d, 'payment', 'membership', 'id'));
  let lowTicket: boolean | null = esLowTicket(d, metaDe(d));
  if (!lowTicket && paymentId) {
    const { count } = await db.from('lp_sales').select('id', { count: 'exact', head: true }).eq('whop_id', paymentId);
    lowTicket = Boolean(count);
  }
  if (!lowTicket && membershipId) {
    const { count } = await db.from('whop_access').select('claim', { count: 'exact', head: true }).eq('membership_id', membershipId);
    lowTicket = Boolean(count);
  }
  if (!lowTicket && !varianteDe(d) && !productoDe(d)) lowTicket = null;
  const total = fam === 'payment' ? d.total : d.amount;
  return {
    id, tipo, at: fecha(d.updated_at) ?? fecha(e.timestamp) ?? new Date().toISOString(), low_ticket: lowTicket, objeto_id: str(d.id), payment_id: paymentId, membership_id: membershipId,
    whop_user_id: str(d.user_id) ?? str(pick(d, 'user', 'id')) ?? str(pick(d, 'buyer', 'user_id')) ?? str(pick(d, 'payment', 'user', 'id')), email: mailDe(d), plan: planOf(d, metaDe(d)),
    amount: monto(total), currency: (str(pick(total, 'currency')) ?? str(d.currency))?.toUpperCase().slice(0, 8) ?? null,
    estado: fam === 'payment' ? str(d.substatus) ?? str(d.status) : str(d.status),
    motivo: (str(d.failure_message) ?? str(d.decline_code) ?? str(d.reason) ?? str(d.cancellation_reason) ?? str(d.cancel_option))?.slice(0, 500) ?? null,
    raw: e,
  };
}

/** Guarda el evento, lo procesa y anota cómo salió. Un evento ya procesado no se repite. */
async function recibir(id: string, tipo: string, e: Obj, conAcceso = true) {
  const f = await fila(id, tipo, e);
  const { error } = await db.from('whop_eventos').upsert(f, { onConflict: 'id', ignoreDuplicates: true });
  if (error) console.error('whop_eventos', error.message);
  const { data: ya } = await db.from('whop_eventos').select('procesado_at').eq('id', id).maybeSingle();
  if (ya?.procesado_at) return;
  try {
    if (tipo === 'payment.succeeded') await pago(e, conAcceso);
    else if (tipo.startsWith('membership.')) await membresia(e);
    else if (tipo.startsWith('refund.')) await reembolso(f.payment_id);
    else if (tipo.startsWith('dispute.')) await contracargo(f.payment_id);
    await db.from('whop_eventos').update({ procesado_at: new Date().toISOString(), error: null }).eq('id', id);
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    await db.from('whop_eventos').update({ error: m.slice(0, 500) }).eq('id', id);
    throw err;
  }
}

async function whop(req: Request) {
  const body = await req.text();
  if (!(await verify(req, body))) return json({ error: 'firma inválida' }, 401);
  let e: Obj;
  try {
    e = JSON.parse(body);
  } catch {
    return json({ error: 'json inválido' }, 400);
  }
  const tipo = String(e.type ?? e.action ?? '').slice(0, 80);
  try {
    await recibir(clean(req.headers.get('webhook-id'), 120), tipo, e);
  } catch (err) {
    // Con un error, Whop vuelve a mandar el mismo aviso durante unos 3 días.
    console.error('whop', tipo, err instanceof Error ? err.message : String(err));
    return json({ error: 'no se pudo procesar' }, 500);
  }
  return json({ ok: true });
}

// ---------- Repaso: lo que el webhook no avisó ----------
/** Procesa un pago leído de la API de Whop. true si quedó un acceso para darle. */
async function procesarPagoLeido(d: Obj): Promise<boolean> {
  if (!esLowTicket(d, metaDe(d)) || !['paid', 'succeeded'].includes(String(d.status))) return false;
  const id = String(d.id);
  // Con la membresía cortada se guarda la venta y no se da acceso. Un reembolso total o un contracargo perdido
  // los corta revisarCorte.
  let conAcceso = true;
  const mem = str(d.membership_id) ?? str(pick(d, 'membership', 'id'));
  if (conAcceso && mem) {
    const m = await leerWhop(`/memberships/${mem}`, 3000);
    if (m.data && ENDED.has(String(m.data.status))) conAcceso = false;
  }
  await recibir(`repaso_${id}`, 'payment.succeeded', { type: 'payment.succeeded', timestamp: d.paid_at ?? d.created_at, repaso: true, data: d }, conAcceso);
  if (!conAcceso) return false;
  const { count } = await db.from('whop_access').select('claim', { count: 'exact', head: true }).eq(mem ? 'membership_id' : 'payment_id', mem ?? id).neq('status', 'baja');
  return Boolean(count);
}

async function cuentaWhop() {
  const { data } = await db.from('lp_sales').select('cuenta:raw->>account_id').order('at', { ascending: false }).limit(1);
  return (data?.[0] as { cuenta?: string } | undefined)?.cuenta ?? null;
}

async function listar(filtros: Record<string, string>) {
  const cuenta = await cuentaWhop();
  const out: Obj[] = [];
  let after = '', status = 0;
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ first: '100', ...(cuenta ? { account_id: cuenta } : {}), ...filtros, ...(after ? { after } : {}) });
    const r = await leerWhop(`/payments?${q}`, 10_000);
    status = r.status;
    if (!r.data) break;
    out.push(...((r.data.data ?? []) as Obj[]));
    after = String(pick(r.data, 'page_info', 'end_cursor') ?? '');
    if (!pick(r.data, 'page_info', 'has_next_page') || !after) break;
  }
  return { status, pagos: out };
}

async function repasar(horas: number) {
  const desde = new Date(Date.now() - horas * 3600_000).toISOString();
  const res = { whop: 0, vistos: 0, recuperados: 0, actualizados: 0, rechazados: 0, bajas: 0, vencidos: 0, membresias: 0, mails: 0, meta: 0, errores: 0 };
  const recientes = await listar({ created_after: desde });
  res.whop = recientes.status;
  const nuestros = recientes.pagos.filter((d) => str(d.id) && esLowTicket(d, metaDe(d)));
  res.vistos = nuestros.length;
  const ids = nuestros.map((d) => String(d.id));
  const { data: ya } = ids.length ? await db.from('lp_sales').select('whop_id').in('whop_id', ids) : { data: [] };
  const { data: fallos } = ids.length ? await db.from('whop_eventos').select('payment_id').eq('tipo', 'payment.failed').in('payment_id', ids) : { data: [] };
  const guardados = new Set((ya ?? []).map((x) => x.whop_id)), conFallo = new Set((fallos ?? []).map((x) => x.payment_id));
  // Un cobro recién hecho lo avisa el webhook en segundos: se le da un minuto antes de tomarlo de acá.
  const viejo = (d: Obj) => Date.now() - Date.parse(fecha(d.paid_at) ?? fecha(d.created_at) ?? '') > 60_000;
  for (const d of nuestros) {
    try {
      if (['paid', 'succeeded'].includes(String(d.status))) {
        if (!guardados.has(String(d.id)) && viejo(d)) {
          await procesarPagoLeido(d);
          res.recuperados++;
        }
      } else if ((d.substatus === 'failed' || Number(d.payments_failed) > 0) && !conFallo.has(String(d.id)) && viejo(d)) {
        await recibir(`repaso_${d.id}_rechazo`, 'payment.failed', { type: 'payment.failed', timestamp: d.last_payment_attempt_at ?? d.created_at, repaso: true, data: d });
        res.rechazados++;
      }
    } catch (e) {
      res.errores++;
      console.error('repaso', String(d.id), e instanceof Error ? e.message : String(e));
    }
  }
  // Reembolsos y contracargos de cualquier venta anterior.
  for (const filtro of ['refunded_after', 'dispute_created_after']) {
    for (const d of (await listar({ [filtro]: desde })).pagos) {
      if (!str(d.id) || !esLowTicket(d, metaDe(d))) continue;
      await actualizarVenta(String(d.id), d).then(() => revisarCorte(null, String(d.id))).then(() => res.actualizados++, () => res.errores++);
    }
  }
  await repasarMembresias(res);
  await cortarVencidos(res);
  await reintentarCorreos(res);
  await repasarMeta(res);
  return res;
}

/**
 * Compara cada suscripción con lo que dice Whop: así una baja que no se avisó se ve en el próximo repaso.
 * Necesita el permiso member:basic:read en la clave; sin él contesta 403 y queda solo la fecha (cortarVencidos).
 */
async function repasarMembresias(res: { bajas: number; membresias: number; errores: number }) {
  const { data: rows } = await db.from('whop_access').select('membership_id, membership_status, cancel_at_period_end, renews_at, status, corte, plan').not('membership_id', 'is', null);
  const nuestras = new Map((rows ?? []).map((r) => [r.membership_id as string, r]));
  if (!nuestras.size) return;
  const cuenta = await cuentaWhop();
  let after = '';
  for (let i = 0; i < 20; i++) {
    const leido = new Date().toISOString();
    const q = new URLSearchParams({ first: '100', ...(cuenta ? { account_id: cuenta } : {}), ...(after ? { after } : {}) });
    const r = await leerWhop(`/memberships?${q}`, 10_000);
    res.membresias = r.status;
    if (!r.data) return;
    for (const m of (r.data.data ?? []) as Obj[]) {
      const g = nuestras.get(String(m.id));
      if (!g) continue;
      const fin = fecha(m.current_period_end) ?? fecha(m.renewal_period_end);
      const igual = g.membership_status === m.status && (g.cancel_at_period_end ?? false) === (m.cancel_at_period_end ?? false) && (!fin || Date.parse(g.renews_at ?? '') === Date.parse(fin))
        && (planPorId(varianteDe(m)) ?? g.plan) === g.plan;
      if (igual && ENDED.has(String(m.status)) === (g.status === 'baja' && !g.corte)) continue;
      try {
        await membresia({ timestamp: leido, data: { ...m, updated_at: leido } });
        if (ENDED.has(String(m.status)) && g.status !== 'baja') res.bajas++;
      } catch (e) {
        res.errores++;
        console.error('repaso membresía', e instanceof Error ? e.message : String(e));
      }
    }
    after = String(pick(r.data, 'page_info', 'end_cursor') ?? '');
    if (!pick(r.data, 'page_info', 'has_next_page') || !after) return;
  }
}

/** Período pago terminado sin otro cobro. Antes de cortar se le pregunta a Whop; si no contesta, no se corta. */
async function cortarVencidos(res: { recuperados: number; vencidos: number; errores: number }) {
  const { data, error } = await db.rpc('lp_vencidos', { p_dias: DIAS_PERIODO });
  if (error) throw new Error(`vencidos: ${error.message}`);
  for (const a of (data ?? []) as Acceso[]) {
    try {
      const r = await listar({ membership_id: a.membership_id!, order: 'created_at', direction: 'desc' });
      // Tiene que venir al menos el pago que ya conocemos: una lista vacía no prueba nada.
      const suyos = r.pagos.filter((d) => (str(d.membership_id) ?? str(pick(d, 'membership', 'id'))) === a.membership_id);
      if (r.status !== 200 || (a.paid_at && !suyos.length)) continue;
      const cobrado = suyos.filter((d) => ['paid', 'succeeded'].includes(String(d.status)) && Date.parse(fecha(d.paid_at) ?? '') > Date.parse(a.paid_at ?? '1970-01-01'));
      if (cobrado.length) {
        for (const d of cobrado) await procesarPagoLeido(d);
        res.recuperados += cobrado.length;
        continue;
      }
      const { data: cortados, error: e2 } = await db.rpc('lp_cortar_sin_pago', { p_claim: a.claim, p_paid_at: a.paid_at });
      if (e2) throw new Error(e2.message);
      for (const c of (cortados ?? []) as Acceso[]) await aplicar(c);
      res.vencidos += (cortados ?? []).length;
    } catch (e) {
      res.errores++;
      console.error('vencidos', e instanceof Error ? e.message : String(e));
    }
  }
}

/** Los avisos que el webhook de Whop tiene que tener marcados. */
const EVENTOS_WHOP = ['payment.succeeded', 'payment.failed', 'refund.created', 'refund.updated', 'dispute.created', 'dispute.updated', 'membership.activated', 'membership.updated'];

async function interno(req: Request) {
  const { data: ok } = await db.rpc('lp_clave_ok', { p_token: req.headers.get('x-lp-clave') ?? '' });
  if (ok !== true) return json({ error: 'no autorizado' }, 401);
  const b = (await req.json().catch(() => ({}))) as Obj;
  if (b.accion === 'repasar') return json(await repasar(Math.min(Math.max(Number(b.horas) || 72, 1), 24 * 30)));
  if (b.accion !== 'estado') return json({ error: 'acción inválida' }, 400);

  const cuenta = await cuentaWhop();
  const q = cuenta ? `account_id=${cuenta}` : '';
  const { data: v } = await db.from('lp_sales').select('whop_id, membership_id').order('at', { ascending: false }).limit(1);
  const [hooks, pagos, unPago, mem, base, pro] = await Promise.all([
    leerWhop(`/webhooks?${q}`), leerWhop(`/payments?first=1&${q}`), leerWhop(`/payments/${v?.[0]?.whop_id ?? 'x'}`), leerWhop(`/memberships/${v?.[0]?.membership_id ?? 'x'}`),
    leerWhop(`/plans/${PLAN_ID.base}`), leerWhop(`/plans/${PLAN_ID.pro}`),
  ]);
  const lista = ((hooks.data?.data ?? []) as Obj[]).map((h) => ({
    nuestro: String(h.url ?? '').includes('/lp/whop'), activo: h.enabled ?? null, eventos: h.events ?? [], version: h.api_version ?? null,
    faltan: EVENTOS_WHOP.filter((x) => !((h.events ?? []) as string[]).some((y) => y.replace(/_/g, '.') === x.replace(/_/g, '.'))),
  }));
  const plan = (r: { status: number; data: Obj | null }) => ({ lectura: r.status, producto: r.data ? productoDe(r.data) : null, precio: monto(r.data?.initial_price), renovacion: monto(r.data?.renewal_price), dias: r.data?.billing_period ?? null });
  return json({
    config: { api_key: Boolean(API_KEY), webhook_secret: Boolean(HOOK_SECRET), plan_base: Boolean(PLAN_ID.base), plan_pro: Boolean(PLAN_ID.pro), site: SITE, canal: APP_CANAL, mails: correosPrendidos(), mejora_directa: mejoraDirecta(), resend_key: Boolean(env('RESEND_API_KEY')), correos_de: remitente() || null, meta_token: hayToken(), meta_pixel: await pixel(SITE_MAIL) },
    permisos: { webhooks: hooks.status, listar_pagos: pagos.status, leer_pago: unPago.status, leer_membresia: mem.status },
    membresia_ultima: mem.data?.status ?? null,
    webhooks: lista, planes: { base: plan(base), pro: plan(pro) },
  });
}

// ---------- Pasarse del plan de USD 49 al de USD 78 desde el campus ----------
// Whop cambia el plan de la misma suscripción (POST /memberships/{id}/change_variant con charge_now): cobra con la tarjeta
// guardada la diferencia por los días que quedan del período, no mueve la fecha de renovación, y ahí cobra el plan nuevo.
// Pide los permisos member:manage y payment:charge en la clave, así que se prende a mano en private.lp_config:
//   MEJORA_DIRECTA   "si" para cobrar la diferencia. Cualquier otro valor: se ofrece el checkout del plan completo, que
//                    cobra los USD 78 enteros y es otra suscripción.
const PRECIO: Record<string, number> = { base: 49, pro: 78 };
const CAMBIABLE = new Set(['active', 'trialing']);
const mejoraDirecta = () => (ajustes.MEJORA_DIRECTA ?? '').trim() === 'si' && Boolean(API_KEY && PLAN_ID.pro && PLAN_ID.base);

type Suscripcion = { claim: string; membership_id: string; renews_at: string | null; cancel_at_period_end: boolean | null; membership_status: string | null };
/** La suscripción de USD 49 que sigue viva en esta cuenta (la última que pagó). */
async function suscripcionBase(profileId: string) {
  const { data, error } = await db.from('whop_access').select('claim, membership_id, renews_at, cancel_at_period_end, membership_status')
    .eq('profile_id', profileId).eq('plan', 'base').neq('status', 'baja').not('membership_id', 'is', null).order('paid_at', { ascending: false, nullsFirst: false });
  if (error) throw new Error(`suscripción: ${error.message}`);
  const vivas = (data ?? []) as Suscripcion[];
  return vivas.find((s) => !s.cancel_at_period_end) ?? vivas[0] ?? null;
}
const cambioDe = (m: Obj) => ({ estado: str(pick(m, 'latest_variant_change', 'status')), at: str(pick(m, 'latest_variant_change', 'created_at')) });
/** El checkout del plan completo, para la cuenta de este alumno. Cobra los USD 78 enteros y es otra suscripción. */
const checkoutDe = async (id: string, s: Suscripcion | null) => ({
  modo: 'checkout' as const, precio: PRECIO.pro, url: `/api/lp/checkout?plan=pro&cuenta=${await firmarCuenta(id)}`,
  // Si ya canceló la de USD 49, termina sola; si no, le van a quedar dos.
  otra: s ? (s.cancel_at_period_end ? 'termina' : 'sigue') : 'no', renueva: s?.renews_at ?? null,
});

/** Cómo se pasa esta cuenta de plan, con lo que se cobra en cada caso. */
async function opcionDeMejora(u: { id: string; plan: string | null }) {
  if (u.plan !== 'base') return { modo: 'listo' as const };
  const s = await suscripcionBase(u.id);
  const checkout = await checkoutDe(u.id, s);
  if (!s || s.cancel_at_period_end || !mejoraDirecta()) return checkout;
  const { data: m } = await leerWhop(`/memberships/${s.membership_id}`);
  if (!m || m.id !== s.membership_id) return checkout;
  const cambio = cambioDe(m);
  if (planPorId(varianteDe(m)) === 'pro') {
    // Whop ya cambió el plan y el aviso todavía no llegó.
    await membresia({ timestamp: new Date().toISOString(), data: { ...m, updated_at: new Date().toISOString() } });
    return { modo: 'listo' as const };
  }
  if (cambio.estado === 'pending') return { modo: 'pendiente' as const };
  if (!CAMBIABLE.has(String(m.status)) || m.cancel_at_period_end === true) return checkout;
  return {
    modo: 'diferencia' as const, tope: PRECIO.pro - PRECIO.base, precio: PRECIO.pro,
    renueva: fecha(m.current_period_end) ?? fecha(m.renewal_period_end) ?? s.renews_at, ultimo: cambio.estado, ultimo_at: cambio.at, suscripcion: s,
  };
}

async function mejorar(req: Request) {
  const u = await usuario(req);
  if (!u) return json({ error: 'sin sesión' }, 401);
  const o = await opcionDeMejora(u);
  if (o.modo !== 'diferencia') return json(o);
  const { suscripcion, ...visible } = o;
  if (req.method === 'GET') return json(visible);

  // Con la misma clave, Whop no cobra dos veces un doble toque. Cambia a los dos minutos y después de cada intento, para
  // que se pueda probar de nuevo con otra tarjeta.
  const clave = `mejora-${suscripcion.membership_id}-${o.ultimo_at ?? 'primera'}-${Math.floor(Date.now() / 120_000)}`;
  const r = await fetch(`${WHOP}/memberships/${suscripcion.membership_id}/change_variant`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': clave },
    body: JSON.stringify({ variant_id: PLAN_ID.pro, proration_behavior: 'charge_now' }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  // Sin respuesta no se sabe si cobró: la pantalla sigue preguntando y no ofrece pagar de nuevo hasta saberlo.
  if (!r) return json({ modo: 'pendiente' });
  const d = (await r.json().catch(() => ({}))) as Obj;
  if (r.ok) {
    if (planPorId(varianteDe(d)) === 'pro') {
      await membresia({ timestamp: new Date().toISOString(), data: { ...d, updated_at: new Date().toISOString() } });
      return json({ modo: 'listo' });
    }
    return json({ modo: 'pendiente' });
  }
  console.error('whop cambio de plan', r.status, JSON.stringify(d.error ?? d).slice(0, 300));
  if (r.status === 409 || r.status >= 500) return json({ modo: 'pendiente' });
  // A la clave le falta un permiso: no se cobró nada y queda el checkout.
  if (r.status === 401 || r.status === 403) return json({ ...(await checkoutDe(u.id, suscripcion)), rechazo: 'permiso' });
  // Cualquier otro rechazo es de la tarjeta (sin fondos, pide verificación) o de la suscripción.
  return json({ ...visible, rechazo: 'tarjeta' });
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
  const { data: p } = await db.from('profiles').select('id, active, role, plan').eq('id', data.user.id).maybeSingle();
  return p && p.active ? (p as { id: string; active: boolean; role: string | null; plan: string | null }) : null;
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
  if ((count ?? 0) >= LINKS_POR_DIA) return json({ error: 'Pediste muchos links hoy. Probá de nuevo mañana.' }, 429);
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
  return json({ url: `${sitioDe(req)}/api/lp/bajar?t=${token}`, version: i.version, minutos: LINK_MIN });
}

async function bajar(req: Request, url: URL) {
  const vencido = Response.redirect(`${sitioDe(req)}/descargar?vencido=1`, 302);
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
    if (route !== 'evento') await cargarAjustes();
    if (route === 'evento' && req.method === 'POST') return await evento(req);
    if (route === 'checkout' && req.method === 'GET') return await checkout(req, url);
    if (route === 'pago' && req.method === 'POST') return await pagoEmpezado(req);
    if (route === 'activar' && req.method === 'GET') return await activarEstado(url);
    if (route === 'activar' && req.method === 'POST') return await activar(req);
    if (route === 'ayuda' && req.method === 'GET') return json({ mails: correosPrendidos() });
    if (route === 'recuperar' && req.method === 'POST') return await recuperar(req);
    if (route === 'reenviar' && req.method === 'POST') return await reenviar(req);
    if (route === 'mejorar' && (req.method === 'GET' || req.method === 'POST')) return await mejorar(req);
    if (route === 'interno' && req.method === 'POST') return await interno(req);
    if (route === 'whop' && req.method === 'POST') return await whop(req);
    if (route === 'descarga' && req.method === 'GET') return await descargaInfo(req, url);
    if (route === 'descarga' && req.method === 'POST') return await descargaLink(req);
    if (route === 'bajar' && req.method === 'GET') return await bajar(req, url);
    return json({ error: 'no existe' }, 404);
  } catch (e) {
    console.error('lp', e instanceof Error ? e.message : String(e));
    return json({ error: 'error interno' }, 500);
  }
});
