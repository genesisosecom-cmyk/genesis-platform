// Edge Function: publicaciones y métricas de Instagram y YouTube, leídas de Zernio (solo superadmin).
//
//   POST { action: 'estado' }   ¿está cargada la clave? (no la muestra)
//   POST { action: 'cuentas' }  trae las cuentas conectadas en Zernio, para elegir cuáles se ven
//   POST { action: 'sync' }     trae publicaciones y métricas de las cuentas elegidas. pg_cron la llama cada
//                               2 horas con x-sync-key; un superadmin, con el botón «Actualizar».
//
// Secret: ZERNIO_API_KEY (conviene una de solo lectura). No sale de acá: ni en respuestas, ni en errores, ni en logs.
// Deploy: supabase functions deploy social-metrics --no-verify-jwt (el permiso se valida acá adentro).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { cliente, ZernioError } from './zernio.ts';

const CLAVE = (Deno.env.get('ZERNIO_API_KEY') ?? '').trim();
const PAUSA_MS = 60_000;             // el botón no puede disparar dos seguidas
const TOPE_MS = 5 * 60_000;          // una corrida cortada no traba a las siguientes

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const limpio = (e: unknown) => {
  const t = e instanceof Error ? e.message : String(e);
  return (CLAVE ? t.split(CLAVE).join('…') : t).replace(/sk_[a-z0-9]+/gi, '…');
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const llave = req.headers.get('x-sync-key');
  let cron = false;
  if (llave) {
    const { data } = await db.rpc('cron_key_ok', { p_key: llave });
    cron = data === true;
    if (!cron) return json({ error: 'Sin permisos' }, 403);
  } else {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: quien } = await db.auth.getUser(jwt);
    if (!quien?.user) return json({ error: 'Sin permisos' }, 401);
    const { data: yo } = await db.from('profiles').select('role, active, must_change_password').eq('id', quien.user.id).maybeSingle();
    if (!yo || yo.role !== 'superadmin' || !yo.active || yo.must_change_password) return json({ error: 'Sin permisos' }, 403);
  }

  const { action } = await req.json().catch(() => ({ action: '' }));
  if (action === 'estado') return json({ clave: CLAVE !== '' });
  if (action !== 'cuentas' && action !== 'sync') return json({ error: 'Acción desconocida' }, 400);
  // Sin clave, el cron termina sin error: todavía no se conectó.
  if (!CLAVE) return cron ? json({ ok: true, sin_clave: true }) : json({ error: 'Falta cargar ZERNIO_API_KEY en los secretos de Supabase.' }, 409);

  const guardar = async (p: unknown) => {
    const { error } = await db.rpc('social_guardar', { p });
    if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  };
  const z = cliente(CLAVE);

  try {
    if (action === 'cuentas') {
      await guardar({ cuentas: await z.cuentas() });
      return json({ ok: true });
    }

    const { data: s } = await db.from('social_sync').select('started_at, ok_at').single();
    const hace = (t: string | null | undefined) => (t ? Date.now() - Date.parse(t) : Infinity);
    if (hace(s?.started_at) < TOPE_MS || (!cron && hace(s?.ok_at) < PAUSA_MS)) return json({ ok: true, en_curso: true });
    await guardar({ empieza: true });

    await guardar({ cuentas: await z.cuentas() });
    const { data: visibles, error } = await db.from('social_accounts').select('id, platform').eq('visible', true);
    if (error) throw new Error(`No se pudieron leer las cuentas: ${error.message}`);
    const ids = (visibles ?? []).map((c) => c.id as string);
    let publicaciones = 0;
    const avisos: string[] = [];
    if (ids.length) {
      const posts = await z.publicaciones(ids);
      publicaciones = posts.length;
      for (let i = 0; i < posts.length; i += 200) await guardar({ publicaciones: posts.slice(i, i + 200) });
      await guardar({ dias: await z.dias(ids) });
      // El detalle del canal es un extra: si falla (por ejemplo, falta un permiso), lo demás queda guardado.
      for (const c of (visibles ?? []).filter((v) => v.platform === 'youtube')) {
        try { await guardar({ dias: await z.canal(c.id as string) }); } catch (e) {
          if (!(e instanceof ZernioError)) throw e;
          avisos.push(e.codigo === 'youtube_analytics_scope_missing' ? 'Para ver las horas vistas hay que reconectar YouTube en Zernio.' : `Horas vistas de YouTube: ${limpio(e)}`);
        }
      }
    }
    await guardar({ ok: true, ...(avisos.length ? { error: avisos.join(' ') } : {}) });
    return json({ ok: true, publicaciones, avisos });
  } catch (e) {
    const error = limpio(e);
    console.error('social-metrics:', error);
    if (action === 'sync') await guardar({ error }).catch(() => undefined);
    return json({ error }, e instanceof ZernioError ? 502 : 500);
  }
});
