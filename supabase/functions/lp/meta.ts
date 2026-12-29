// Avisa a Meta por la API de conversiones: checkout iniciado (InitiateCheckout) y compra (Purchase). Apagado hasta que haya las dos cosas:
//   el ID del píxel, en public/lp/pixel.js (el mismo archivo que usa la landing, así no pueden quedar distintos), y
//   META_CAPI_TOKEN, secreto con el token de la API de conversiones de ese píxel.
// El token no sale de acá: va en el cuerpo del pedido a Meta, nunca en la dirección, en una respuesta ni en un log.
const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const TOKEN = env('META_CAPI_TOKEN');
const API = env('META_API_URL') || 'https://graph.facebook.com/v26.0';

export const hayToken = () => Boolean(TOKEN);

let leido: { id: string; hasta: number } | null = null;
/** ID del píxel publicado en la landing. '' si está vacío; null si no se pudo leer. */
export async function pixel(sitio: string): Promise<string | null> {
  if (leido && leido.hasta > Date.now()) return leido.id;
  try {
    const r = await fetch(`${sitio}/lp/pixel.js`, { signal: AbortSignal.timeout(5000) });
    const id = r.ok ? /META_PIXEL\s*=\s*'(\d{8,20})?'/.exec(await r.text()) : null;
    if (!id) return null;
    leido = { id: id[1] ?? '', hasta: Date.now() + 5 * 60_000 };
    return leido.id;
  } catch {
    return null;
  }
}

/** Lo que dejó el navegador al tocar pagar. Le sirve a Meta para saber de qué anuncio vino. */
export type Navegador = { fbp?: string; fbc?: string; ua?: string; ip?: string; url?: string };

export function navegadorDe(req: Request, params: URLSearchParams, url: string): Navegador {
  const galleta = (n: string) => new RegExp(`(?:^|;\\s*)${n}=(fb\\.[\\w.\\-]{5,600})`).exec(req.headers.get('cookie') ?? '')?.[1];
  const clic = params.get('fbclid') ?? '';
  // Sin la cookie _fbc se arma igual que lo hace el píxel: fb.1.<milisegundos>.<fbclid>.
  const fbc = galleta('_fbc') ?? (/^[\w.\-]{10,500}$/.test(clic) ? `fb.1.${Date.now()}.${clic}` : undefined);
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  return {
    fbp: galleta('_fbp'), fbc, url,
    ua: (req.headers.get('user-agent') ?? '').slice(0, 500) || undefined,
    ip: /^[0-9a-f.:]{3,45}$/i.test(ip) ? ip : undefined,
  };
}

async function sha256(s: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
}

export type Compra = { pago: string; at: string; valor: number; moneda: string; plan: string | null; email: string | null; nav: Navegador };

const nombrePlan = (plan: string | null) => (plan === 'pro' ? 'Plan completo' : 'Fast Roadmap + Test Builder');

/** Checkout iniciado. Lleva el mismo id que manda el píxel de la landing, así Meta cuenta uno solo. */
export const avisarCheckout = (id: string, c: { evento: string; plan: string; nav: Navegador }) =>
  mandar(id, 'InitiateCheckout', c.evento, Date.now(), c.nav, null, { value: c.plan === 'pro' ? 78 : 49, currency: 'USD', content_name: nombrePlan(c.plan) });

/** Compra confirmada. El id sale del pago: si se repite, Meta cuenta una sola. */
export const avisarCompra = (id: string, c: Compra) =>
  mandar(id, 'Purchase', `compra-${c.pago}`, Date.parse(c.at), c.nav, c.email, { value: c.valor, currency: c.moneda, content_name: nombrePlan(c.plan), order_id: c.pago });

async function mandar(id: string, nombre: string, eventId: string, at: number, nav: Navegador, email: string | null, custom: Record<string, unknown>): Promise<{ ok: boolean; detalle: string }> {
  const user: Record<string, unknown> = { client_user_agent: nav.ua };
  if (email) user.em = [await sha256(email.trim().toLowerCase())];
  if (nav.ip) user.client_ip_address = nav.ip;
  if (nav.fbp) user.fbp = nav.fbp;
  if (nav.fbc) user.fbc = nav.fbc;
  const evento = { event_name: nombre, event_time: Math.floor(at / 1000), event_id: eventId, action_source: 'website', event_source_url: nav.url, user_data: user, custom_data: custom };
  try {
    const r = await fetch(`${API}/${id}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [evento], access_token: TOKEN }),
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && Number(d?.events_received) > 0) return { ok: true, detalle: '' };
    // Solo los códigos: el texto del error de Meta podría repetir datos del pedido.
    return { ok: false, detalle: `${r.status} ${d?.error?.code ?? ''} ${d?.error?.error_subcode ?? ''}`.trim() };
  } catch (e) {
    return { ok: false, detalle: e instanceof Error ? e.name : 'sin respuesta' };
  }
}
