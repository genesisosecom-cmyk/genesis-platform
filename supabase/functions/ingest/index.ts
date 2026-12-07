// Edge Function: recibe los eventos de la landing de Génesis (applygenesis.com).
// La landing los reenvía server-to-server con un POST JSON a:
//   /functions/v1/ingest/optin · /visita · /grupo · /aplicacion
// y ManyChat avisa cada palabra clave del evergreen (CUENTA, PISO…) a:
//   /functions/v1/ingest/palabra   { nombre, instagram y/o telefono, keyword, canal, content_url? }
// y el flujo de WhatsApp API de GHL avisa cuando un lead toca «Quiero un sistema» (pre-venta):
//   /functions/v1/ingest/preventa  { token, contact_id, nombre, apellido, telefono, email, dia, tags }
//   GHL no manda X-Genesis-Secret: se valida con `token` (private.webhook_tokens) en ingest_preventa.
//   Sirve la acción «Webhook» común de GHL: el contacto llega arriba y token/dia en customData.
// Todos aceptan un campo opcional `funnel` (o `launch_id`): sin ese campo los de la landing entran
// al ciclo actual del funnel `webinar`, como siempre, y /palabra al ciclo actual del evergreen.
// Cada evento es una sola llamada a la función de Postgres ingest_<evento>, que hace
// todo el upsert en una transacción. El log crudo se guarda después de responder.
//
// Pública (desplegar con --no-verify-jwt). Secreto compartido: header X-Genesis-Secret
// contra GENESIS_INGEST_SECRET. Por ahora, si el header no viene se acepta igual y queda
// registrado en ingest_log; si viene con otro valor se rechaza. /palabra es nueva y no tiene
// llamadores viejos: exige el secreto siempre.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };

const EVENTS = ['optin', 'visita', 'grupo', 'aplicacion', 'palabra', 'preventa'] as const;
/** Endpoints que no aceptan requests sin el secreto. */
const STRICT: readonly string[] = ['palabra'];
type IngestEvent = (typeof EVENTS)[number];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

/** Acepta JSON o texto con JSON adentro (incluso doblemente serializado). */
function parseBody(raw: string): Record<string, unknown> | null {
  let value: unknown = raw;
  for (let i = 0; i < 2 && typeof value === 'string'; i++) {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function checkSecret(req: Request): 'ok' | 'falta' | 'invalido' | 'sin_config' {
  const expected = Deno.env.get('GENESIS_INGEST_SECRET') ?? '';
  const got = req.headers.get('x-genesis-secret');
  if (!expected) return 'sin_config';
  if (got === null || got === '') return 'falta';
  if (got.length !== expected.length) return 'invalido';
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? 'ok' : 'invalido';
}

/** El token de GHL no se guarda en el log. */
const withoutToken = (b: Record<string, unknown>) => {
  if (!('token' in b)) return b;
  const { token: _token, ...rest } = b;
  return rest;
};

const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/**
 * La acción «Webhook» común de GHL manda el contacto entero arriba (contact_id, first_name,
 * last_name, phone, email, tags…) y lo que se carga a mano dentro de `customData`.
 * El «Webhook personalizado» manda el JSON tal cual. Se aceptan los dos y se deja solo lo que usa
 * ingest_preventa, así el log no guarda el contacto completo.
 */
function normalizePreventa(b: Record<string, unknown>): Record<string, unknown> {
  const cd = b.customData && typeof b.customData === 'object' ? (b.customData as Record<string, unknown>) : {};
  const pick = (...vals: unknown[]) => vals.map(str).find((v) => v !== undefined);
  const tags = b.tags ?? cd.tags;
  return {
    token: pick(cd.token, b.token),
    contact_id: pick(cd.contact_id, b.contact_id, b.id),
    nombre: pick(cd.nombre, b.nombre, b.first_name),
    apellido: pick(cd.apellido, b.apellido, b.last_name),
    telefono: pick(cd.telefono, b.telefono, b.phone),
    email: pick(cd.email, b.email),
    dia: pick(cd.dia, b.dia),
    tags: Array.isArray(tags) ? tags.join(',') : str(tags),
  };
}

/** Respuesta de error con la forma que espera cada endpoint. */
const failure = (event: IngestEvent, error: string) =>
  event === 'aplicacion' ? { ok: false, ruta: '', sdr: '', wa: '', error } : { ok: false, error };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const started = Date.now();
  const event = new URL(req.url).pathname.split('/').filter(Boolean).pop() as IngestEvent;
  if (!EVENTS.includes(event)) return json({ ok: false, error: 'Endpoint desconocido' }, 404);
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido' }, 405);

  const secret = checkSecret(req);
  const raw = await req.text().catch(() => '');
  const parsed = parseBody(raw);
  const body = parsed && event === 'preventa' ? normalizePreventa(parsed) : parsed;

  let status = 200;
  let result: Record<string, unknown>;
  let error: string | null = null;

  if (secret === 'invalido' || (STRICT.includes(event) && secret !== 'ok')) {
    status = 401;
    result = failure(event, secret === 'invalido' ? 'Secreto inválido' : 'Falta el header X-Genesis-Secret');
  } else if (!body) {
    status = 400;
    result = failure(event, 'Body inválido: se esperaba JSON');
  } else {
    const { data, error: rpcError } = await admin.rpc(`ingest_${event}`, { p: body });
    if (rpcError) {
      status = 500;
      error = rpcError.message;
      result = failure(event, 'Error interno');
    } else {
      result = data as Record<string, unknown>;
      if (result.ok === false) status = 400;
    }
  }

  if (secret === 'falta' && !STRICT.includes(event)) console.warn(`ingest/${event}: llegó sin X-Genesis-Secret`);
  if (error) console.error(`ingest/${event}:`, error);

  // El log no demora la respuesta.
  EdgeRuntime.waitUntil(
    admin
      .from('ingest_log')
      .insert({
        endpoint: event,
        secret,
        payload: body ? withoutToken(body) : { raw: event === 'preventa' ? '(oculto)' : raw },
        status,
        result,
        error,
        ms: Date.now() - started,
        region: Deno.env.get('SB_REGION') ?? null,
      })
      .then(({ error: logError }) => logError && console.error('ingest_log:', logError.message)),
  );

  // `pendiente` es interno (grupo antes del optin): la landing recibe solo { ok: true }.
  if (event === 'grupo' && result.ok) result = { ok: true };
  if (event === 'visita' && result.ok) result = { ok: true };
  return json(result, status);
});
