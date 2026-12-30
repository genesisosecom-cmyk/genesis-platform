// Edge Function: los mensajes directos de Instagram adentro del admin, por Zernio.
//
//   Aviso de Zernio (firmado, sin sesión):
//   POST ?aviso=1                                       mensajes, vistos, reacciones y comentarios, al instante
//   Con sesión de superadmin o de un setter habilitado:
//   POST { action: 'enviar', chat, clave, texto, adjunto?: { path, tipo }, responde_a? }
//   POST { action: 'visto', chat } · { action: 'reaccionar', chat, mensaje, emoji } · { action: 'media', chat, mensaje, i }
//   POST { action: 'adjunto', nombre, tipo }            link para subir una foto, un video o un audio
//   Con sesión de superadmin:
//   POST { action: 'estado' } · { action: 'conectar', cuenta } · { action: 'pausar', pausa } · { action: 'analizar', chat } · { action: 'semana', semana }
//   Con x-sync-key (pg_cron):
//   POST { action: 'reloj' }                            sigue la importación, trae lo que se haya perdido y analiza
//   POST { action: 'semana' }
//
// Secrets: ZERNIO_DM_API_KEY (si no está, usa ZERNIO_API_KEY) y ANTHROPIC_API_KEY. No salen de acá.
// Deploy: supabase functions deploy dm-instagram --no-verify-jwt (el permiso se valida acá adentro).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk@1.22.0';
import { cliente, ZernioError, type Fila, type Zernio } from './zernio.ts';
import { chatDe, firmaOk, interpretar, mensajeDe, secretoNuevo } from './motor.ts';
import { CHAT_SCHEMA, INSTRUCCIONES, pedido, revisar, revisarSemana, SEMANA, SEMANA_SCHEMA, type Mensaje, type Resultado, type Script, type Semana } from './ia.ts';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void };
const CLAVE = (Deno.env.get('ZERNIO_DM_API_KEY') || Deno.env.get('ZERNIO_API_KEY') || '').trim();
const MODELO = Deno.env.get('DM_MODELO') || 'claude-opus-5-5';
const URL_BASE = Deno.env.get('SUPABASE_URL')!;
const EVENTOS = ['conversation.started', 'message.received', 'message.sent', 'message.read', 'message.edited', 'message.deleted', 'reaction.received', 'conversation.control_changed', 'comment.received'];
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
/** Para lo que corre solo: no le saca lugar al setter ni a los reels. */
const deFondo = (hasta: number) => cliente(CLAVE, fetch, { reserva: 20, hasta });
const sinCupo = (e: unknown) => e instanceof ZernioError && e.status === 429;
interface Config { cuenta_id: string | null; usuario: string | null; estado: string; importado: number; cursor_importacion: string | null; sincronizado_en: string | null }
const config = async () => {
  const { data, error } = await db.from('dm_config').select('*').single();
  if (error) throw new Error(error.message);
  return data as Config;
};
const anotarConfig = async (x: Fila) => { const { error } = await db.from('dm_config').update(x).eq('id', true); if (error) throw new Error(error.message); };

// ---------- Entrar mensajes ----------
/** Trae un chat entero desde Zernio. `importando`: lo viejo entra como ya visto. */
async function traer(z: Zernio, cuenta: string, c: Fila, importando: boolean) {
  const chat = chatDe(c, cuenta);
  if (!chat) return;
  const ms: Fila[] = [];
  let cursor: string | null = null;
  // Hasta 500 mensajes por chat, que es lo que Zernio guarda de lo viejo.
  for (let i = 0; i < 5; i++) {
    const { filas, sigue } = await z.mensajes(cuenta, String(chat.id), cursor);
    ms.push(...filas.map(mensajeDe).filter((m): m is Fila => m !== null));
    if (!sigue || !importando) break;
    cursor = sigue;
  }
  await rpc('dm_anotar', { p_conv: { ...chat, ...(importando ? { visto_en: new Date().toISOString() } : {}) }, p_msgs: ms });
}

/** De a cinco a la vez: rápido, y sin pasarse del límite de pedidos. Un chat que falla no frena a los demás; si falla todo, o es la clave o el límite, se corta y se ve. */
async function traerTodos(z: Zernio, cuenta: string, filas: Fila[], importando: boolean) {
  let fallas = 0;
  for (let i = 0; i < filas.length; i += 5) {
    for (const r of await Promise.allSettled(filas.slice(i, i + 5).map((c) => traer(z, cuenta, c, importando)))) {
      if (r.status === 'fulfilled') continue;
      const e = r.reason;
      if (!(e instanceof ZernioError) || [0, 401, 402, 403, 429].includes(e.status) || e.codigo === 'unknown_field' || ++fallas === filas.length) throw e;
      console.error('dm-instagram: un chat no entró', limpio(e));
    }
  }
}

async function aviso(req: Request) {
  const crudo = await req.text();
  const w = await rpc<{ secreto: string } | null>('dm_webhook_dato');
  if (!w || !(await firmaOk({ id: req.headers.get('webhook-id'), fecha: req.headers.get('webhook-timestamp'), firma: req.headers.get('webhook-signature') }, crudo, w.secreto))) return json({ error: 'Firma inválida' }, 401);
  const e = JSON.parse(crudo) as Fila;
  const cfg = await config();
  if (!cfg.cuenta_id || cfg.estado === 'pausada' || cfg.estado === 'sin_conectar') return json({ ok: true });
  const id = req.headers.get('webhook-id')!;
  if (!(await rpc<boolean>('dm_evento_nuevo', { p_id: id }))) return json({ ok: true, repetido: true });
  try {
    const p = interpretar(e, cfg.cuenta_id);
    if (p.tipo === 'mensaje') {
      const conv = String(p.chat.id);
      const { data: ya } = await db.from('dm_conversaciones').select('id, usuario, otra_app').eq('id', conv).maybeSingle();
      await rpc('dm_anotar', { p_conv: { ...p.chat, ...(p.standby === null ? {} : { otra_app: p.standby }) }, p_msgs: [p.mensaje] });
      if (p.standby !== null) await db.from('dm_config').update({ otra_app: p.standby }).eq('id', true).neq('otra_app', p.standby);
      // De alguien nuevo faltan la foto, el usuario y si sigue la cuenta: se piden después de contestar el aviso.
      if (!ya?.usuario) EdgeRuntime.waitUntil(deFondo(0).chat(cfg.cuenta_id, conv).then((c) => { const d = chatDe({ ...c, id: conv }, cfg.cuenta_id!); return d ? rpc('dm_anotar', { p_conv: d }) : null; }).catch((x) => console.error('dm-instagram: perfil', limpio(x))));
    } else if (p.tipo === 'cambio') await rpc('dm_cambio', { p_msg: p.id, p: p.cambio });
    else if (p.tipo === 'comentario') await rpc('dm_comentario', { p: p.comentario });
    else if (p.tipo === 'control') await db.from('dm_conversaciones').update({ otra_app: p.otra }).eq('id', p.chat);
    return json({ ok: true });
  } catch (x) {
    // Se suelta para que el reintento de Zernio lo vuelva a tomar.
    await rpc('dm_evento_soltar', { p_id: id }).catch(() => undefined);
    console.error('dm-instagram: aviso', limpio(x));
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
    const listo = !sigue || !filas.length;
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
    const { data: guardados } = await db.from('dm_conversaciones').select('id, ultimo_en').in('id', filas.map((c) => String(c.id)));
    const ultimos = new Map<string, number>((guardados ?? []).map((g) => [g.id as string, Date.parse((g.ultimo_en as string | null) ?? '')]));
    const alDia = (c: Fila) => Date.parse(String(c.updatedTime ?? '')) - (ultimos.get(String(c.id)) ?? NaN) < 2000;
    for (const c of filas.filter(alDia)) { const d = chatDe(c, cfg.cuenta_id!); if (d) await rpc('dm_anotar', { p_conv: d }); }
    await traerTodos(z, cfg.cuenta_id!, filas.filter((c) => !alDia(c)), false);
    if (!sigue) break;
    cursor = sigue;
    // Vienen del cambio más viejo al más nuevo: si quedan páginas, la próxima vuelta sigue desde donde llegó.
    const ultimo = filas.at(-1)?.updatedAt;
    if (i === 3 && typeof ultimo === 'string') hasta = ultimo;
  }
  await anotarConfig({ sincronizado_en: hasta, aviso: null });
}

// ---------- IA ----------
let anthropic: Anthropic | null = null;
async function preguntar<T>(sistema: string, texto: string, schema: Fila, effort: 'medium' | 'high') {
  if (!Deno.env.get('ANTHROPIC_API_KEY')) throw new Error('Falta cargar ANTHROPIC_API_KEY en los secretos de Supabase.');
  anthropic ??= new Anthropic();
  const r = await anthropic.beta.messages.stream({
    model: MODELO, max_tokens: 16_000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', thinking: { type: 'adaptive' },
    output_config: { effort, format: { type: 'json_schema', schema } },
    system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: texto }],
  }).finalMessage();
  if (r.stop_reason !== 'end_turn') throw new Error(r.stop_reason === 'max_tokens' ? 'La respuesta quedó cortada.' : 'La IA no pudo analizar este chat.');
  try {
    return { out: JSON.parse(r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')) as T, modelo: r.model, uso: r.usage };
  } catch {
    throw new Error('La IA contestó algo que no se pudo leer.');
  }
}
async function analizar(conv: string) {
  try {
    const [{ data: a }, { data: ms, error }] = await Promise.all([
      db.from('dm_analisis').select('script:dm_scripts(nombre, pasos, reglas)').eq('conversacion_id', conv).single(),
      db.from('dm_mensajes').select('de, texto, en, adjuntos, historia, borrado').eq('conversacion_id', conv).neq('estado', 'fallo').order('en').limit(1000),
    ]);
    if (error || !ms?.length) throw new Error(error?.message ?? 'Ese chat no tiene mensajes.');
    const script = (a as unknown as { script: Script | null } | null)?.script ?? null;
    const { out, modelo, uso } = await preguntar<Resultado>(INSTRUCCIONES, pedido(ms as Mensaje[], script), CHAT_SCHEMA, 'medium');
    const { resultado, puntaje, cayo_en } = revisar(out, ms as Mensaje[], script);
    const { error: e2 } = await db.from('dm_analisis').update({ estado: 'listo', hasta: ms.at(-1)!.en, puntaje, temperatura: resultado.temperatura, cayo_en, resultado, error: null, modelo, uso, analizado_en: new Date().toISOString() }).eq('conversacion_id', conv);
    if (e2) throw new Error(e2.message);
  } catch (e) {
    await db.from('dm_analisis').update({ estado: 'error', error: limpio(e) }).eq('conversacion_id', conv);
    throw e;
  }
}
const lunes = (en: number) => { const d = new Date(en - 3 * 3_600_000); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))).toISOString().slice(0, 10); };
async function semana(inicio: string) {
  const fin = new Date(Date.parse(inicio) + 6 * 86_400_000).toISOString().slice(0, 10);
  await db.from('dm_resumenes').upsert({ semana: inicio, estado: 'armando', error: null, updated_at: new Date().toISOString() });
  try {
    const [numeros, porScript] = await Promise.all([rpc('dm_metricas', { p_desde: inicio, p_hasta: fin }), rpc<{ versiones: { id: string }[] }>('dm_script_metricas', { p_desde: inicio, p_hasta: fin })]);
    const { data, error } = await db.from('dm_analisis').select('conversacion_id, script_id, puntaje, temperatura, resultado, chat:dm_conversaciones!inner(empezo_en, etapa)').eq('estado', 'listo')
      .gte('chat.empezo_en', `${inicio}T03:00:00Z`).lt('chat.empezo_en', new Date(Date.parse(`${inicio}T03:00:00Z`) + 7 * 86_400_000).toISOString()).limit(150);
    if (error) throw new Error(error.message);
    const chats = (data ?? []).map((x) => ({ id: x.conversacion_id as string, resultado: x.resultado as Resultado, puntaje: x.puntaje, temperatura: x.temperatura, etapa: (x.chat as unknown as { etapa: string }).etapa }));
    if (!chats.length) { await db.from('dm_resumenes').update({ estado: 'listo', chats: 0, resultado: null }).eq('semana', inicio); return; }
    const { data: s } = porScript.versiones[0] ? await db.from('dm_scripts').select('nombre, pasos').eq('id', porScript.versiones[0].id).single() : { data: null };
    const datos = (x: unknown) => JSON.stringify(x).replace(/</g, '\\u003c');
    const texto = `<numeros>${datos(numeros)}</numeros>\n<por_script>${datos(porScript)}</por_script>\n<script_vigente>${s ? datos(s) : 'No hay script cargado: dejá cambios_script vacío.'}</script_vigente>\n<chats>\n${chats.map((c, i) => datos({ chat: i + 1, etapa: c.etapa, puntaje: c.puntaje, ...c.resultado })).join('\n')}\n</chats>`;
    const { out, modelo, uso } = await preguntar<Semana>(SEMANA, texto, SEMANA_SCHEMA, 'high');
    const { error: e2 } = await db.from('dm_resumenes').update({ estado: 'listo', chats: chats.length, resultado: revisarSemana(out, chats, ((s?.pasos ?? []) as { id: string }[]).map((p) => p.id)), modelo, uso, updated_at: new Date().toISOString() }).eq('semana', inicio);
    if (e2) throw new Error(e2.message);
  } catch (e) {
    await db.from('dm_resumenes').update({ estado: 'error', error: limpio(e) }).eq('semana', inicio);
    throw e;
  }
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
const EXT: Record<string, [string, string]> = { 'image/jpeg': ['jpg', 'image'], 'image/png': ['png', 'image'], 'video/mp4': ['mp4', 'video'], 'video/quicktime': ['mov', 'video'], 'audio/mp4': ['m4a', 'audio'], 'audio/x-m4a': ['m4a', 'audio'], 'audio/aac': ['aac', 'audio'], 'audio/wav': ['wav', 'audio'] };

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
      if (accion === 'semana') { await semana(lunes(Date.now() - 7 * 86_400_000)); return json({ ok: true }); }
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
      let analizados = 0;
      while (Date.now() < hasta) {
        const [id] = await rpc<string[]>('dm_analisis_tomar', { p_max: 1 });
        if (!id) break;
        await analizar(id).then(() => analizados++).catch((e) => console.error('dm-instagram: análisis', limpio(e)));
      }
      return json({ ok: true, analizados });
    }

    const yo = await permiso(req);
    if (!yo) return json({ error: 'Sin permisos' }, 403);
    const admin = ['estado', 'conectar', 'pausar', 'analizar', 'semana'];
    if (admin.includes(accion) && !yo.admin) return json({ error: 'Sin permisos' }, 403);
    const cfg = await config();

    if (accion === 'estado') {
      const cuentas = CLAVE ? await z.cuentas().catch((e) => { throw new Error(limpio(e)); }) : [];
      return json({ clave: CLAVE !== '', ia: !!Deno.env.get('ANTHROPIC_API_KEY'), cuentas: cuentas.map((c) => ({ id: c.id, usuario: c.username ?? c.displayName ?? null })) });
    }
    if (accion === 'conectar') {
      if (!CLAVE) return json({ error: 'Falta cargar ZERNIO_DM_API_KEY en los secretos de Supabase.' }, 409);
      const cuenta = (await z.cuentas()).find((c) => c.id === p.cuenta);
      if (!cuenta) return json({ error: 'Esa cuenta no está en Zernio.' }, 404);
      const w = await rpc<{ webhook_id: string | null; secreto: string } | null>('dm_webhook_dato');
      if (w?.webhook_id) await z.webhookActivo(w.webhook_id, true);
      else {
        // El secreto se guarda antes: si se corta en el medio, el próximo intento usa el mismo.
        const secreto = w?.secreto ?? secretoNuevo();
        await rpc('dm_webhook_guardar', { p_webhook: null, p_secreto: secreto });
        await rpc('dm_webhook_guardar', { p_webhook: await z.crearWebhook(`${URL_BASE}/functions/v1/dm-instagram?aviso=1`, secreto, EVENTOS, crypto.randomUUID()), p_secreto: secreto });
      }
      const nueva = { cuenta_id: String(cuenta.id), usuario: (cuenta.username as string) ?? null, estado: 'importando', importado: 0, cursor_importacion: null, aviso: null };
      await anotarConfig(nueva);
      EdgeRuntime.waitUntil(importar({ ...cfg, ...nueva }, Date.now() + 100_000).catch((e) => (sinCupo(e) ? undefined : anotarConfig({ aviso: limpio(e) }))));
      return json({ ok: true });
    }
    if (accion === 'pausar') {
      const w = await rpc<{ webhook_id: string | null } | null>('dm_webhook_dato');
      if (w?.webhook_id) await z.webhookActivo(w.webhook_id, p.pausa !== true);
      await anotarConfig({ estado: p.pausa === true ? 'pausada' : 'conectada' });
      return json({ ok: true });
    }
    if (accion === 'analizar') {
      const [id] = await rpc<string[]>('dm_analisis_tomar', { p_conv: String(p.chat) });
      if (!id) return json({ error: 'Ese chat se está analizando, o todavía no hablaron las dos partes.' }, 409);
      await analizar(id);
      return json({ ok: true });
    }
    if (accion === 'semana') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.semana)) || lunes(Date.parse(`${p.semana}T12:00:00Z`)) !== p.semana) return json({ error: 'La semana empieza un lunes.' }, 400);
      await semana(String(p.semana));
      return json({ ok: true });
    }

    // ---------- Los chats ----------
    if (accion === 'adjunto') {
      const [ext] = EXT[String(p.tipo)] ?? [];
      if (!ext) return json({ error: 'Instagram acepta fotos JPG o PNG, videos MP4 o MOV y audios M4A, AAC o WAV.' }, 400);
      const { data, error } = await db.storage.from('dm-adjuntos').createSignedUploadUrl(`${yo.id}/${crypto.randomUUID()}.${ext}`);
      if (error) throw new Error('No pude preparar la subida.');
      return json({ path: data.path, token: data.token, tipo: EXT[String(p.tipo)][1] });
    }
    const chat = String(p.chat ?? '');
    const { data: c } = await db.from('dm_conversaciones').select('id, cuenta_id').eq('id', chat).maybeSingle();
    if (!c || c.cuenta_id !== cfg.cuenta_id) return json({ error: 'Ese chat ya no está.' }, 404);

    if (accion === 'enviar') {
      if (cfg.estado === 'pausada') return json({ error: 'Dm Instagram está en pausa.' }, 409);
      if (!/^[0-9a-f-]{36}$/i.test(String(p.clave))) return json({ error: 'Falta la clave del envío.' }, 400);
      const a = p.adjunto as { path?: string; tipo?: string } | undefined;
      let adjuntos: Fila[] = [];
      if (a?.path) {
        if (!a.path.startsWith(`${yo.id}/`) || !['image', 'video', 'audio'].includes(a.tipo ?? '')) return json({ error: 'Ese archivo no es válido.' }, 400);
        const { data, error } = await db.storage.from('dm-adjuntos').createSignedUrl(a.path, 7 * 86_400);
        if (error) return json({ error: 'No encontré el archivo que subiste.' }, 404);
        adjuntos = [{ tipo: a.tipo, url: data.signedUrl, path: a.path, i: 0 }];
      }
      const t = await rpc<{ nuevo: boolean; id: string; ventana: 'libre' | 'humana' }>('dm_envio_tomar', { p_usuario: yo.id, p_conv: chat, p_clave: p.clave, p_texto: String(p.texto ?? ''), p_adjuntos: adjuntos, p_responde: p.responde_a ?? null });
      if (!t.nuevo) return json({ ok: true, id: t.id });
      // Lo que se manda sale de la base: un reintento con la misma clave manda exactamente lo mismo.
      const { data: m } = await db.from('dm_mensajes').select('texto, adjuntos, responde_a').eq('clave', p.clave).single();
      const adj = (m!.adjuntos as { tipo: string; url: string }[])[0] ?? null;
      try {
        const id = await z.enviar({ cuenta: c.cuenta_id, conversacion: chat, texto: m!.texto, adjunto: adj, responde_a: m!.responde_a, ventana: t.ventana }, String(p.clave));
        await rpc('dm_envio_listo', { p_clave: p.clave, p_id: id });
        await db.from('dm_conversaciones').update({ otra_app: false }).eq('id', chat).eq('otra_app', true);
        return json({ ok: true, id });
      } catch (e) {
        const x = e as ZernioError;
        const error = x instanceof ZernioError && !x.seguro ? 'Se cortó antes de confirmar. Tocá reintentar: no se manda dos veces.' : limpio(e);
        await rpc('dm_envio_listo', { p_clave: p.clave, p_id: null, p_error: error });
        if (x.codigo === 'not_thread_owner') await db.from('dm_conversaciones').update({ otra_app: true }).eq('id', chat);
        return json({ error, codigo: x.codigo ?? null }, 409);
      }
    }
    if (accion === 'visto') {
      await z.visto(c.cuenta_id, chat).catch((e) => console.error('dm-instagram: visto', limpio(e)));
      return json({ ok: true });
    }
    const { data: m } = await db.from('dm_mensajes').select('id, adjuntos').eq('id', String(p.mensaje ?? '')).eq('conversacion_id', chat).maybeSingle();
    if (!m) return json({ error: 'Ese mensaje ya no está.' }, 404);
    if (accion === 'reaccionar') {
      const emoji = typeof p.emoji === 'string' && p.emoji.length <= 16 ? p.emoji : null;
      await z.reaccion(c.cuenta_id, chat, m.id, emoji);
      await rpc('dm_cambio', { p_msg: m.id, p: { reaccion_de: 'equipo', emoji: emoji ?? '' } });
      return json({ ok: true });
    }
    if (accion === 'media') {
      const i = Number(p.i), propio = (m.adjuntos as { i?: number; path?: string }[]).find((x) => x.i === i);
      if (!propio) return json({ error: 'Ese archivo ya no está.' }, 404);
      const url = propio.path ? (await db.storage.from('dm-adjuntos').createSignedUrl(propio.path, 3600)).data?.signedUrl ?? null : await z.media(c.cuenta_id, chat, m.id, i);
      return url ? json({ url }) : json({ error: 'Instagram ya no tiene ese archivo.' }, 404);
    }
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    const error = limpio(e);
    console.error('dm-instagram:', error);
    return json({ error }, 500);
  }
});
