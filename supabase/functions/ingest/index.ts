// Edge Function: recibe los eventos de la landing de Génesis (applygenesis.com).
// La landing los reenvía server-to-server con un POST JSON a:
//   /functions/v1/ingest/optin · /visita · /grupo · /aplicacion
// y ManyChat avisa cada palabra clave del evergreen (CUENTA, PISO…) a:
//   /functions/v1/ingest/palabra   { nombre, instagram y/o telefono, keyword, canal, content_url? }
// y GoHighLevel avisa las citas de sus calendarios (workflow «Cita agendada» → Webhook) a:
//   /functions/v1/ingest/agenda?key=<token>   (el payload estándar de GHL, con `calendar`)
//   Se valida con el token `ghl_agenda` de private.webhook_tokens, que va en la URL (?key=);
//   el token no se guarda en el log.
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

const EVENTS = ['optin', 'visita', 'grupo', 'aplicacion', 'palabra', 'agenda'] as const;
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
  const key = new URL(req.url).searchParams.get('key');
  const body = parsed && event === 'agenda' && key ? { ...parsed, token: key } : parsed;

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

  if (secret === 'falta' && !STRICT.includes(event) && event !== 'agenda') console.warn(`ingest/${event}: llegó sin X-Genesis-Secret`);
  if (error) console.error(`ingest/${event}:`, error);

  // El log no demora la respuesta.
  EdgeRuntime.waitUntil(
    admin
      .from('ingest_log')
      .insert({
        endpoint: event,
        secret,
        payload: body ? (({ token: _t, ...rest }) => rest)(body) : { raw },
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
