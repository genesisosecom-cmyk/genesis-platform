// Abre dos builds del campus en Chromium, con la misma cuenta y datos de ejemplo, y exige que sean iguales
// (dirección final, HTML, estilos calculados y posición de cada elemento).
// node comparar-web.mjs <viejo> <nuevo> navegador|app
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';
const [, , viejo, nuevo, modo] = process.argv;
const T = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const servir = (dir, port) => new Promise((ok) => createServer(async (q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  let f = extname(p) ? join(dir, p) : join(dir, 'index.html');
  try { const b = await readFile(f); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end(); }
}).listen(port, ok));
await servir(viejo, 4101); await servir(nuevo, 4102);

const uid = '11111111-1111-4111-8111-111111111111';
const fecha = '2026-12-20T12:00:00Z';
const mod = (i) => ({ id: `m${i}`, position: i, title: `Módulo ${i}`, subtitle: `Bajada ${i}`, cover_url: i === 2 ? 'https://ejemplo.supabase.co/tapa.png' : null, published: true });
const lec = (m, i) => ({ id: `m${m}l${i}`, module_id: `m${m}`, section_id: i > 1 ? `s${m}` : null, position: i, title: `Clase ${m}.${i}`, description: 'Texto **de** la clase', video_url: null, duration_min: 12, published: true });
const datos = (plan) => ({
  profiles: [{ id: uid, email: 'a@ejemplo.com', full_name: 'Ana Prueba', role: 'member', active: true, last_seen_at: fecha, must_change_password: false, temp_password_expires_at: null, modules_restricted: plan !== null, plan, created_at: fecha }],
  sales_reps: [], member_module_access: [{ module_id: 'm1' }, { module_id: 'm2' }],
  modules: [1, 2, 3].map(mod), lessons: [1, 2, 3].flatMap((m) => [1, 2, 3].map((i) => lec(m, i))),
  module_sections: [1, 2, 3].map((m) => ({ id: `s${m}`, module_id: `m${m}`, position: 1, title: `Sección ${m}` })),
  lesson_resources: [{ id: 'r1', lesson_id: 'm1l1', position: 1, title: 'Planilla', description: null, url: 'https://ejemplo.com', file_path: null, file_name: null }],
  tools: [1, 2, 3].map((i) => ({ id: `t${i}`, position: i, name: `Herramienta ${i}`, description: 'Para algo', category: i > 1 ? 'Ads' : 'Tienda', type: 'link', url: 'https://ejemplo.com', file_path: null, file_name: null, published: true })),
  lesson_progress: [{ user_id: uid, module_id: 'm1', lesson_id: 'm1l1', completed: true, completed_at: fecha, last_watched_at: fecha }],
});
const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'a@ejemplo.com', app_metadata: {}, user_metadata: {}, created_at: fecha };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const vence = 1893456000;
const sesion = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, exp: vence, role: 'authenticated' })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: vence, user };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

const b = await chromium.launch({ channel: 'chrome' });
async function mirar(puerto, ruta, { plan, vista, conSesion, tecla }) {
  const c = await b.newContext({ viewport: vista, reducedMotion: 'reduce', locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
  const d = datos(plan);
  await c.route((u) => u.hostname !== 'localhost', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== 'ejemplo.supabase.co') return r.abort();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const t = u.pathname.match(/\/rest\/v1\/(\w+)$/)?.[1];
    let body = t ? d[t] ?? [] : u.pathname.includes('/auth/v1/user') ? user : u.pathname.includes('/functions/v1/shopify') ? { ok: true, conectada: false } : u.pathname.includes('/lp/descarga') ? { win: { version: '1.0.0', size: 9e7 }, mac: null, minutos: 10 } : null;
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
  });
  if (conSesion) await c.addInitScript((s) => localStorage.setItem('sb-ejemplo-auth-token', JSON.stringify(s)), sesion);
  if (modo === 'app') await c.addInitScript(() => {
    const ns = (extra = {}) => new Proxy(extra, { get: (o, k) => (k in o ? o[k] : k === 'then' ? undefined : String(k).startsWith('on') ? () => () => {} : async () => ({ ok: true, installed: true, connected: false, hasApiKey: false, mode: 'cuenta', user: null })) });
    window.genesisDesktop = { version: '0.2.0', ia: ns(), meta: ns(), fabrica: ns(), conexiones: ns(), shopify: ns(), puede: { capturas: true } };
  });
  const p = await c.newPage();
  await p.clock.setFixedTime(new Date('2026-12-26T15:00:00Z'));
  const errores = []; const pedidos = [];
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  await p.goto(`http://localhost:${puerto}${ruta}`);
  // Listo = sin 'Cargando' y con el mismo HTML durante un segundo y medio.
  let antes = '', igual = 0;
  for (let i = 0; i < 60 && igual < 5; i++) {
    await p.waitForTimeout(300);
    const h = await p.evaluate(() => (document.querySelector('.spinner') || document.body.innerText.length < 20 ? '' : document.getElementById('root').innerHTML));
    igual = h && h === antes ? igual + 1 : 0; antes = h;
  }
  if (tecla) { await p.keyboard.press(tecla); await p.waitForTimeout(400); }
  const foto = await p.evaluate(() => {
    for (let i = 0; i < 3; i++) for (const a of document.getAnimations()) { try { a.effect?.getComputedTiming().endTime === Infinity ? (a.pause(), (a.currentTime = 0)) : a.finish(); } catch {} }
    const els = [...document.body.querySelectorAll('*')].filter((e) => e.tagName !== 'SCRIPT' && !e.closest('canvas'));
    const que = (e, s) => { const cs = getComputedStyle(e, s); return [...cs].sort().map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'); };
    return {
      url: location.pathname + location.search, texto: document.body.innerText,
      html: document.getElementById('root').innerHTML,
      estilos: els.map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName}.${e.getAttribute('class')}|${[r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10)}|${que(e)}|${que(e, '::before')}|${que(e, '::after')}`; }),
      cuerpo: que(document.body) + que(document.documentElement),
    };
  });
  await c.close();
  return { ...foto, errores, pedidos };
}
const cel = { width: 390, height: 844 }, compu = { width: 1440, height: 900 };
const casos = [];
const rutas = ['/', '/avance', '/modulos', '/modulos/m1', '/modulos/m1/m1l2', '/modulos/m3', '/herramientas', '/onboarding', '/tienda', '/ia', '/test-builder', '/test-builder?ver=contactos', '/anuncios'];
for (const vista of [compu, cel]) for (const plan of [null, 'base']) for (const r of rutas) casos.push([r, { plan, vista, conSesion: true }]);
casos.push(['/', { plan: null, vista: compu, conSesion: true, tecla: 'Control+K' }]);
for (const vista of [compu, cel]) for (const r of ['/login', '/ia', '/test-builder', '/actualizar-clave', '/f/x']) casos.push([r, { plan: null, vista, conSesion: false }]);
let mal = 0;
const cola = [...casos]; const filas = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let k; (k = cola.shift()); ) {
    const [ruta, o] = k; const nom = `${ruta} ${o.vista.width} plan=${o.plan} ${o.conSesion ? '' : 'sin sesión'}${o.tecla ?? ''}`;
    const [x, y] = await Promise.all([mirar(4101, ruta, o), mirar(4102, ruta, o)]);
    const dif = [];
    if (x.url !== y.url) dif.push(`dirección ${x.url} → ${y.url}`);
    if (x.html !== y.html) { let i = 0; while (x.html[i] === y.html[i]) i++; dif.push(`html: …${x.html.slice(i - 60, i + 80)} ≠ …${y.html.slice(i - 60, i + 80)}`); }
    const ne = x.estilos.filter((e, i) => e !== y.estilos[i]).length;
    if (ne || x.estilos.length !== y.estilos.length) {
      const i = x.estilos.findIndex((e, j) => e !== y.estilos[j]); const a = x.estilos[i]?.split(/[|;]/) ?? [], bb = y.estilos[i]?.split(/[|;]/) ?? [];
      dif.push(`${ne} elementos con otro estilo; el primero ${a[0]}: ${a.map((v, j) => (v !== bb[j] ? `${v} ≠ ${bb[j]}` : null)).filter(Boolean).slice(0, 5).join(' , ')}`);
    }
    if (x.cuerpo !== y.cuerpo) dif.push('body con otro estilo');
    if (y.errores.length > x.errores.length) dif.push('errores: ' + y.errores.join(' | '));
    if (modo === 'navegador') {
      const nuevas = /test builder|genesis ai|anuncios|brand scraper|contactos/i;
      if (nuevas.test(y.texto) && !nuevas.test(x.texto)) dif.push('aparece texto de lo nuevo');
      const pide = y.pedidos.filter((q) => /entrada-app|cerebro-points/.test(q)); if (pide.length) dif.push('baja archivos de la app: ' + pide);
    } else if (['/ia', '/test-builder', '/anuncios'].includes(ruta) && o.conSesion && y.url !== ruta) dif.push(`en la app ${ruta} no abre`);
    if (modo === 'app' && ruta === '/' && !/test builder/i.test(y.texto)) dif.push('en la app no aparece Test Builder');
    if (dif.length) mal++;
    filas.push(`${dif.length ? 'MAL' : 'ok '} ${nom} (${y.estilos.length} elementos, ${y.url}, ${y.texto.length} letras)${dif.length ? '\n      ' + dif.join('\n      ') : ''}`);
  }
}));
console.log(filas.sort().join('\n')); console.log(`\n${modo}: ${casos.length} casos, ${mal} con diferencias`);
await b.close(); process.exit(mal ? 1 : 0);
