// Conexión con Meta del alumno: el token de su usuario del sistema se guarda cifrado en
// SU compu (safeStorage: llavero de macOS, DPAPI en Windows) y nunca vuelve a la web del
// campus ni a la base de Genesis. El campus solo puede pedir lecturas a la Graph API por acá,
// con una lista cerrada de rutas.
import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Versión de la Marketing API (la misma que usa la Fábrica de creativos). */
export const META_VERSION = process.env.META_VERSION || 'v25.0';
const GRAPH = `https://graph.facebook.com/${META_VERSION}`;

const file = () => path.join(app.getPath('userData'), 'meta.json');

function read() {
  if (!existsSync(file())) return {};
  try {
    return JSON.parse(readFileSync(file(), 'utf8'));
  } catch {
    return {};
  }
}

function write(data) {
  writeFileSync(file(), JSON.stringify(data, null, 2), { mode: 0o600 });
}

function token() {
  const data = read();
  if (!data.token || !safeStorage.isEncryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(Buffer.from(data.token, 'base64'));
  } catch {
    return null;
  }
}

async function call(pathAndQuery, params, tok) {
  const url = new URL(`${GRAPH}/${pathAndQuery}`);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v == null) continue;
    url.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const res = await fetch(url, { headers: { Authorization: `Bearer ${tok}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error ?? {};
    // Mensaje de Meta sin el token ni la URL
    throw new Error(`Meta respondió: ${e.message ?? res.statusText}${e.code ? ` (código ${e.code})` : ''}`);
  }
  return body;
}

/** Guarda el token después de comprobar que sirve. */
export async function saveToken(value) {
  const tok = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{40,600}$/.test(tok)) throw new Error('Eso no parece un token de Meta. Copialo entero desde el usuario del sistema.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Esta compu no permite guardar el token cifrado.');
  const me = await call('me', { fields: 'id,name' }, tok);
  write({ ...read(), token: safeStorage.encryptString(tok).toString('base64'), user: { id: me.id, name: me.name }, savedAt: new Date().toISOString() });
  return status();
}

export function clearToken() {
  write({});
  return status();
}

export function setAdAccount(id) {
  const clean = String(id || '').replace(/^act_/, '');
  if (!/^\d{5,25}$/.test(clean)) throw new Error('Cuenta publicitaria inválida.');
  write({ ...read(), adAccount: `act_${clean}` });
  return status();
}

export function status() {
  const data = read();
  return { connected: Boolean(data.token), user: data.user ?? null, adAccount: data.adAccount ?? null, version: META_VERSION, savedAt: data.savedAt ?? null };
}

// Rutas de solo lectura que el campus puede pedir.
const READ_PATHS = [
  /^me$/,
  /^me\/adaccounts$/,
  /^act_\d{5,25}$/,
  /^act_\d{5,25}\/(insights|adsets|ads|campaigns|adspixels|promote_pages)$/,
  /^\d{5,25}$/,
  /^\d{5,25}\/(insights|stats)$/,
];

const READ_PARAMS = new Set(['fields', 'level', 'time_increment', 'time_range', 'limit', 'after', 'date_preset', 'filtering', 'breakdowns', 'action_attribution_windows']);

/** Lectura a la Graph API con el token del alumno. */
export async function get(p, params) {
  const pathname = String(p || '').replace(/^\/+/, '');
  if (!READ_PATHS.some((re) => re.test(pathname))) throw new Error(`Ruta de Meta no permitida: ${pathname}`);
  const tok = token();
  if (!tok) throw new Error('Meta no está conectado en esta compu. Seguí el tutorial de Configuración.');
  // Solo parámetros de lectura conocidos: nada de "method" (que convertiría el GET en escritura)
  // ni campos que devuelvan tokens de páginas o de la app.
  const safe = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (!READ_PARAMS.has(k)) continue;
    if (k === 'fields' && (typeof v !== 'string' || /token|secret|access/i.test(v))) throw new Error('Ese campo de Meta no se puede leer desde el campus.');
    safe[k] = v;
  }
  return call(pathname, safe, tok);
}
