// Edge Function: trial reels del pipeline a Instagram, por Zernio.
//
//   Con sesión de superadmin:
//   POST { action: 'estado' }      ¿está la clave y hay una cuenta de Instagram prendida?
//   POST { action: 'subir', id }   sube YA la pieza que esa persona acaba de programar (trial_programar)
//   POST { action: 'reintentar_respuesta', id }
//   Con x-sync-key (pg_cron, cada 5 minutos si hay algo para hacer):
//   POST { action: 'reloj' }       sigue lo que se está subiendo, arma las respuestas y sube UNA de la cola
//   POST { action: 'comprobar', id }  le pregunta a Zernio si aceptaría la pieza y su respuesta. No publica nada
//   Con x-permiso (el proceso diario; sale de private.trial_permiso_nuevo y vence en 2 horas):
//   POST { action: 'archivos', archivos: [{ clave, tipo: 'video'|'portada'|'lead', nombre }] }  links para subirlos
//   POST { action: 'cargar', ... } deja las piezas del día en el pipeline (trial_cargar)
//
// Quién sale y cuándo lo decide la base (trial_tomar). Acá no hay otro camino para publicar.
// Secret: ZERNIO_API_KEY, con permiso de escritura. No sale de acá: ni en respuestas, ni en errores, ni en logs.
// Deploy: supabase functions deploy trial-reels --no-verify-jwt (el permiso se valida acá adentro).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { cliente, cuerpo, respuesta } from './zernio.ts';
import { contestar, seguir, subir, type Ajustes, type Base, type Fila } from './motor.ts';

const CLAVE = (Deno.env.get('ZERNIO_API_KEY') ?? '').trim();
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-key, x-permiso',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const limpio = (e: unknown) => {
  const t = e instanceof Error ? e.message : String(e);
  return (CLAVE ? t.split(CLAVE).join('…') : t).replace(/sk_[a-z0-9]+/gi, '…').replace(/tr_[a-z0-9]{20,}/gi, '…');
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const URL_BASE = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(URL_BASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const p = await req.json().catch(() => ({}));
  const { action, id } = p as { action?: string; id?: string };
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };

  // ---------- Quién llama ----------
  let quien: 'reloj' | 'carga' | 'admin';
  let dia = '';
  if (req.headers.get('x-sync-key')) {
    if ((await db.rpc('cron_key_ok', { p_key: req.headers.get('x-sync-key') })).data !== true) return json({ error: 'Sin permisos' }, 403);
    quien = 'reloj';
  } else if (req.headers.get('x-permiso')) {
    dia = (await db.rpc('trial_permiso_dia', { p_permiso: req.headers.get('x-permiso') })).data ?? '';
    if (!dia) return json({ error: 'El permiso no existe o venció.' }, 403);
    quien = 'carga';
  } else {
    const { data: u } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''));
    if (!u?.user) return json({ error: 'Sin permisos' }, 401);
    const { data: yo } = await db.from('profiles').select('role, active, must_change_password').eq('id', u.user.id).maybeSingle();
    if (!yo || yo.role !== 'superadmin' || !yo.active || yo.must_change_password) return json({ error: 'Sin permisos' }, 403);
    quien = 'admin';
  }
  const puede: Record<string, string[]> = { reloj: ['reloj', 'comprobar'], carga: ['archivos', 'cargar'], admin: ['estado', 'subir', 'reintentar_respuesta'] };
  if (!puede[quien].includes(action ?? '')) return json({ error: 'Acción desconocida' }, 400);

  try {
    // ---------- La carga diaria ----------
    if (action === 'archivos') {
      const lista = (Array.isArray(p.archivos) ? p.archivos : []) as { clave: string; tipo: string; nombre: string }[];
      if (!lista.length || lista.length > 15) return json({ error: 'Mandá de 1 a 15 archivos.' }, 400);
      const salida = [];
      for (const a of lista) {
        const ext = { video: 'mp4', portada: /\.png$/i.test(a.nombre) ? 'png' : 'jpg', lead: 'pdf' }[a.tipo];
        if (!ext) return json({ error: `Tipo desconocido: ${a.tipo}` }, 400);
        const bucket = a.tipo === 'lead' ? 'lead-magnets' : 'trial-reels';
        const base = a.nombre.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 50) || 'archivo';
        const path = `${dia}/${base}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
        const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
        if (error) throw new Error(`No pude preparar la subida: ${error.message}`);
        salida.push({ clave: a.clave, path, subir_a: data.signedUrl, ...(a.tipo === 'lead' ? { link: db.storage.from(bucket).getPublicUrl(path).data.publicUrl } : {}) });
      }
      return json({ dia, archivos: salida });
    }
    if (action === 'cargar') return json(await rpc('trial_cargar', { p_permiso: req.headers.get('x-permiso'), p: { tema: p.tema, reels: p.reels } }));

    // ---------- Instagram ----------
    const { data: cuentas } = await db.from('social_accounts').select('id, username, needs_reconnection').eq('platform', 'instagram').eq('visible', true);
    const cuenta = cuentas?.length === 1 ? cuentas[0] : null;
    if (action === 'estado') return json({ clave: CLAVE !== '', cuenta: cuenta?.username ?? null, cuentas: cuentas?.length ?? 0, reconectar: cuenta?.needs_reconnection ?? false });
    const impide = !CLAVE ? 'Falta cargar ZERNIO_API_KEY en los secretos de Supabase.' : !cuenta ? (cuentas?.length ? 'Hay más de una cuenta de Instagram prendida: dejá una sola en Métricas > Cuentas.' : 'No hay una cuenta de Instagram prendida en Métricas > Cuentas.') : '';
    if (impide) {
      if (quien === 'reloj') console.error('trial-reels:', impide);
      return json({ error: impide }, 409);
    }
    const { data: conf } = await db.from('trial_config').select('graduacion').single();
    const a: Ajustes = { cuenta: cuenta!.id, usuario: cuenta!.username ?? null, graduacion: conf?.graduacion };
    const z = cliente(CLAVE);
    const base: Base = {
      avance: async (pid, x) => { await rpc('trial_avance', { p_piece: pid, p: x }); },
      link: async (path) => {
        const { data, error } = await db.storage.from('trial-reels').createSignedUrl(path, 3600);
        if (error) throw new Error('No encontré el video guardado.');
        return data.signedUrl;
      },
      palabra: async (pid) => {
        const { data } = await db.from('content_pieces').select('title, keyword').eq('id', pid).single();
        return { titulo: data?.title ?? '', palabra: data?.keyword ?? '' };
      },
    };
    const una = async (pid: string) => (await db.from('content_trials').select('*').eq('piece_id', pid).maybeSingle()).data as Fila | null;
    /** Instagram tarda en procesar: se espera un rato acá, y si no llegó lo sigue el reloj. */
    const esperar = async (pid: string, veces: number) => {
      for (let i = 0; i < veces; i++) {
        await new Promise((r) => setTimeout(r, 8000));
        const f = await una(pid);
        if (!f || f.subida !== 'subiendo') break;
        if (await seguir(f, a, z, base) !== 'espera') break;
      }
      const f = await una(pid);
      if (f?.subida === 'subida' && f.respuesta === 'zernio' && f.respuesta_estado === 'lista') await contestar(f, a, z, base);
    };

    if (action === 'subir') {
      const [f] = (await rpc('trial_tomar', { p_piece: id })) as Fila[];
      if (!f) return json({ error: 'No se tomó: ya se está subiendo, ya subió o no está programada.' }, 409);
      if (await subir(f, a, z, base) === 'enviada') await esperar(f.piece_id, 5);
      const r = await una(f.piece_id);
      return json({ subida: r?.subida, error: (r as unknown as { subida_error?: string })?.subida_error ?? null });
    }
    if (action === 'reintentar_respuesta') {
      const f = id ? await una(id) : null;
      if (!f || f.subida !== 'subida' || f.respuesta !== 'zernio' || f.respuesta_estado === 'activa') return json({ error: 'Esa respuesta no se puede reintentar.' }, 409);
      return json({ respuesta: await contestar(f, a, z, base) });
    }

    if (action === 'comprobar') {
      const f = id ? await una(id) : null;
      if (!f?.video_path) return json({ error: 'Esa pieza no tiene video.' }, 404);
      const video = await z.archivo(await base.link(f.video_path), `prueba-${f.piece_id}.mp4`, 'video/mp4');
      const portada = f.portada_path ? await z.archivo(await base.link(f.portada_path), `prueba-${f.piece_id}.jpg`, f.portada_path.endsWith('.png') ? 'image/png' : 'image/jpeg') : null;
      const publicacion = await z.validar(cuerpo({ descripcion: f.descripcion, video, portada, portada_ms: f.portada_ms, graduacion: a.graduacion, cuenta: a.cuenta })).catch((e) => limpio(e));
      const contesta = f.respuesta !== 'zernio' ? null : await z.probarRespuesta(respuesta({
        nombre: 'Prueba, se borra sola', cuenta: a.cuenta, usuario: a.usuario, red_id: '17999999999999999', palabra: `zz${crypto.randomUUID()}`, link: f.lead_url ?? '', textos: f.textos,
      })).catch((e) => limpio(e));
      return json({ publicacion, respuesta: contesta });
    }

    // reloj: primero lo que quedó a medias, después una nueva.
    const hecho: string[] = [];
    const { data: enCurso } = await db.from('content_trials').select('*').eq('subida', 'subiendo').limit(10);
    for (const f of (enCurso ?? []) as Fila[]) hecho.push(`sigue:${await seguir(f, a, z, base)}`);
    const { data: sinRespuesta } = await db.from('content_trials').select('*').eq('subida', 'subida').eq('respuesta', 'zernio').eq('respuesta_estado', 'lista').lt('respuesta_intentos', 6).limit(10);
    for (const f of (sinRespuesta ?? []) as Fila[]) hecho.push(`respuesta:${await contestar(f, a, z, base)}`);
    const [f] = (await rpc('trial_tomar', {})) as Fila[];
    if (f) {
      const r = await subir(f, a, z, base);
      hecho.push(`nueva:${r}`);
      if (r === 'enviada') await esperar(f.piece_id, 5);
    }
    return json({ ok: true, hecho });
  } catch (e) {
    const error = limpio(e);
    console.error('trial-reels:', error);
    return json({ error }, 500);
  }
});
