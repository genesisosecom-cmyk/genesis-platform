// Edge Function: métricas de los anuncios del low ticket (admin → Low ticket → Anuncios).
//
// La llama pg_cron cada 20 minutos con la clave de private.lt_cron_key; un superadmin también puede (botón "Actualizar").
// Lee Meta y vTurb, los dos en solo lectura, y guarda una fila por anuncio y día. No devuelve métricas: la pantalla las lee
// con lt_metricas, que exige ser superadmin.
//
// Secrets (ya cargados): META_ACCESS_TOKEN (el mismo que usa meta-ads) y VTURB_API_TOKEN (el mismo que usa vturb-sync).
// Los tokens nunca salen de acá: no van en respuestas, errores ni logs.
//
//   POST { action: 'sync' }                  → trae los últimos 8 días (o todo, la primera vez)
//   POST { action: 'sync', todo: true }      → vuelve a traer todo desde la primera campaña
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { cuenta, diaAr, lector, type Cuenta } from './meta.ts';
import { pesosPorDolar } from './dolar.ts';
import { videoDias } from './video.ts';

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const META = env('META_ACCESS_TOKEN');
const VTURB = env('VTURB_API_TOKEN');
const GRAPH = env('META_GRAPH_URL') || 'https://graph.facebook.com/v24.0';
const DOLAR = env('USDC_URL') || 'https://criptoya.com/api/usdc/ars/1';
const VTURB_API = env('VTURB_API_URL') || 'https://analytics.vturb.net';
/** Meta corrige los números de los últimos días: la compra se le asigna al anuncio hasta 7 días después del click. */
const ATRAS = 8;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
async function rpc(nombre: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(nombre, args);
  if (error) throw new Error(`${nombre}: ${error.message}`);
  return data;
}

async function permitido(req: Request) {
  const clave = req.headers.get('x-sync-key');
  if (clave) return (await rpc('lt_sync_auth', { p_key: clave })) === true;
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!jwt) return false;
  const { data } = await db.auth.getUser(jwt);
  if (!data?.user) return false;
  const { data: yo } = await db.from('profiles').select('role, active, must_change_password').eq('id', data.user.id).maybeSingle();
  return !!yo && yo.role === 'superadmin' && yo.active && !yo.must_change_password;
}

async function traerMeta(todo: boolean) {
  const { leer, tapar } = lector(META, GRAPH);
  const { data: cuentas, error } = await db.from('lt_cuentas').select('account_id, nombre, moneda, cotizacion, ok_at').eq('activa', true).order('sort');
  if (error) throw new Error(error.message);
  const res = [];
  for (const c of (cuentas ?? []) as (Cuenta & { ok_at: string | null })[]) {
    try {
      if (!META) throw new Error('Falta el secreto META_ACCESS_TOKEN en Supabase.');
      // La primera vez, y cuando estuvo cortado más días que los que se repiten, se pide todo.
      const corto = !todo && c.ok_at && Date.now() - Date.parse(c.ok_at) < (ATRAS - 1) * 86_400_000;
      const cotizacion = c.moneda === 'ARS' ? await pesosPorDolar(db, DOLAR, Number(c.cotizacion)) : 1;
      const d = await cuenta(leer, { ...c, cotizacion }, corto ? diaAr(Date.now(), -(ATRAS - 1)) : null);
      await rpc('lt_guardar', { p: d });
      await rpc('lt_anotar', { p_fuente: 'meta', p_ok: true, p_detalle: `${c.nombre}: ${d.anuncios.length} anuncios, ${d.dias.length} filas desde ${d.desde}` });
      res.push({ cuenta: c.nombre, ok: true });
    } catch (e) {
      const msg = tapar((e as Error).message);
      console.error('anuncios-low-ticket:', msg);
      await rpc('lt_anotar', { p_fuente: 'meta', p_ok: false, p_detalle: `${c.nombre}: ${msg}`, p_cuenta: c.account_id });
      res.push({ cuenta: c.nombre, ok: false, error: msg });
    }
  }
  return res;
}

async function traerVideo() {
  try {
    if (!VTURB) throw new Error('Falta el secreto VTURB_API_TOKEN en Supabase.');
    // La primera vez, desde que se publicó el video. Después, el último día guardado y los dos anteriores.
    const { data: ultimo } = await db.from('lt_video').select('dia').order('dia', { ascending: false }).limit(1).maybeSingle();
    const desde = ultimo ? diaAr(Date.parse(`${ultimo.dia}T12:00:00-03:00`), -2) : '';
    const filas = await videoDias(VTURB, VTURB_API, diaAr(Date.now()), desde);
    if (filas.length) await rpc('lt_guardar_video', { p: filas });
    await rpc('lt_anotar', { p_fuente: 'video', p_ok: true, p_detalle: `${filas.length} días` });
    return { ok: true };
  } catch (e) {
    const msg = String((e as Error).message).split(VTURB || '\u0000').join('…');
    await rpc('lt_anotar', { p_fuente: 'video', p_ok: false, p_detalle: msg });
    return { ok: false, error: msg };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    if (!(await permitido(req))) return json({ error: 'Sin permisos' }, 403);
    const body = await req.json().catch(() => ({}));
    if ((body.action ?? 'sync') !== 'sync') return json({ error: 'Acción desconocida' }, 400);
    const [meta, video] = await Promise.all([traerMeta(body.todo === true), traerVideo()]);
    return json({ ok: meta.some((m) => m.ok), meta, video });
  } catch (e) {
    console.error('anuncios-low-ticket:', (e as Error).message);
    return json({ ok: false, error: 'No se pudo actualizar.' }, 500);
  }
});
