// La Fábrica Genesis en la compu del alumno, vista desde la app de escritorio.
//
// La Fábrica (repo privado genesisosecom-cmyk/fabrica-genesis) se instala con su INSTALAR.md en la
// compu del alumno o en su server. La app no la reemplaza: la encuentra, la prende y la apaga, y le
// habla por su MCP (fabrica/mcp.js), que es el contrato que mantiene Genesis.
//
// Dos caminos, con permisos distintos:
// - La Claude del alumno (agentes Creativos, Lanzador y Analista) recibe el MCP con una lista
//   cerrada de herramientas por rol: leer, proponer y pedir cambios. Nada que gaste plata ni suba a Meta.
// - Los botones del campus (el OK del alumno) llaman a las herramientas que aprueban, gastan o suben
//   en pausa. Un clic del alumno es la aprobación; la IA nunca las llama.
//
// Las claves de la Fábrica (ApiMart, ElevenLabs, Meta) quedan en sus .env: la app solo mira qué
// nombres tienen valor, nunca lee ni devuelve los valores.
// electron por defecto (no { app }): así el chequeo de sintaxis (scripts/check.mjs) lo carga fuera de Electron.
import electron from 'electron';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as incluida from './fabrica-incluida.js';

const isWin = process.platform === 'win32';
const MARCA_RESERVADA = /(^_)|(-(estrategia|fundacional))$/;
const MARCA_ID = /^[a-z0-9-]{2,40}$/;

/** Dónde escucha el panel: PUERTO y FAB_HOST de fabrica/.env (o 4747 en esta compu). Son lo único que la app lee de ese archivo. */
function base(dir) {
  let puerto = 4747;
  let host = '127.0.0.1';
  try {
    const env = readFileSync(path.join(dir, 'fabrica', '.env'), 'utf8');
    const p = /^PUERTO=\s*(\d{2,5})\s*$/m.exec(env);
    if (p) puerto = Number(p[1]);
    const h = /^FAB_HOST=\s*([0-9a-zA-Z.:-]+)\s*$/m.exec(env);
    if (h && !['0.0.0.0', '::', '127.0.0.1', 'localhost'].includes(h[1])) host = h[1].includes(':') ? `[${h[1]}]` : h[1];
  } catch {
    /* sin .env */
  }
  return `http://${host}:${puerto}`;
}

// ---------- dónde está ----------
const ajustes = () => path.join(electron.app.getPath('userData'), 'fabrica.json');
function leerAjustes() {
  try {
    return JSON.parse(readFileSync(ajustes(), 'utf8'));
  } catch {
    return {};
  }
}
function guardarAjustes(d) {
  writeFileSync(ajustes(), JSON.stringify(d, null, 2), { mode: 0o600 });
}

const esFabrica = (dir) => Boolean(dir) && existsSync(path.join(dir, 'fabrica', 'mcp.js')) && existsSync(path.join(dir, 'fabrica', 'fabrica.js'));

/**
 * La carpeta de la Fábrica: la que eligió el alumno (por ejemplo una instalada con INSTALAR.md), la que
 * viene dentro de la app (ya preparada) o la que deja INSTALAR.md (~/fabrica-genesis).
 */
export function ruta() {
  const elegida = leerAjustes().ruta;
  if (esFabrica(elegida)) return elegida;
  if (incluida.lista()) return incluida.destino();
  const porDefecto = path.join(os.homedir(), 'fabrica-genesis');
  return esFabrica(porDefecto) ? porDefecto : null;
}

/** Si la Fábrica que se usa es la que viene con la app. */
const esIncluida = (dir) => Boolean(dir) && path.resolve(dir) === path.resolve(incluida.destino());

/** Vuelve a usar la Fábrica que viene con la app (deja de usar una carpeta elegida). */
export function usarIncluida() {
  const a = leerAjustes();
  delete a.ruta;
  guardarAjustes(a);
}

/** Prepara la Fábrica que viene con la app (copia el código e instala el motor la primera vez). */
export async function prepararIncluida(aviso) {
  await incluida.preparar(aviso);
  return estado();
}

/** El alumno elige la carpeta (si la instaló en otro lado). */
export function elegirRuta(dir) {
  const d = path.resolve(String(dir || ''));
  if (!esFabrica(d)) throw new Error('En esa carpeta no está la Fábrica Genesis (falta fabrica/mcp.js).');
  guardarAjustes({ ...leerAjustes(), ruta: d });
  return d;
}

// ---------- la clave del panel (fabrica/datos/panel-token, la crea la Fábrica) ----------
function clave(dir) {
  try {
    const t = readFileSync(path.join(dir, 'fabrica', 'datos', 'panel-token'), 'utf8').trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  } catch {
    return null;
  }
}

// ---------- Node para correr la Fábrica ----------
// Abierta desde el Finder o el menú Inicio, la app no hereda el PATH de la terminal: se buscan también los
// lugares de los instaladores comunes (oficial, Homebrew, Volta, nvm, fnm).
function carpetasNode() {
  const home = os.homedir();
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const hijos = (d, sub) => {
    try {
      return readdirSync(d).sort().reverse().map((v) => path.join(d, v, ...sub));
    } catch {
      return [];
    }
  };
  if (isWin) {
    dirs.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Volta', 'bin'), path.join(process.env.LOCALAPPDATA, 'fnm_multishells'));
    if (process.env.APPDATA) dirs.push(...hijos(path.join(process.env.APPDATA, 'nvm'), []));
  } else {
    dirs.push('/usr/local/bin', '/opt/homebrew/bin', path.join(home, '.volta', 'bin'), ...hijos(path.join(home, '.nvm', 'versions', 'node'), ['bin']), ...hijos(path.join(home, '.local', 'share', 'fnm', 'node-versions'), ['installation', 'bin']));
  }
  return dirs;
}
let nodeCache = null;
function versionDe(f) {
  return new Promise((resolve) => execFile(f, ['-v'], { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : String(out).trim())));
}
/** Un Node 22 o más nuevo (la Fábrica lo pide). La Fábrica de la app usa el Node de la app. */
async function nodeDelSistema(dir = ruta()) {
  if (esIncluida(dir)) return process.execPath;
  if (nodeCache && existsSync(nodeCache)) return nodeCache;
  for (const d of carpetasNode()) {
    const f = path.join(d, isWin ? 'node.exe' : 'node');
    if (!existsSync(f)) continue;
    const v = await versionDe(f);
    if (v && Number(/^v(\d+)/.exec(v)?.[1]) >= 22) return (nodeCache = f);
  }
  return null;
}

/** El MCP corre con el Node que trae la app (no hace falta nada instalado para leer). */
function mcpComando(dir) {
  return {
    command: process.execPath,
    args: [path.join(dir, 'fabrica', 'mcp.js')],
    env: { ...(esIncluida(dir) ? incluida.entorno(dir) : {}), ELECTRON_RUN_AS_NODE: '1', FAB_MCP_QUIEN: 'Claude' },
  };
}

// ---------- qué claves tiene cargadas (solo nombres) ----------
function nombresConValor(archivo) {
  try {
    return readFileSync(archivo, 'utf8')
      .split(/\r?\n/)
      .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()))
      .filter((m) => m && m[2].trim() !== '')
      .map((m) => m[1]);
  } catch {
    return [];
  }
}
const CLAVES = {
  APIMART_API_KEY: { archivo: 'motor', para: 'imágenes y clips (ApiMart)' },
  ELEVENLABS_API_KEY: { archivo: 'motor', para: 'las voces (ElevenLabs)' },
  // Ya no hace falta: la subida a Meta la hace la app con el conector oficial. Se sigue mostrando si está.
  META_TOKEN: { archivo: 'fabrica', para: 'subir en pausa y leer métricas (Meta)', opcional: true },
};

/** Las claves que el alumno carga desde el campus (en un campo de contraseña). La app nunca las devuelve. */
const CARGABLES = {
  APIMART_API_KEY: /^[A-Za-z0-9_\-.]{20,200}$/,
  ELEVENLABS_API_KEY: /^[A-Za-z0-9_\-.]{20,200}$/,
};

/** Guarda una clave en el .env del motor, sin tocar las otras líneas. */
export function guardarClave(nombre, valor) {
  const dir = ruta();
  if (!dir) throw new Error('La Fábrica todavía no está lista en esta compu.');
  if (!Object.hasOwn(CARGABLES, nombre)) throw new Error('Esa clave no se carga desde acá.');
  const v = String(valor ?? '').trim();
  if (!CARGABLES[nombre].test(v)) throw new Error('Esa clave no tiene el formato esperado. Copiala de nuevo, entera.');
  const f = path.join(dir, CLAVES[nombre].archivo, '.env');
  let txt = '';
  try {
    txt = readFileSync(f, 'utf8');
  } catch {
    txt = '';
  }
  const lineas = txt.split(/\r?\n/).filter((l, i, a) => !(i === a.length - 1 && l === ''));
  const i = lineas.findIndex((l) => l.trim().startsWith(`${nombre}=`));
  if (i >= 0) lineas[i] = `${nombre}=${v}`;
  else lineas.push(`${nombre}=${v}`);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, `${lineas.join('\n')}\n`, { mode: 0o600 });
  return { ok: true, nombre };
}

function marcasEnDisco(dir) {
  try {
    return readdirSync(path.join(dir, 'cerebro'))
      .filter((f) => /^[a-z0-9-]+\.json$/.test(f) && !f.endsWith('-estrategia.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .filter((m) => MARCA_ID.test(m));
  } catch {
    return [];
  }
}

function version(dir) {
  if (esIncluida(dir)) return Promise.resolve(incluida.versionIncluida()?.version ?? null);
  return new Promise((resolve) => {
    execFile('git', ['-C', dir, 'describe', '--tags', '--always'], { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : String(out).trim()));
  });
}

async function prendida(dir) {
  const t = clave(dir);
  if (!t) return false;
  try {
    const r = await fetch(`${base(dir)}/api/marcas`, { headers: { 'x-fabrica-token': t }, signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Cómo está la Fábrica en esta compu. Nunca devuelve claves. */
export async function estado() {
  const dir = ruta();
  const trae = Boolean(incluida.origen());
  if (!dir) {
    return {
      instalada: false,
      ruta: null,
      prendida: false,
      marcas: [],
      incluida: false,
      // La app trae la Fábrica: falta solo prepararla (un botón, sin GitHub ni Node).
      appLaTrae: trae,
      faltan: [trae ? 'preparar la Fábrica (el botón de arriba del chat de Creativos)' : 'instalar la Fábrica (INSTALAR.md)'],
    };
  }
  const cargadas = new Set([...nombresConValor(path.join(dir, 'motor', '.env')), ...nombresConValor(path.join(dir, 'fabrica', '.env'))]);
  const claves = Object.fromEntries(Object.keys(CLAVES).map((k) => [k, cargadas.has(k)]));
  const marcas = marcasEnDisco(dir);
  const node = await nodeDelSistema();
  const faltan = [
    ...(node ? [] : ['instalar Node 22 (la Fábrica lo necesita para producir)']),
    ...Object.entries(CLAVES).filter(([k, v]) => !claves[k] && !v.opcional).map(([, v]) => `la clave de ${v.para}`),
    ...(marcas.length ? [] : ['cargar la marca (el Test Builder la exporta desde Creativos)']),
  ];
  return {
    instalada: true,
    ruta: dir,
    version: await version(dir),
    prendida: await prendida(dir),
    prendidaPorLaApp: Boolean(proceso && proceso.exitCode === null),
    incluida: esIncluida(dir),
    appLaTrae: trae,
    // La copia de la app es más nueva que la preparada: se prepara de nuevo al prender.
    actualizable: esIncluida(dir) && !incluida.lista(),
    node: Boolean(node),
    claves,
    marcas,
    faltan,
  };
}

// ---------- prender y apagar (escenario A: la Fábrica corre por pedido, mientras la app está abierta) ----------
let proceso = null;

export async function prender() {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  if (await prendida(dir)) return estado();
  if (esIncluida(dir) && !incluida.lista()) await incluida.preparar();
  const node = await nodeDelSistema(dir);
  if (!node) throw new Error('Falta Node 22 o más nuevo en esta compu. Instalalo y volvé a probar.');
  const logs = path.join(electron.app.getPath('userData'), 'fabrica-logs');
  mkdirSync(logs, { recursive: true });
  arrancar(dir, node, logs);
  // Espera a que conteste (hasta 20 s).
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await prendida(dir)) break;
  }
  return estado();
}

function arrancar(dir, node, logs) {
  const out = openSync(path.join(logs, `fabrica-${new Date().toISOString().slice(0, 10)}.log`), 'a', 0o600);
  const p = spawn(node, [path.join(dir, 'fabrica', 'fabrica.js')], {
    cwd: path.join(dir, 'fabrica'),
    env: {
      ...process.env,
      // La Fábrica de la app corre con el Node de la app (y su npx, ffmpeg y sin actualizarse sola).
      ...(esIncluida(dir) ? incluida.entorno(dir) : {}),
      // Apagado limpio: la Fábrica sale sola cuando la app le cierra el stdin (en Windows kill() no deja
      // que se despida, y la contaría como caída para la vuelta atrás de versiones).
      FAB_STDIN_APAGAR: 'si',
      // El link con la clave del panel no va al log de la app.
      FAB_MOSTRAR_LINK: 'no',
      // Nada se sube solo a Meta mientras la maneja la app: subir en pausa es un botón del alumno.
      FAB_META_AUTO: 'no',
    },
    stdio: ['pipe', out, out],
    windowsHide: true,
  });
  p.stdin.on('error', () => {});
  proceso = p;
  p.on('exit', (code) => {
    if (proceso !== p) return;
    proceso = null;
    // 75 = la Fábrica se actualizó (o volvió a la versión anterior) y pide arrancar de nuevo. Con freno:
    // hasta 5 veces cada 5 minutos, cada vez esperando más.
    if (code !== 75 || apagando) return;
    const ahora = Date.now();
    reinicios = reinicios.filter((t) => ahora - t < 5 * 60_000);
    if (reinicios.length >= 5) return;
    reinicios.push(ahora);
    setTimeout(() => arrancar(dir, node, logs), 1500 * 2 ** (reinicios.length - 1));
  });
}
let apagando = false;
let reinicios = [];

/** Le cierra el stdin (apagado limpio) y, si en 8 s no salió, la corta. */
function cerrar(p, espera = 8000) {
  return new Promise((resolve) => {
    if (!p || p.exitCode !== null) return resolve();
    const t = setTimeout(() => {
      p.kill();
      resolve();
    }, espera);
    p.once('exit', () => {
      clearTimeout(t);
      resolve();
    });
    p.stdin?.end();
  });
}

export async function apagar() {
  apagando = true;
  await cerrar(proceso);
  proceso = null;
  setTimeout(() => {
    apagando = false;
  }, 3000);
  await new Promise((r) => setTimeout(r, 800));
  return estado();
}

/** Al cerrar la app: si la prendió la app, la apaga. */
export function alSalir() {
  // Al cerrar la app el caño se cierra solo y la Fábrica sale limpia.
  if (proceso && proceso.exitCode === null) proceso.stdin?.end();
}

// ---------- el MCP ----------
// Herramientas de la Fábrica (fabrica/mcp.js). La IA solo ve las de su rol; los botones, las de OK.
const LECTURA = ['estado_fabrica', 'listar_marcas', 'ver_conjuntos', 'ver_guiones', 'ver_creativos', 'ver_tracker', 'ver_ganadores', 'leer_cerebro'];
export const ROLES = {
  // Creativos propone y pide; el alumno aprueba con los botones.
  // pedir_cambio no: rehacer tomas gasta, así que es un botón.
  creativos: [...LECTURA, 'proponer_conjunto', 'pedir_guiones'],
  // El Lanzador mira qué está listo y explica; subir en pausa es un botón del alumno.
  lanzador: LECTURA,
  analista: ['listar_marcas', 'ver_conjuntos', 'ver_tracker', 'ver_ganadores'],
};

/** Lo que solo hace un clic del alumno (aprueba, gasta o sube a Meta en pausa). */
/** Herramientas que gastan, aprueban o suben: la IA nunca las tiene, aunque cambie una lista. */
export const NUNCA_IA = ['ampliar_presupuesto', 'no_ampliar', 'aprobar_conjunto', 'aprobar_guion', 'descartar_guion', 'producir', 'aprobar_presupuesto', 'aprobar_video', 'pedir_cambio', 'elegir_estatico', 'subir_a_meta', 'aprobar_imagenes', 'rehacer_imagen', 'revisar_clips', 'juzgar_video', 'entregar_edicion', 'subir_al_banco', 'cambiar_revisor', 'cambiar_editor', 'dejar_encargo', 'cerrar_encargo'];

const BOTONES = {
  // El monto lo pone la Fábrica (pideExtra), no la web: ver detalleParaConfirmar.
  ampliar_presupuesto: (a) => ({ video: videoId(a.video), monto: Math.max(0, Math.min(50, Number(a.monto) || 0)) }),
  no_ampliar: (a) => ({ video: videoId(a.video) }),
  aprobar_imagenes: (a) => ({ pedido: texto(a.pedido, 80), guion: texto(a.guion, 40) }),
  aprobar_conjunto: (a) => ({ id: texto(a.id, 40) }),
  aprobar_guion: (a) => ({ id: texto(a.id, 60) }),
  descartar_guion: (a) => ({ id: texto(a.id, 60), motivo: texto(a.motivo, 500) }),
  producir: (a) => ({ marca: marca(a.marca), ...(Array.isArray(a.ids) ? { ids: a.ids.slice(0, 20).map((x) => texto(x, 60)) } : {}) }),
  aprobar_presupuesto: (a) => ({ video: videoId(a.video) }),
  aprobar_video: (a) => ({ video: texto(a.video, 120) }),
  pedir_cambio: (a) => ({ video: videoId(a.video), texto: texto(a.texto, 800) }),
  elegir_estatico: (a) => ({ id: texto(a.id, 60), variante: Math.max(0, Math.min(20, Math.trunc(Number(a.variante) || 0))) }),
  subir_a_meta: (a) => ({ conjunto: texto(a.conjunto, 40), parcial: a.parcial === true }),
};
const LECTURA_BOTONES = new Set(['listar_marcas', 'ver_conjuntos', 'ver_creativos', 'ver_guiones', 'estado_fabrica', 'ver_tracker']);

function texto(v, max) {
  if (typeof v !== 'string' || !v.trim()) throw new Error('Falta un dato.');
  return v.trim().slice(0, max);
}
function videoId(v) {
  const t = texto(v, 120);
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(t)) throw new Error('Video inválido.');
  return t;
}
function marca(v) {
  if (typeof v !== 'string' || !MARCA_ID.test(v) || MARCA_RESERVADA.test(v)) throw new Error('Marca inválida.');
  return v;
}

/** Config del MCP para el Agent SDK, solo con las herramientas del rol. */
export function mcpParaClaude(rol) {
  const dir = ruta();
  if (!dir || !ROLES[rol]) return null;
  const cmd = mcpComando(dir);
  return {
    // La Fábrica además no publica las otras herramientas (FAB_MCP_HERRAMIENTAS).
    server: { type: 'stdio', ...cmd, env: { ...cmd.env, FAB_MCP_HERRAMIENTAS: ROLES[rol].join(',') } },
    tools: ROLES[rol].map((t) => `mcp__fabrica__${t}`),
    disallowed: NUNCA_IA.map((t) => `mcp__fabrica__${t}`),
  };
}

/** Llama una herramienta del MCP de la Fábrica (un proceso corto por llamada). */
function llamarMcp(dir, nombre, args) {
  return new Promise((resolve, reject) => {
    const { command, args: a, env } = mcpComando(dir);
    // Lista explícita: si el alumno puso FAB_MCP_HERRAMIENTAS en su .env, los botones igual andan.
    const lista = [...Object.keys(BOTONES), ...LECTURA_BOTONES, 'prever_subida', ...CONECTOR].join(',');
    const p = spawn(command, a, { cwd: path.join(dir, 'fabrica'), env: { ...process.env, ...env, FAB_MCP_HERRAMIENTAS: lista }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    p.stdin.on('error', () => {});
    let buf = '';
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error('La Fábrica no contestó a tiempo.'));
    }, 60_000);
    let listo = false;
    const fin = (fn, v) => {
      if (listo) return;
      listo = true;
      clearTimeout(timer);
      p.kill();
      fn(v);
    };
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const linea = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try {
          m = JSON.parse(linea);
        } catch {
          continue;
        }
        if (m.id !== 2) continue;
        if (m.error) return fin(reject, new Error(m.error.message || 'Error de la Fábrica'));
        const t = (m.result?.content || []).map((c) => c.text || '').join('\n');
        if (m.result?.isError) return fin(reject, new Error(t.replace(/^Error:\s*/, '').slice(0, 500)));
        let datos = t;
        try {
          datos = JSON.parse(t);
        } catch {
          /* texto */
        }
        return fin(resolve, datos);
      }
    });
    p.on('error', (e) => fin(reject, e));
    p.on('close', () => fin(reject, new Error('La Fábrica cortó sin contestar.')));
    const enviar = (m) => p.stdin.write(`${JSON.stringify(m)}\n`);
    enviar({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'genesis-campus-desktop', version: '0.2.0' } } });
    enviar({ jsonrpc: '2.0', method: 'notifications/initialized' });
    enviar({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: nombre, arguments: args } });
  });
}

// ---------- lo que ve el alumno antes de confirmar (sale de la Fábrica, no de la web) ----------
function marcaEnDisco(dir, m) {
  try {
    return JSON.parse(readFileSync(path.join(dir, 'cerebro', `${m}.json`), 'utf8'));
  } catch {
    return {};
  }
}
async function buscar(dir, herramienta, extra, cumple) {
  for (const m of marcasEnDisco(dir)) {
    const lista = await llamarMcp(dir, herramienta, { marca: m, ...extra });
    const x = Array.isArray(lista) ? lista.find(cumple) : null;
    if (x) return { marca: m, x };
  }
  return null;
}
const plata = (n) => (typeof n === 'number' && Number.isFinite(n) ? `USD ${n.toFixed(2)}` : 'sin dato');

/** Título y detalle de la ventana de confirmación, o null si esa acción no gasta ni sube. */
export async function detalleParaConfirmar(nombre, args = {}) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  if (!BOTONES[nombre]) throw new Error('Acción no permitida.');
  const a = BOTONES[nombre](args ?? {});
  const tope = (m) => plata(Number(marcaEnDisco(dir, m).politica?.tope ?? 7));
  switch (nombre) {
    case 'aprobar_presupuesto': {
      const r = await buscar(dir, 'ver_creativos', { estado: 'para_aprobar' }, (c) => c.video === a.video && c.etapa === 'esperaPresupuesto');
      if (!r) throw new Error('Ese video ya no está esperando presupuesto.');
      return { titulo: 'Aprobar el gasto de este video?', detalle: `${r.x.codigo || a.video}: hasta ${plata(r.x.presupuesto?.usd)} en imágenes y clips, con tu saldo de ApiMart.` };
    }
    case 'ampliar_presupuesto': {
      const r = await buscar(dir, 'ver_creativos', { estado: 'para_aprobar' }, (c) => c.video === a.video && typeof c.pideExtra === 'number');
      if (!r) throw new Error('Ese video ya no está frenado por el tope.');
      return { titulo: `Aprobar ${plata(r.x.pideExtra)} más para este video?`, detalle: `${r.x.codigo || a.video}: ${r.x.avisoExceso || 'se pasó del presupuesto aprobado'}. Se paga con tu saldo de ApiMart.`, args: { video: a.video, monto: r.x.pideExtra } };
    }
    case 'no_ampliar':
      return null;
    case 'aprobar_imagenes':
      return { titulo: 'Aprobar las imágenes de las tomas?', detalle: `${a.pedido}/${a.guion}: se animan los clips con tu saldo de ApiMart, dentro del presupuesto que ya aprobaste.` };
    case 'producir':
      return { titulo: `Arrancar la producción de ${a.marca}?`, detalle: `Escribe las voces (ElevenLabs) y arma las tomas de ${a.ids?.length || 'todos los'} guiones aprobados. Cada video frena y te pide su presupuesto antes de los clips; las tomas a cámara usan hasta el tope de la marca (${tope(a.marca)} por video).` };
    case 'aprobar_conjunto': {
      const r = await buscar(dir, 'ver_conjuntos', {}, (c) => c.id === a.id);
      if (!r) throw new Error('No encontré ese conjunto.');
      const ads = r.x.anuncios ?? [];
      const est = ads.filter((x) => /est[aá]tico|native/i.test(x.formato || '')).length;
      return { titulo: `Aprobar el conjunto ${r.x.nombre || a.id}?`, detalle: `${ads.length} anuncios. Arrancan los guiones y ${est} estáticos o natives (3 variantes cada uno, con tu saldo de ApiMart). Los videos se producen solos y cada uno te pide su presupuesto antes de los clips (tope ${tope(r.marca)} por video).` };
    }
    case 'aprobar_video':
      return { titulo: 'Aprobar este video?', detalle: `${a.video}: queda listo para subir. No se sube solo: subir a Meta en pausa es otro botón.` };
    case 'pedir_cambio':
      return {
        titulo: 'Pedir este cambio?',
        detalle: a.video.includes('/')
          ? `${a.video}: la Fábrica puede rehacer la voz, las tomas o las imágenes, dentro del presupuesto que ya aprobaste para ese video.`
          : `${a.video}: es un UGC con IA suelto, así que la Fábrica hace un video nuevo con tu saldo de ApiMart y ElevenLabs (dentro del tope de la marca, ${tope(marcasEnDisco(dir)[0])} por video).`,
      };
    case 'subir_a_meta': {
      // Lo que va a usar la subida, calculado por la Fábrica con el mismo código que sube.
      const v = await llamarMcp(dir, 'prever_subida', { conjunto: a.conjunto, parcial: a.parcial === true });
      if (!v || typeof v !== 'object') throw new Error('La Fábrica no pudo prever la subida.');
      if (v.error) throw new Error(`No se puede subir todavía: ${v.error}`);
      if (v.yaSubido && !(v.piezas?.listas > 0)) throw new Error('Ese conjunto ya está subido.');
      return {
        titulo: `Subir ${v.nombre || a.conjunto} a Meta en pausa?`,
        detalle: [
          `Cuenta: ${v.cuenta || 'sin dato'}`,
          `Destino: ${v.link || 'sin dato'}`,
          `País: ${(v.paises || []).join(', ') || 'sin dato'}`,
          `Anuncios: ${v.piezas?.listas ?? '?'} de ${v.piezas?.total ?? '?'}, en ${v.yaSubido ? 'el conjunto que ya está' : 'un conjunto nuevo'}, todo en pausa.`,
          `Cuando lo prendas: ${v.montoDia || 'sin presupuesto cargado'}.`,
          'No gasta nada hasta que lo prendas vos en el administrador de anuncios.',
        ].join('\n'),
      };
    }
    default:
      return null;
  }
}

// ---------- la subida a Meta por el conector oficial (la hace la app, ver subida-meta.js) ----------
const CONECTOR = ['conector_conexion', 'conector_plan', 'conector_registrar', 'conector_terminar'];

/** Llama a la parte de la Fábrica que arma y registra la subida por el conector. Solo la usa la app. */
export function conector(accion, args = {}) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  const nombre = `conector_${accion}`;
  if (!CONECTOR.includes(nombre)) throw new Error('Acción no permitida.');
  return llamarMcp(dir, nombre, args);
}

/** Ruta real de un archivo que la Fábrica puso en el plan de subida: tiene que estar dentro de su carpeta. */
export function archivoDeLaFabrica(archivo) {
  const dir = ruta();
  let f = path.resolve(String(archivo || ''));
  if (!/\.(mp4|mov|png|jpe?g|gif)$/i.test(f) || !existsSync(f)) throw new Error('No encontré ese archivo (Meta toma mp4, mov, png, jpg o gif).');
  // Sin atajos: se mira dónde está de verdad el archivo.
  f = realpathSync(f);
  const norm = (x) => (isWin ? x.toLowerCase() : x);
  const dentro = (b) => Boolean(b) && existsSync(b) && norm(f).startsWith(norm(realpathSync(b)) + path.sep);
  // Los videos terminados la Fábrica los deja en su carpeta o en ~/Videos.
  if (!dir || !(dentro(dir) || dentro(path.join(os.homedir(), 'Videos')))) throw new Error('Ese archivo no es de la Fábrica.');
  return f;
}

/** Lecturas para la pantalla del campus. */
export function ver(nombre, args = {}) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  if (!LECTURA_BOTONES.has(nombre)) throw new Error('Lectura no permitida.');
  const a = {};
  if (args.marca != null) a.marca = marca(args.marca);
  if (typeof args.estado === 'string' && /^[a-z_]{1,20}$/.test(args.estado)) a.estado = args.estado;
  return llamarMcp(dir, nombre, a);
}

/** El OK del alumno: aprueba, gasta o sube en pausa. Solo desde un botón del campus. */
export function aprobar(nombre, args = {}) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  const armar = BOTONES[nombre];
  if (!armar) throw new Error('Acción no permitida.');
  return llamarMcp(dir, nombre, armar(args ?? {}));
}

// ---------- cargar la marca desde el Test Builder ----------
const MAX_JSON = 300_000;
function objeto(v, nombre) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${nombre} tiene que ser un objeto.`);
  const s = JSON.stringify(v);
  if (s.length > MAX_JSON) throw new Error(`${nombre} es demasiado grande.`);
  return v;
}
function escribirConRespaldo(f, contenido) {
  // Primero se escribe al lado; recién después se mueve el viejo a .bak y el nuevo a su lugar.
  const tmp = `${f}.tmp`;
  writeFileSync(tmp, contenido, { mode: 0o600 });
  if (existsSync(f)) renameSync(f, `${f}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`);
  renameSync(tmp, f);
  // Se guardan los 5 respaldos más nuevos de cada archivo.
  const dir = path.dirname(f);
  const pref = `${path.basename(f)}.`;
  const viejos = readdirSync(dir).filter((x) => x.startsWith(pref) && x.endsWith('.bak')).sort().reverse().slice(5);
  for (const v of viejos) rmSync(path.join(dir, v), { force: true });
}

/**
 * Arma lo que se va a escribir en cerebro/<id>.json, <id>-estrategia.json y <id>-fundacional.md con lo que
 * armó el Test Builder, sin escribir nada todavía. Lo de producción que el alumno cargó a mano en la
 * Fábrica (voz, estilo, recursos) se conserva. Lo que manda la plata o el destino de los anuncios (cuenta,
 * píxel, link, CPA de equilibrio, cotización, tope) va en `sensibles`: la app lo muestra y el alumno
 * confirma antes de escribir. La IA nunca prende la subida automática ni la rutina automática de rechazos.
 */
export function planMarca(input) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  const id = marca(input?.id);
  const nueva = structuredClone(objeto(input.marca, 'La marca'));
  const estrategia = input.estrategia == null ? null : objeto(input.estrategia, 'La estrategia');
  const fundacional = typeof input.fundacional === 'string' ? input.fundacional.slice(0, 400_000) : null;
  const fMarca = path.join(dir, 'cerebro', `${id}.json`);
  const existe = existsSync(fMarca);
  let actual = {};
  try {
    actual = JSON.parse(readFileSync(fMarca, 'utf8'));
  } catch {
    actual = {};
  }
  const conservar = ['voz', 'estilo', 'recursos', 'correcciones', 'whisperPrompt', 'camara'];
  const esObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const combinado = { ...actual, ...nueva, marca: id };
  for (const k of Object.keys(combinado)) {
    if (!esObj(actual[k]) || !esObj(nueva[k])) continue;
    combinado[k] = conservar.includes(k) ? { ...nueva[k], ...actual[k] } : { ...actual[k], ...nueva[k] };
  }
  for (const k of conservar) if (actual[k] != null && !esObj(actual[k])) combinado[k] = actual[k];
  // Lo automático en Meta queda como estaba (o apagado): solo lo cambia el alumno en la Fábrica.
  combinado.meta = { ...(esObj(combinado.meta) ? combinado.meta : {}) };
  combinado.meta.subidaAuto = actual.meta?.subidaAuto === true;
  combinado.meta.sopRechazos = actual.meta?.sopRechazos === 'auto' ? 'auto' : 'avisar';
  const CAMPOS = [
    ['Cuenta publicitaria', (m) => m.meta?.cuenta],
    ['Píxel', (m) => m.meta?.pixel],
    ['Link de los anuncios', (m) => m.meta?.link],
    ['CPA de equilibrio', (m) => m.cpaEquilibrio],
    ['Moneda del CPA de equilibrio', (m) => m.cpaEquilibrioMoneda ?? 'USD'],
    ['País', (m) => m.meta?.pais],
    ['Molde del conjunto', (m) => m.meta?.molde],
    ['Perfil', (m) => m.perfil],
    ['Cotización (moneda de la cuenta por dólar)', (m) => m.cotizacion],
    ['Tope por video (USD)', (m) => m.politica?.tope],
  ];
  const fmt = (v) => (v == null || v === '' ? 'sin dato' : String(v));
  const sensibles = CAMPOS.filter(([, f]) => !existe || fmt(f(actual)) !== fmt(f(combinado))).map(([n, f]) => ({ campo: n, antes: existe ? fmt(f(actual)) : null, despues: fmt(f(combinado)) }));
  return { id, existe, combinado, estrategia, fundacional, sensibles };
}

/** Escribe lo que armó planMarca (con respaldo de lo anterior). */
export function aplicarMarca(plan) {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  const cerebro = path.join(dir, 'cerebro');
  mkdirSync(cerebro, { recursive: true });
  const { id } = plan;
  escribirConRespaldo(path.join(cerebro, `${id}.json`), `${JSON.stringify(plan.combinado, null, 2)}\n`);
  if (plan.estrategia) escribirConRespaldo(path.join(cerebro, `${id}-estrategia.json`), `${JSON.stringify(plan.estrategia, null, 2)}\n`);
  if (plan.fundacional) escribirConRespaldo(path.join(cerebro, `${id}-fundacional.md`), plan.fundacional);
  return { ok: true, marca: id, archivos: [`${id}.json`, ...(plan.estrategia ? [`${id}-estrategia.json`] : []), ...(plan.fundacional ? [`${id}-fundacional.md`] : [])] };
}

/** Las plantillas de la Fábrica, para que el agente arme los archivos con los campos correctos. */
export function plantillas() {
  const dir = ruta();
  if (!dir) throw new Error('No encontré la Fábrica en esta compu.');
  const p = path.join(dir, 'cerebro', '_plantillas');
  const leer = (f) => {
    try {
      return readFileSync(path.join(p, f), 'utf8').slice(0, 60_000);
    } catch {
      return null;
    }
  };
  return {
    marca: leer('marca.json'),
    marcaLeeme: leer('marca.LEEME.md'),
    estrategia: leer('estrategia.json'),
    estrategiaLeeme: leer('estrategia.LEEME.md'),
  };
}

/** Abre en la compu un archivo que mostró la Fábrica (video o imagen), solo de su carpeta o de ~/Videos. */
export async function abrir(archivo) {
  const dir = ruta();
  const f = path.resolve(String(archivo || ''));
  const norm = (x) => (isWin ? x.toLowerCase() : x);
  const dentro = (b) => Boolean(b) && (norm(f) === norm(b) || norm(f).startsWith(norm(b) + path.sep));
  if (!dir || !(dentro(dir) || dentro(path.join(os.homedir(), 'Videos')))) throw new Error('Ese archivo no es de la Fábrica.');
  if (!/\.(mp4|mov|m4v|webm|png|jpe?g|webp)$/i.test(f) || !existsSync(f)) throw new Error('No encontré ese archivo.');
  const err = await electron.shell.openPath(f);
  if (err) throw new Error(err);
  return { ok: true };
}
