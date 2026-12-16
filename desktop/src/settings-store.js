// Cómo se conecta la IA: con la cuenta propia de Claude Code o con una API key.
//
// La API key se guarda cifrada con safeStorage (llavero de macOS, DPAPI en
// Windows) y nunca vuelve a la web del campus: solo se le pasa al proceso de
// Claude como variable de entorno.
import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const file = () => path.join(app.getPath('userData'), 'ia.json');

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

/** 'cuenta' = la sesión de Claude Code del usuario. 'apiKey' = su propia API key. */
export function getMode() {
  return read().mode === 'apiKey' ? 'apiKey' : 'cuenta';
}

export function setMode(mode) {
  write({ ...read(), mode: mode === 'apiKey' ? 'apiKey' : 'cuenta' });
}

export function hasApiKey() {
  return Boolean(read().apiKey);
}

export function saveApiKey(value) {
  const key = String(value || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{10,500}$/.test(key)) {
    throw new Error('Eso no parece una API key de Anthropic. Creá una en console.anthropic.com y pegala acá.');
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Esta compu no permite guardar la key cifrada.');
  write({ ...read(), apiKey: safeStorage.encryptString(key).toString('base64'), mode: 'apiKey' });
}

export function clearApiKey() {
  const { apiKey: _drop, ...rest } = read();
  write({ ...rest, mode: 'cuenta' });
}

/** El entorno con el que arranca cada proceso de Claude. */
export function claudeEnv() {
  const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'genesis-campus-desktop/0.1.0' };
  // Una key que venga de la terminal que abrió la app no tiene que pisar la elección del usuario.
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  const data = read();
  if (data.mode === 'apiKey' && data.apiKey && safeStorage.isEncryptionAvailable()) {
    env.ANTHROPIC_API_KEY = safeStorage.decryptString(Buffer.from(data.apiKey, 'base64'));
  }
  return env;
}
