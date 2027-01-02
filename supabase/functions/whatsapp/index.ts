// Edge Function: los chats de WhatsApp del número de la empresa adentro del admin, por Zernio.
//
//   Aviso de Zernio (firmado, sin sesión):
//   POST ?aviso=1                                       mensajes, entregas, vistos, fallas y reacciones, al instante
//   Con sesión de superadmin o de un setter habilitado:
//   POST { action: 'enviar', chat, clave, texto, adjunto?: { path, tipo, nombre? }, responde_a?, plantilla?: { nombre, idioma, variables } }
//   POST { action: 'plantillas' } · { action: 'visto', chat } · { action: 'reaccionar', chat, mensaje, emoji } · { action: 'media', chat, mensaje, i }
//   POST { action: 'adjunto', tipo }                    link para subir una foto, un video, un audio o un PDF
//   Con sesión de superadmin:
//   POST { action: 'estado' } · { action: 'conectar', cuenta } · { action: 'pausar', pausa }
//   Con x-sync-key (pg_cron):
//   POST { action: 'reloj' }                            sigue la importación y trae lo que se haya perdido
//
// Secrets: ZERNIO_WA_API_KEY (si no está, usa ZERNIO_DM_API_KEY o ZERNIO_API_KEY). No sale de acá.
// Deploy: supabase functions deploy whatsapp --no-verify-jwt (el permiso se valida acá adentro).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { cliente, ZernioError, type Fila, type Plantilla, type Zernio } from './zernio.ts';
import { chatDe, firmaOk, interpretar, mensajeDe, secretoNuevo } from './motor.ts';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };
const CLAVE = (Deno.env.get('ZERNIO_WA_API_KEY') || Deno.env.get('ZERNIO_DM_API_KEY') || Deno.env.get('ZERNIO_API_KEY') || '').trim();
const URL_BASE = Deno.env.get('SUPABASE_URL')!;
const EVENTOS = ['message.received', 'message.sent', 'message.delivered', 'message.read', 'message.failed', 'message.edited', 'message.deleted', 'reaction.received'];
const BUCKET = 'wa-adjuntos';
const cors = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const limpio = (e: unknown) => {
  const t = e instanceof Error ? e.message : String(e);
  return (CLAVE ? t.split(CLAVE).join('…') : t).replace(/(sk|whsec)_[A-Za-z0-9+/=]+/g, '…').slice(0, 300);
};
const db = createClient(URL_BASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const rpc = async <T = unknown>(fn: string, args: Fila = {}): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};
const z = cliente(CLAVE);
/** Para lo que corre solo: no le saca lugar al equipo. */
const deFondo = (hasta: number) => cliente(CLAVE, fetch, { reserva: 20, hasta });
const sinCupo = (e: unknown) => e instanceof ZernioError && e.status === 429;
interface Config { cuenta_id: string | null; numero: string | null; estado: string; importado: number; cursor_importacion: string | null; sincronizado_en: string | null }
const config = async () => {
  const { data, error } = await db.from('wa_config').select('*').single();
  if (error) throw new Error(error.message);
  return data as Config;
};
const anotarConfig = async (x: Fila) => { const { error } = await db.from('wa_config').update(x).eq('id', true); if (error) throw new Error(error.message); };

// ---------- Archivos ----------
const EXT: Record<string, [string, string]> = {
  'image/jpeg': ['jpg', 'image'], 'image/png': ['png', 'image'], 'image/webp': ['webp', 'sticker'], 'video/mp4': ['mp4', 'video'], 'video/3gpp': ['3gp', 'video'],
  'audio/ogg': ['ogg', 'audio'], 'audio/mpeg': ['mp3', 'audio'], 'audio/mp4': ['m4a', 'audio'], 'audio/aac': ['aac', 'audio'], 'audio/amr': ['amr', 'audio'],
  'application/pdf': ['pdf', 'file'],
};
/** WhatsApp borra lo que llega a los pocos días: se baja una vez y queda en el bucket. Devuelve dónde quedó, o null si ya no está. */
async function guardarArchivo(chat: string, msg: string, a: { url?: string | null; i: number }, url: string | null = a.url ?? null): Promise<string | null> {
  if (!url) return null;
  const b = await z.bajar(url);
  if (!b) return null;
  const path = `entrantes/${chat}/${msg.replace(/[^A-Za-z0-9_-]/g, '_').slice(-80)}-${a.i}.${EXT[b.tipo]?.[0] ?? 'bin'}`;
  const { error } = await db.storage.from(BUCKET).upload(path, b.bytes, { contentType: b.tipo, upsert: true });
  if (error) throw new Error(`No pude guardar el archivo: ${error.message}`);
  await rpc('wa_adjunto_guardado', { p_msg: msg, p_i: a.i, p_path: path });
  return path;
}
function guardarArchivos(chat: string, m: Fila) {
  for (const a of (m.adjuntos as { url: string | null; i: number }[]) ?? []) {
    if (a.url) EdgeRuntime.waitUntil(guardarArchivo(chat, String(m.id), a).catch((e) => console.error('whatsapp: archivo', limpio(e))));
  }
}

// ---------- Entrar mensajes ----------
/** Trae un chat entero desde Zernio. `importando`: lo viejo entra como ya visto. */
async function traer(z: Zernio, cuenta: string, c: Fila, importando: boolean) {
  const chat = chatDe(c, cuenta);
  if (!chat) return;
  const ms: Fila[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 5; i++) {
    const { filas, sigue } = await z.mensajes(cuenta, String(chat.id), cursor);
    ms.push(...filas.map(mensajeDe).filter((m): m is Fila => m !== null));
    if (!sigue || !importando) break;
    cursor = sigue;
  }
  await rpc('wa_anotar', { p_conv: { ...chat, ...(importando ? { visto_en: new Date().toISOString() } : {}) }, p_msgs: ms });
}

/** De a cinco a la vez. Un chat que falla no frena a los demás; si falla todo, o es la clave o el límite, se corta y se ve. */
async function traerTodos(z: Zernio, cuenta: string, filas: Fila[], importando: boolean) {
  let fallas = 0;
  for (let i = 0; i < filas.length; i += 5) {
    for (const r of await Promise.allSettled(filas.slice(i, i + 5).map((c) => traer(z, cuenta, c, importando)))) {
      if (r.status === 'fulfilled') continue;
      const e = r.reason;
      if (!(e instanceof ZernioError) || [0, 401, 402, 403, 429].includes(e.status) || e.codigo === 'unknown_field' || ++fallas === filas.length) throw e;
      console.error('whatsapp: un chat no entró', limpio(e));
    }
  }
}

async function aviso(req: Request) {
  const crudo = await req.text();
  const w = await rpc<{ secreto: string } | null>('wa_webhook_dato');
  if (!w || !(await firmaOk({ id: req.headers.get('webhook-id'), fecha: req.headers.get('webhook-timestamp'), firma: req.headers.get('webhook-signature') }, crudo, w.secreto))) return json({ error: 'Firma inválida' }, 401);
  const e = JSON.parse(crudo) as Fila;
  const cfg = await config();
  if (!cfg.cuenta_id || cfg.estado === 'pausada' || cfg.estado === 'sin_conectar') return json({ ok: true });
  const id = req.headers.get('webhook-id')!;
  if (!(await rpc<boolean>('wa_evento_nuevo', { p_id: id }))) return json({ ok: true, repetido: true });
  try {
    const p = interpretar(e, cfg.cuenta_id);
    if (p.tipo === 'mensaje') {
      const conv = String(p.chat.id);
      const { data: ya } = await db.from('wa_conversaciones').select('id, nombre').eq('id', conv).maybeSingle();
      await rpc('wa_anotar', { p_conv: p.chat, p_msgs: [p.mensaje] });
      if (p.mensaje.de === 'lead') guardarArchivos(conv, p.mensaje);
      // De alguien nuevo puede faltar el nombre: se pide después de contestar el aviso.
      if (!ya?.nombre && !p.chat.nombre) EdgeRuntime.waitUntil(deFondo(0).chat(cfg.cuenta_id, conv).then((c) => { const d = chatDe({ ...c, id: conv }, cfg.cuenta_id!); return d ? rpc('wa_anotar', { p_conv: d }) : null; }).catch((x) => console.error('whatsapp: perfil', limpio(x))));
    } else if (p.tipo === 'cambio') await rpc('wa_cambio', { p_msg: p.id, p: p.cambio });
    return json({ ok: true });
  } catch (x) {
    // Se suelta para que el reintento de Zernio lo vuelva a tomar.
    await rpc('wa_evento_soltar', { p_id: id }).catch(() => undefined);
    console.error('whatsapp: aviso', limpio(x));
    return json({ error: 'No se pudo guardar' }, 500);
  }
}

async function importar(cfg: Config, hasta: number) {
  const z = deFondo(hasta);
  let cursor = cfg.cursor_importacion, hechos = cfg.importado;
  while (Date.now() < hasta) {
    const { filas, sigue } = await z.chats(cfg.cuenta_id!, cursor, null, 10);
    await traerTodos(z, cfg.cuenta_id!, filas, true);
    hechos += filas.length;
    cursor = sigue;
    // Hasta 500 chats de los que ya había: lo más viejo no hace falta para trabajar.
    const listo = !sigue || !filas.length || hechos >= 500;
    await anotarConfig({ aviso: null, importado: hechos, cursor_importacion: listo ? null : cursor, ...(listo ? { estado: 'conectada', sincronizado_en: new Date().toISOString() } : {}) });
    if (listo) return;
  }
}
async function repasar(cfg: Config, tope: number) {
  const z = deFondo(tope);
  const desde = new Date(Date.parse(cfg.sincronizado_en ?? new Date().toISOString()) - 10 * 60_000).toISOString();
  let hasta = new Date().toISOString(), cursor: string | null = null;
  for (let i = 0; i < 4; i++) {
    const { filas, sigue } = await z.chats(cfg.cuenta_id!, cursor, desde);
    // Casi todo entró por el aviso: solo se piden los mensajes de los chats que tienen algo más nuevo que lo guardado.
    const { data: guardados } = await db.from('wa_conversaciones').select('id, ultimo_en').in('id', filas.map((c) => String(c.id)));
    const ultimos = new Map<string, number>((guardados ?? []).map((g) => [g.id as string, Date.parse((g.ultimo_en as string | null) ?? '')]));
    const alDia = (c: Fila) => Date.parse(String(c.updatedTime ?? '')) - (ultimos.get(String(c.id)) ?? NaN) < 2000;
    for (const c of filas.filter(alDia)) { const d = chatDe(c, cfg.cuenta_id!); if (d) await rpc('wa_anotar', { p_conv: d }); }
    await traerTodos(z, cfg.cuenta_id!, filas.filter((c) => !alDia(c)), false);
    if (!sigue) break;
    cursor = sigue;
    const ultimo = filas.at(-1)?.updatedAt;
    if (i === 3 && typeof ultimo === 'string') hasta = ultimo;
  }
  await anotarConfig({ sincronizado_en: hasta, aviso: null });
}

// ---------- Quién llama ----------
async function permiso(req: Request): Promise<{ id: string; admin: boolean } | null> {
  const { data: u } = await db.auth.getUser((req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''));
  if (!u?.user) return null;
  const [{ data: yo }, { data: rep }] = await Promise.all([
    db.from('profiles').select('role, active, must_change_password').eq('id', u.user.id).maybeSingle(),
    db.from('sales_reps').select('setter_status').eq('profile_id', u.user.id).maybeSingle(),
  ]);
  if (!yo?.active || yo.must_change_password) return null;
  if (yo.role === 'superadmin') return { id: u.user.id, admin: true };
  return ['activo', 'pausado'].includes(rep?.setter_status ?? '') ? { id: u.user.id, admin: false } : null;
}
/** El texto de la plantilla con los datos puestos, para que en el chat se vea lo que le llegó. */
const armar = (texto: string, vars: string[]) => { let i = 0; return texto.replace(/\{\{\s*[^}]+\s*\}\}/g, (m) => vars[i++] ?? m); };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    if (new URL(req.url).searchParams.get('aviso')) return await aviso(req);
    const p = (await req.json().catch(() => ({}))) as Fila;
    const accion = String(p.action ?? '');

    // ---------- El reloj ----------
    if (req.headers.get('x-sync-key')) {
      if (!(await rpc<boolean>('cron_key_ok', { p_key: req.headers.get('x-sync-key') }))) return json({ error: 'Sin permisos' }, 403);
      if (accion !== 'reloj') return json({ error: 'Acción desconocida' }, 400);
      const cfg = await config();
      if (!CLAVE || !cfg.cuenta_id) return json({ ok: true });
      const hasta = Date.now() + 90_000;
      try {
        if (cfg.estado === 'importando') await importar(cfg, hasta); else if (cfg.estado === 'conectada') await repasar(cfg, hasta);
      } catch (e) {
        // Sin cupo por este minuto: sigue en la próxima vuelta, desde donde quedó.
        if (!sinCupo(e)) { await anotarConfig({ aviso: limpio(e) }); throw e; }
      }
      return json({ ok: true });
    }

    const yo = await permiso(req);
    if (!yo) return json({ error: 'Sin permisos' }, 403);
    if (['estado', 'conectar', 'pausar'].includes(accion) && !yo.admin) return json({ error: 'Sin permisos' }, 403);
    const cfg = await config();

    if (accion === 'estado') {
      const cuentas = CLAVE ? await z.cuentas().catch((e) => { throw new Error(limpio(e)); }) : [];
      return json({ clave: CLAVE !== '', cuentas: cuentas.map((c) => ({ id: c.id, numero: c.displayName ?? c.username ?? null, nombre: (c.metadata as Fila | undefined)?.verifiedName ?? null })) });
    }
    if (accion === 'conectar') {
      if (!CLAVE) return json({ error: 'Falta cargar ZERNIO_WA_API_KEY en los secretos de Supabase.' }, 409);
      const cuenta = (await z.cuentas()).find((c) => c.id === p.cuenta);
      if (!cuenta) return json({ error: 'Ese número no está en Zernio.' }, 404);
      const w = await rpc<{ webhook_id: string | null; secreto: string } | null>('wa_webhook_dato');
      if (w?.webhook_id) await z.webhookActivo(w.webhook_id, true, String(cuenta.id));
      else {
        // El secreto se guarda antes: si se corta en el medio, el próximo intento usa el mismo.
        const secreto = w?.secreto ?? secretoNuevo();
        await rpc('wa_webhook_guardar', { p_webhook: null, p_secreto: secreto });
        await rpc('wa_webhook_guardar', { p_webhook: await z.crearWebhook(`${URL_BASE}/functions/v1/whatsapp?aviso=1`, secreto, EVENTOS, String(cuenta.id), crypto.randomUUID()), p_secreto: secreto });
      }
      const nueva = { cuenta_id: String(cuenta.id), numero: (cuenta.displayName as string) ?? (cuenta.username as string) ?? null, nombre: ((cuenta.metadata as Fila | undefined)?.verifiedName as string) ?? null, estado: 'importando', importado: 0, cursor_importacion: null, aviso: null };
      await anotarConfig(nueva);
      EdgeRuntime.waitUntil(importar({ ...cfg, ...nueva }, Date.now() + 100_000).catch((e) => (sinCupo(e) ? undefined : anotarConfig({ aviso: limpio(e) }))));
      return json({ ok: true });
    }
    if (accion === 'pausar') {
      const w = await rpc<{ webhook_id: string | null } | null>('wa_webhook_dato');
      if (w?.webhook_id) await z.webhookActivo(w.webhook_id, p.pausa !== true);
      await anotarConfig({ estado: p.pausa === true ? 'pausada' : 'conectada' });
      return json({ ok: true });
    }
    if (accion === 'plantillas') {
      if (!cfg.cuenta_id) return json({ plantillas: [] });
      return json({ plantillas: await z.plantillas(cfg.cuenta_id) });
    }

    // ---------- Los chats ----------
    if (accion === 'adjunto') {
      const [ext] = EXT[String(p.tipo)] ?? [];
      if (!ext || String(p.tipo) === 'image/webp') return json({ error: 'WhatsApp acepta fotos JPG o PNG, videos MP4, audios (OGG, MP3, M4A, AAC) y PDF.' }, 400);
      const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(`${yo.id}/${crypto.randomUUID()}.${ext}`);
      if (error) throw new Error('No pude preparar la subida.');
      return json({ path: data.path, token: data.token, tipo: EXT[String(p.tipo)][1] });
    }
    const chat = String(p.chat ?? '');
    const { data: c } = await db.from('wa_conversaciones').select('id, cuenta_id').eq('id', chat).maybeSingle();
    if (!c || c.cuenta_id !== cfg.cuenta_id) return json({ error: 'Ese chat ya no está.' }, 404);

    if (accion === 'enviar') {
      if (cfg.estado === 'pausada') return json({ error: 'WhatsApp está en pausa.' }, 409);
      if (!/^[0-9a-f-]{36}$/i.test(String(p.clave))) return json({ error: 'Falta la clave del envío.' }, 400);
      const a = p.adjunto as { path?: string; tipo?: string; nombre?: string } | undefined;
      const pl = p.plantilla as { nombre?: string; idioma?: string; variables?: unknown[] } | undefined;
      let plantilla: Plantilla | null = null, texto = String(p.texto ?? '');
      if (pl?.nombre) {
        // La plantilla se busca de nuevo: lo que sale es lo que Meta aprobó, y el texto que queda en el chat es ese.
        const t = (await z.plantillas(cfg.cuenta_id!)).find((x) => x.nombre === pl.nombre && x.idioma === pl.idioma);
        if (!t) return json({ error: 'Esa plantilla ya no está aprobada.' }, 409);
        const variables = (pl.variables ?? []).map((v) => String(v ?? '').trim());
        if (variables.length !== t.variables || variables.some((v) => !v)) return json({ error: `Completá ${t.variables === 1 ? 'el dato' : `los ${t.variables} datos`} de la plantilla.` }, 400);
        plantilla = { nombre: t.nombre, idioma: t.idioma, variables };
        texto = armar(t.texto, variables);
      }
      let adjuntos: Fila[] = [];
      if (a?.path && !plantilla) {
        if (!a.path.startsWith(`${yo.id}/`) || !['image', 'video', 'audio', 'file'].includes(a.tipo ?? '')) return json({ error: 'Ese archivo no es válido.' }, 400);
        const { data, error } = await db.storage.from(BUCKET).createSignedUrl(a.path, 7 * 86_400);
        if (error) return json({ error: 'No encontré el archivo que subiste.' }, 404);
        adjuntos = [{ tipo: a.tipo, url: data.signedUrl, path: a.path, nombre: a.nombre ?? null, i: 0 }];
      }
      const t = await rpc<{ nuevo: boolean; id: string }>('wa_envio_tomar', { p_usuario: yo.id, p_conv: chat, p_clave: p.clave, p_texto: texto, p_adjuntos: adjuntos, p_responde: p.responde_a ?? null, p_plantilla: plantilla?.nombre ?? null });
      if (!t.nuevo) return json({ ok: true, id: t.id });
      // Lo que se manda sale de la base: un reintento con la misma clave manda exactamente lo mismo.
      const { data: m } = await db.from('wa_mensajes').select('texto, adjuntos, responde_a').eq('clave', p.clave).single();
      const adj = (m!.adjuntos as { tipo: string; url: string; nombre?: string }[])[0] ?? null;
      try {
        const id = await z.enviar({ conversacion: chat, texto: plantilla ? '' : m!.texto, adjunto: adj, responde_a: m!.responde_a, plantilla }, String(p.clave));
        await rpc('wa_envio_listo', { p_clave: p.clave, p_id: id });
        return json({ ok: true, id });
      } catch (e) {
        const x = e as ZernioError;
        const error = x instanceof ZernioError && !x.seguro ? 'Se cortó antes de confirmar. Tocá reintentar: no se manda dos veces.' : limpio(e);
        await rpc('wa_envio_listo', { p_clave: p.clave, p_id: null, p_error: error });
        return json({ error, codigo: x.codigo ?? null }, 409);
      }
    }
    if (accion === 'visto') {
      await z.visto(c.cuenta_id, chat).catch((e) => console.error('whatsapp: visto', limpio(e)));
      return json({ ok: true });
    }
    const { data: m } = await db.from('wa_mensajes').select('id, adjuntos').eq('id', String(p.mensaje ?? '')).eq('conversacion_id', chat).maybeSingle();
    if (!m) return json({ error: 'Ese mensaje ya no está.' }, 404);
    if (accion === 'reaccionar') {
      const emoji = typeof p.emoji === 'string' && p.emoji.length <= 16 ? p.emoji : null;
      await z.reaccion(c.cuenta_id, chat, m.id, emoji);
      await rpc('wa_cambio', { p_msg: m.id, p: { reaccion_de: 'equipo', emoji: emoji ?? '' } });
      return json({ ok: true });
    }
    if (accion === 'media') {
      const i = Number(p.i), a = (m.adjuntos as { i?: number; path?: string; url?: string | null }[]).find((x) => x.i === i);
      if (!a) return json({ error: 'Ese archivo ya no está.' }, 404);
      // Si todavía no se guardó, se baja ahora: primero con el link que vino, y si venció, con uno nuevo.
      const path = a.path ?? (await guardarArchivo(chat, m.id, { i, url: a.url }).catch(() => null))
        ?? (await guardarArchivo(chat, m.id, { i }, await z.media(c.cuenta_id, chat, m.id, i).catch(() => null)).catch(() => null));
      const url = path ? (await db.storage.from(BUCKET).createSignedUrl(path, 3600)).data?.signedUrl ?? null : null;
      return url ? json({ url }) : json({ error: 'WhatsApp ya no tiene ese archivo.' }, 404);
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    const error = limpio(e);
    console.error('whatsapp:', error);
    return json({ error }, 500);
  }
});
