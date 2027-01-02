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
// La contraseña y el código de Shopify los escribe el alumno en la página de Shopify, nunca acá.
import electron from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { carpetaBin, npmCli } from './fabrica-incluida.js';

// Versión exacta: la misma en todas las compus, y ninguna nueva entra sin que la probemos.
const VERSION_CLI = '5.2.9';
const ALIAS = 'genesis';
/** Los mismos permisos que pide Mi tienda (supabase/functions/shopify: REQUIRED_SCOPES + BUILD_SCOPES + PUBLISH_SCOPES). */
export const PERMISOS = ['read_orders', 'read_products', 'write_products', 'read_themes', 'write_themes', 'write_online_store_pages', 'write_legal_policies', 'read_publications', 'write_publications'];

const base = () => path.join(electron.app.getPath('userData'), 'shopify');
const carpetaCli = () => path.join(base(), 'cli');
const carpetaApp = () => path.join(base(), 'app');
const binCli = () => path.join(carpetaCli(), 'node_modules', '@shopify', 'cli', 'bin', 'run.js');

function entorno() {
  const bin = carpetaBin();
  const clave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  return {
    ...process.env,
    [clave]: [bin, process.env[clave] || ''].join(path.delimiter),
    ELECTRON_RUN_AS_NODE: '1',
    SHOPIFY_CLI_NO_ANALYTICS: '1',
    NO_COLOR: '1',
    CI: '',
  };
}

function correr(args, { cwd, alSalir, timeout = 10 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, { cwd: cwd ?? base(), env: entorno(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    const t = setTimeout(() => p.kill(), timeout);
    p.stdout.on('data', (d) => {
      out += d;
      alSalir?.(String(d));
    });
    p.stderr.on('data', (d) => {
      err += d;
      alSalir?.(String(d));
    });
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(limpiar(err || out).slice(-700) || `Shopify CLI terminó con error (${code}).`));
    });
  });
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
  if (i < 0) throw new Error('Shopify CLI no devolvió datos.');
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
  await correr([npm, 'install', `@shopify/cli@${VERSION_CLI}`, '--no-audit', '--no-fund', '--omit=dev'], { cwd: carpetaCli() });
  if (!instalada()) throw new Error('No se pudo instalar la herramienta de Shopify.');
}

const cli = (args, o) => correr([binCli(), ...args], o);

/**
 * Inicio de sesión en Shopify: la CLI da un link (y un código). La app se lo pasa al campus con `aviso`,
 * el alumno lo abre e inicia sesión en la página de Shopify. Termina cuando el alumno terminó.
 */
export async function iniciarSesion(aviso = () => {}) {
  await instalar(aviso);
  let visto = false;
  // Sin --no-input: con esa opción la CLI corta antes de dar el link ("Authorization is required to
  // continue, but the current environment does not support interactive prompts") y el alumno nunca ve
  // la página de Shopify. El inicio de sesión no pregunta nada en la terminal: solo da el link y espera.
  await cli(['auth', 'login', '--alias', ALIAS], {
    timeout: 15 * 60_000,
    alSalir: (t) => {
      const limpio = limpiar(t);
      const url = /https:\/\/accounts\.shopify\.com\/\S+/.exec(limpio)?.[0]?.replace(/[)\].,]+$/, '');
      const codigo = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(limpio)?.[1];
      if (url && !visto) {
        visto = true;
        // "Opened link": la CLI ya abrió el navegador sola; si no pudo ("Open this link"), lo abre la app.
        aviso({ paso: 'login', url, codigo: codigo ?? null, abierto: /Opened link/i.test(limpio) });
      }
    },
  });
  aviso({ paso: 'sesion', detalle: 'Sesión de Shopify iniciada.' });
}

export async function organizaciones() {
  const r = json(await cli(['organization', 'list', '--json', '--no-input', '--auth-alias', ALIAS]));
  const lista = Array.isArray(r) ? r : (r.organizations ?? []);
  return lista.map((o) => ({ id: String(o.id), nombre: String(o.businessName ?? o.name ?? o.id) }));
}

export async function tiendas(org) {
  if (!/^\d{1,20}$/.test(String(org))) throw new Error('Organización inválida.');
  const r = json(await cli(['store', 'list', '--organization-id', String(org), '--json', '--no-input']));
  const lista = Array.isArray(r) ? r : (r.stores ?? []);
  return lista
    .map((s) => ({ dominio: String(s.shopDomain ?? s.domain ?? s.myshopifyDomain ?? ''), nombre: String(s.shopName ?? s.name ?? '') }))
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
  mkdirSync(carpetaApp(), { recursive: true });
  const nombre = 'genesis-campus';
  const dir = path.join(carpetaApp(), nombre);
  if (!existsSync(path.join(dir, 'shopify.app.toml'))) {
    aviso({ paso: 'creando', detalle: 'Creando la app Genesis Campus en tu Shopify.' });
    await cli(['app', 'init', '--name', 'Genesis Campus', '--path', carpetaApp(), '--organization-id', String(org), '--template', 'none', '--no-input', '--auth-alias', ALIAS], { cwd: carpetaApp() });
  }
  if (!existsSync(path.join(dir, 'shopify.app.toml'))) throw new Error('Shopify no creó la app.');
  ponerPermisos(dir);
  aviso({ paso: 'publicando', detalle: 'Guardando los permisos de la app.' });
  await cli(['app', 'deploy', '--allow-updates', '--no-input', '--message', 'Permisos del campus Genesis', '--auth-alias', ALIAS], { cwd: dir });
  const env = json(await cli(['app', 'env', 'show', '--json', '--no-input', '--auth-alias', ALIAS], { cwd: dir }));
  const clientId = String(env.SHOPIFY_API_KEY ?? env.client_id ?? '');
  const secret = String(env.SHOPIFY_API_SECRET ?? env.client_secret ?? '');
  if (!clientId || !secret) throw new Error('Shopify no devolvió las credenciales de la app.');
  const tiendaId = dominio.replace(/\.myshopify\.com$/, '');
  return {
    clientId,
    secret,
    tienda: dominio,
    // Instalar la app en la tienda es del alumno: la app abre esta página y él toca "Instalar".
    instalar: `https://admin.shopify.com/store/${tiendaId}/oauth/install?client_id=${encodeURIComponent(clientId)}`,
  };
}

export function estado() {
  return { instalada: instalada(), appCreada: existsSync(path.join(carpetaApp(), 'genesis-campus', 'shopify.app.toml')) };
}
