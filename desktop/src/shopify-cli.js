// Shopify por su herramienta oficial (Shopify CLI), sin que el alumno cree la app a mano.
//
// Hoy el alumno entra al Dev Dashboard, crea una app, le pone los permisos, la instala y pega el Client ID
// y el secreto en Mi tienda. Con la CLI la app hace casi todo:
//   1. Instala la CLI de Shopify en la carpeta de datos de la app (con el npm que trae la app).
//   2. El alumno inicia sesión en Shopify en su navegador (la CLI da un link con un código).
//   3. La CLI crea la app "Genesis Campus" en la organización del alumno con los permisos del campus y
//      la publica (una versión de la app, no la tienda).
//   4. La app le muestra el link de instalación en su tienda: tocar "Instalar" es del alumno.
//   5. El campus conecta la tienda con el Client ID y el secreto que dio la CLI (la misma función de hoy).
//
// La sesión vive en una carpeta de la app, no en la de la CLI de la compu. La CLI guarda cada cuenta con su mail
// y, si ya hay una guardada, "auth login" pregunta en la terminal cuál usar: la app no tiene terminal y fallaba
// con "Failed to prompt: Which account would you like to use?" (1.0.2 y anteriores). Con carpeta propia siempre
// hay una sola cuenta, la que el alumno acaba de elegir en el navegador, y las demás no se tocan.
// La contraseña y el código de Shopify los escribe el alumno en la página de Shopify, nunca acá.
import electron from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmCli } from './fabrica-incluida.js';

// Versión exacta: la misma en todas las compus, y ninguna nueva entra sin que la probemos.
const VERSION_CLI = '5.2.9';
const isWin = process.platform === 'win32';
const here = path.dirname(fileURLToPath(import.meta.url));
/** Los mismos permisos que pide Mi tienda (supabase/functions/shopify: REQUIRED_SCOPES + BUILD_SCOPES + PUBLISH_SCOPES). */
export const PERMISOS = ['read_orders', 'read_products', 'write_products', 'read_themes', 'write_themes', 'write_online_store_pages', 'write_legal_policies', 'read_publications', 'write_publications'];

const base = () => path.join(electron.app.getPath('userData'), 'shopify');
const carpetaCli = () => path.join(base(), 'cli');
const carpetaApp = () => path.join(base(), 'app');
const carpetaSesiones = () => path.join(base(), 'sesiones');

/** La sesión en uso: la última que se abrió (también después de cerrar y abrir la app). */
function carpetaSesion() {
  let ultima = 0;
  try {
    ultima = Math.max(0, ...readdirSync(carpetaSesiones()).map(Number).filter(Number.isFinite));
  } catch {
    /* todavía no hay ninguna */
  }
  return path.join(carpetaSesiones(), String(ultima || 1));
}

/**
 * Una carpeta nueva por inicio de sesión, y las anteriores se borran si se puede. No se vacía la misma: la CLI
 * deja procesos cortos atrás que pueden tenerla abierta o volver a escribir la cuenta de antes.
 */
function sesionNueva() {
  let viejas = [];
  try {
    viejas = readdirSync(carpetaSesiones());
  } catch {
    /* primera vez */
  }
  mkdirSync(path.join(carpetaSesiones(), String(Math.max(Date.now(), Number(path.basename(carpetaSesion())) + 1))), { recursive: true });
  for (const v of viejas) {
    try {
      rmSync(path.join(carpetaSesiones(), v), { recursive: true, force: true });
    } catch {
      /* en uso: se borra en el próximo inicio de sesión */
    }
  }
}
const binCli = () => path.join(carpetaCli(), 'node_modules', '@shopify', 'cli', 'bin', 'run.js');

/**
 * Carpeta con "node", "npm" y "git" para la CLI. Las rutas van por variables de entorno y no escritas en los
 * .cmd: así andan también con usuarios de Windows con acentos o espacios.
 */
function carpetaHerramientas() {
  const dir = path.join(base(), 'herramientas');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'git.cjs'), readFileSync(path.join(here, 'shopify-git.cjs')));
  const que = { node: '', npm: 'GENESIS_NPM', git: 'GENESIS_GIT' };
  for (const [nombre, v] of Object.entries(que)) {
    if (isWin) writeFileSync(path.join(dir, `${nombre}.cmd`), `@echo off\r\n"%GENESIS_NODE%" ${v ? `"%${v}%" ` : ''}%*\r\n`);
    else writeFileSync(path.join(dir, nombre), `#!/bin/sh\nexec "$GENESIS_NODE" ${v ? `"$${v}" ` : ''}"$@"\n`, { mode: 0o755 });
  }
  return dir;
}

function entorno({ sesionPropia = true } = {}) {
  const dir = carpetaHerramientas();
  const env = { ...process.env };
  // Nada de lo que la persona tenga configurado para su propia CLI (otra cuenta, otra app, otro token) entra acá.
  for (const k of Object.keys(env)) if (/^SHOPIFY_/i.test(k) && !/^SHOPIFY_(HTTPS?|NO)_PROXY$/i.test(k)) delete env[k];
  for (const k of Object.keys(env)) if (k.toUpperCase() === 'CI') delete env[k];
  const clave = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const sesion = carpetaSesion();
  mkdirSync(sesion, { recursive: true });
  return {
    ...env,
    [clave]: [dir, env[clave] || ''].join(path.delimiter),
    // Dónde guarda la CLI su sesión: cada sistema la busca por una variable distinta.
    ...(!sesionPropia ? {} : isWin ? { APPDATA: sesion } : process.platform === 'darwin' ? { HOME: sesion } : { XDG_CONFIG_HOME: sesion }),
    GENESIS_NODE: process.execPath,
    GENESIS_NPM: npmCli('npm-cli.js') ?? '',
    GENESIS_GIT: path.join(dir, 'git.cjs'),
    GENESIS_SHOPIFY_PERMISOS: PERMISOS.join(','),
    ELECTRON_RUN_AS_NODE: '1',
    SHOPIFY_CLI_NO_ANALYTICS: '1',
    NO_COLOR: '1',
    CI: '',
  };
}

function correr(args, { cwd, alSalir, env, sesionPropia, timeout = 10 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, { cwd: cwd ?? base(), env: { ...entorno({ sesionPropia }), ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    let vencio = false;
    const t = setTimeout(() => {
      vencio = true;
      p.kill();
    }, timeout);
    p.stdout.on('data', (d) => {
      out += d;
      alSalir?.(out + err);
    });
    p.stderr.on('data', (d) => {
      err += d;
      alSalir?.(out + err);
    });
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(vencio ? 'timed out' : soloError(`${err}\n${out}`) || `código ${code}`));
    });
  });
}

/**
 * De todo lo que escribió la CLI, solo el error: con --json viene en la salida común como {"error":{...}}; sin
 * --json, en un recuadro "error" después de los avisos. Los avisos no cuentan para decidir qué decirle al alumno.
 */
export function soloError(t) {
  const js = /^\{"error":.*$/m.exec(t)?.[0];
  if (js) {
    try {
      const { message, tryMessage } = JSON.parse(js).error;
      return limpiar(`${message} ${typeof tryMessage === 'string' ? tryMessage : ''}`).slice(0, 900);
    } catch {
      /* no era el error de la CLI: se usa el texto */
    }
  }
  const sinColor = t.replace(/\x1b\[[0-9;]*m/g, '');
  const i = sinColor.lastIndexOf('─ error ─');
  return i < 0 ? limpiar(sinColor).slice(-900) : limpiar(sinColor.slice(i)).replace(/^error /, '').slice(0, 900);
}

/** Lo que ve el alumno cuando la herramienta de Shopify falla: qué pasó y qué hacer, sin el error en inglés. */
export function explicar(crudo) {
  const t = String(crudo ?? '');
  if (/access[_ ]denied/i.test(t)) return 'No se dio el permiso en la página de Shopify. Tocá Conectar Shopify de nuevo y, en la página que se abre, confirmá el inicio de sesión.';
  if (/device authorization failed|expired[_ ]token/i.test(t)) return 'El inicio de sesión de Shopify se venció antes de terminar. Tocá Conectar Shopify e iniciá sesión de nuevo.';
  if (/failed to prompt|authorization is required|credentials are invalid|no authenticated account|validating auth session|flag not specified/i.test(t)) return 'La sesión de Shopify se cerró. Tocá Conectar Shopify e iniciá sesión de nuevo.';
  if (/ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|getaddrinfo|socket hang up|network|fetch failed|timed out|timeout/i.test(t)) return 'No se pudo hablar con Shopify. Revisá tu conexión a internet y probá de nuevo en un rato.';
  if (/no organization found|no app with client id|permission/i.test(t)) return 'Con esta cuenta Shopify no te deja crear apps en esa tienda. Tocá Usar otra cuenta y entrá con la cuenta dueña de la tienda.';
  return `Shopify no pudo terminar este paso. Probá de nuevo. Si vuelve a pasar, mandale una captura a soporte. Detalle: ${limpiar(t).slice(0, 220)}`;
}

/** Saca los recuadros y colores de la salida de la CLI. */
function limpiar(t) {
  return String(t)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/[╭╮╰╯│─]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function json(t) {
  const i = t.search(/[[{]/);
  if (i < 0) throw new Error(explicar('sin datos'));
  return JSON.parse(t.slice(i));
}

export function instalada() {
  return existsSync(binCli());
}

/** Instala (o deja como está) la CLI de Shopify en la carpeta de la app. */
export async function instalar(aviso = () => {}) {
  if (instalada()) return;
  const npm = npmCli('npm-cli.js');
  if (!npm) throw new Error('Esta versión de la app no trae npm para instalar la herramienta de Shopify.');
  mkdirSync(carpetaCli(), { recursive: true });
  const pkg = path.join(carpetaCli(), 'package.json');
  if (!existsSync(pkg)) writeFileSync(pkg, JSON.stringify({ name: 'genesis-shopify-cli', private: true }, null, 2));
  aviso({ paso: 'instalando', detalle: 'Preparando la herramienta oficial de Shopify. La primera vez tarda uno o dos minutos.' });
  try {
    await correr([npm, 'install', `@shopify/cli@${VERSION_CLI}`, '--no-audit', '--no-fund', '--omit=dev'], { cwd: carpetaCli(), sesionPropia: false });
  } catch (e) {
    console.error('[shopify] npm:', e.message);
    throw new Error('No se pudo bajar la herramienta de Shopify. Revisá tu conexión a internet y el espacio libre en la compu, y probá de nuevo.');
  }
  if (!instalada()) throw new Error('No se pudo instalar la herramienta de Shopify.');
}

async function cli(args, o) {
  try {
    return await correr([binCli(), ...args], o);
  } catch (e) {
    console.error(`[shopify] ${args.slice(0, 2).join(' ')}:`, e.message);
    throw Object.assign(new Error(explicar(e.message)), { crudo: e.message });
  }
}

/**
 * Inicio de sesión en Shopify: la CLI da un link (y un código). La app se lo pasa al campus con `aviso`,
 * el alumno lo abre e inicia sesión en la página de Shopify. Termina cuando el alumno terminó.
 * Cada vez arranca sin ninguna cuenta (en la carpeta de la app, ver arriba): la cuenta se elige en el navegador.
 */
export async function iniciarSesion(aviso = () => {}) {
  await instalar(aviso);
  sesionNueva();
  let visto = false;
  // Sin --no-input: con esa opción la CLI corta antes de dar el link ("Authorization is required to
  // continue, but the current environment does not support interactive prompts") y el alumno nunca ve
  // la página de Shopify. --alias es obligatorio sin terminal, pero no le pone nombre a la cuenta nueva.
  await cli(['auth', 'login', '--alias', 'genesis'], {
    timeout: 15 * 60_000,
    // Que la CLI no abra el navegador: lo abre la app, siempre en el navegador elegido por el alumno.
    env: { CLOUD_SHELL: '1' },
    alSalir: (t) => {
      const limpio = limpiar(t);
      const url = /https:\/\/accounts\.shopify\.com\/\S+(?=\s|$)/.exec(limpio)?.[0]?.replace(/[)\].,]+$/, '');
      const codigo = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(limpio)?.[1];
      if (url && !visto) {
        visto = true;
        aviso({ paso: 'login', url, codigo: codigo ?? null, abierto: /Opened link/i.test(limpio) });
      }
    },
  });
  aviso({ paso: 'sesion', detalle: 'Sesión de Shopify iniciada.' });
}

// Los comandos van sin --auth-alias ("store list" ni siquiera lo acepta): usan la única cuenta de la carpeta.
export async function organizaciones() {
  const r = json(await cli(['organization', 'list', '--json', '--no-input']));
  const lista = Array.isArray(r) ? r : (r.organizations ?? []);
  return lista.map((o) => ({ id: String(o.id), nombre: String(o.businessName ?? o.name ?? o.id) }));
}

export async function tiendas(org) {
  if (!/^\d{1,20}$/.test(String(org))) throw new Error('Organización inválida.');
  const r = json(await cli(['store', 'list', '--organization-id', String(org), '--json', '--no-input']));
  const lista = Array.isArray(r) ? r : (r.stores ?? []);
  return lista
    .map((s) => ({ dominio: String(s.store ?? s.shopDomain ?? s.domain ?? ''), nombre: String(s.name ?? s.shopName ?? '') }))
    .filter((s) => /\.myshopify\.com$/.test(s.dominio));
}

/** Escribe los permisos del campus en shopify.app.toml (sin tocar lo demás). */
function ponerPermisos(dir) {
  const f = path.join(dir, 'shopify.app.toml');
  let t = readFileSync(f, 'utf8');
  const linea = `scopes = "${PERMISOS.join(',')}"`;
  if (/^\s*scopes\s*=.*$/m.test(t)) t = t.replace(/^\s*scopes\s*=.*$/m, linea);
  else if (/^\[access_scopes\]\s*$/m.test(t)) t = t.replace(/^\[access_scopes\]\s*$/m, `[access_scopes]\n${linea}`);
  else t += `\n[access_scopes]\n${linea}\n`;
  writeFileSync(f, t);
}

/**
 * Crea la app "Genesis Campus" en la organización del alumno, con los permisos del campus, y la publica.
 * Devuelve el Client ID y el secreto para conectar Mi tienda, y el link para instalarla en su tienda.
 */
export async function crearApp({ org, tienda }, aviso = () => {}) {
  if (!/^\d{1,20}$/.test(String(org))) throw new Error('Organización inválida.');
  const dominio = String(tienda || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(dominio)) throw new Error('La tienda tiene que ser un dominio .myshopify.com.');
  // Una app por organización: si el alumno cambia de cuenta, no se mezcla con la app de la anterior.
  const padre = path.join(carpetaApp(), String(org));
  const dir = path.join(padre, 'genesis-campus');
  const crear = async () => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    mkdirSync(padre, { recursive: true });
    aviso({ paso: 'creando', detalle: 'Creando la app Genesis Campus en tu Shopify.' });
    await cli(['app', 'init', '--name', 'Genesis Campus', '--path', padre, '--organization-id', String(org), '--template', 'none', '--package-manager', 'npm', '--no-input'], { cwd: padre });
    if (!conApp(dir)) throw new Error('Shopify no creó la app. Probá de nuevo.');
  };
  const publicar = async () => {
    ponerPermisos(dir);
    aviso({ paso: 'publicando', detalle: 'Guardando los permisos de la app.' });
    await cli(['app', 'deploy', '--allow-updates', '--no-input', '--message', 'Permisos del campus Genesis'], { cwd: dir });
  };
  const yaEstaba = conApp(dir);
  if (!yaEstaba) await crear();
  try {
    await publicar();
  } catch (e) {
    // La app de antes ya no está en Shopify (la borraron): se crea otra.
    if (!yaEstaba || !/no app with client id/i.test(e.crudo ?? '')) throw e;
    await crear();
    await publicar();
  }
  const r = json(await cli(['app', 'env', 'show', '--json', '--no-input'], { cwd: dir }));
  const env = Array.isArray(r.variables) ? Object.fromEntries(r.variables.map((v) => [v.name, v.value])) : r;
  const clientId = String(env.SHOPIFY_API_KEY ?? '');
  const secret = String(env.SHOPIFY_API_SECRET ?? '');
  if (!clientId || !secret) throw new Error('Shopify no devolvió las credenciales de la app. Probá de nuevo.');
  const tiendaId = dominio.replace(/\.myshopify\.com$/, '');
  return {
    clientId,
    secret,
    tienda: dominio,
    // Instalar la app en la tienda es del alumno: la app abre esta página y él toca "Instalar".
    instalar: `https://admin.shopify.com/store/${tiendaId}/oauth/install?client_id=${encodeURIComponent(clientId)}`,
  };
}

/** Si en esa carpeta hay una app ya creada en Shopify (con su Client ID). */
function conApp(dir) {
  try {
    return /^\s*client_id\s*=\s*"[^"]+"/m.test(readFileSync(path.join(dir, 'shopify.app.toml'), 'utf8'));
  } catch {
    return false;
  }
}

export function estado() {
  let orgs = [];
  try {
    orgs = readdirSync(carpetaApp());
  } catch {
    /* todavía no se creó ninguna */
  }
  return { instalada: instalada(), appCreada: orgs.some((o) => conApp(path.join(carpetaApp(), o, 'genesis-campus'))) };
}
