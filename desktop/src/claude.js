// Dónde está Claude Code en la compu y si tiene una sesión iniciada.
//
// La app nunca lee, guarda ni toca la credencial de Claude: solo le pregunta
// al binario oficial `claude auth status --json`, que contesta si hay sesión y
// de qué tipo, sin devolver la credencial.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const isWin = process.platform === 'win32';
const exeName = isWin ? 'claude.exe' : 'claude';

/** El Claude Code que el usuario instaló con el instalador oficial, si existe. */
function findInstalledClaude() {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  // Lugares donde lo deja el instalador oficial, por si la app no heredó el PATH.
  dirs.push(path.join(os.homedir(), '.local', 'bin'));
  if (isWin && process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'claude'));
  const names = isWin ? ['claude.exe', 'claude.cmd'] : ['claude'];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/** El binario oficial que viene adentro del Agent SDK, para quien no instaló Claude Code. */
function findBundledClaude() {
  try {
    const pkg = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);
    // En la app empaquetada el binario queda afuera del asar (asarUnpack).
    const file = path.join(path.dirname(pkg), exeName).replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
    return existsSync(file) ? file : null;
  } catch {
    return null;
  }
}

/** Qué Claude Code usa la app: primero el que instaló el usuario, si no el del SDK. */
export function resolveClaude() {
  const installed = findInstalledClaude();
  if (installed) return { path: installed, source: 'instalado' };
  const bundled = findBundledClaude();
  if (bundled) return { path: bundled, source: 'incluido' };
  return null;
}

/** Corre `claude auth status --json` sin ventana. Devuelve solo si hay sesión y de qué tipo. */
export function authStatus(env) {
  const claude = resolveClaude();
  if (!claude) return Promise.resolve({ installed: false, loggedIn: false });
  return new Promise((resolve) => {
    execFile(
      claude.path,
      ['auth', 'status', '--json'],
      // En Windows el primer arranque después de una actualización puede tardar (lo revisa el antivirus).
      { timeout: 30_000, windowsHide: true, env },
      (_err, stdout) => {
        // Sin sesión sale con código 1, pero igual imprime el JSON.
        try {
          const s = JSON.parse(stdout);
          resolve({
            installed: true,
            source: claude.source,
            loggedIn: s.loggedIn === true,
            authMethod: typeof s.authMethod === 'string' ? s.authMethod : undefined,
            apiProvider: typeof s.apiProvider === 'string' ? s.apiProvider : undefined,
          });
        } catch {
          resolve({ installed: true, source: claude.source, loggedIn: false, error: 'Claude Code no contestó' });
        }
      },
    );
  });
}

/** Abre una terminal visible con Claude Code para que el usuario inicie sesión
 * con el flujo de Anthropic. La app no participa del login. */
export function openLoginTerminal() {
  const claude = resolveClaude();
  if (!claude) return false;
  if (isWin) {
    spawn('cmd.exe', ['/c', 'start', '"Claude Code"', 'cmd', '/k', `"${claude.path}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  } else if (process.platform === 'darwin') {
    spawn('osascript', ['-e', `tell application "Terminal" to do script "${claude.path.replace(/"/g, '\\"')}"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('x-terminal-emulator', ['-e', claude.path], { detached: true, stdio: 'ignore' }).unref();
  }
  return true;
}

/**
 * Para quien no tiene Claude Code: abre una terminal visible con el instalador oficial de Anthropic (los
 * comandos de code.claude.com/docs/en/setup). No pide permisos de administrador y lo deja en
 * ~/.local/bin, que es donde lo busca findInstalledClaude.
 */
export function openInstallTerminal() {
  if (isWin) {
    const ps = 'irm https://claude.ai/install.ps1 | iex; Write-Host ""; Write-Host "Cuando termine, volve a Genesis Campus."';
    const b64 = Buffer.from(ps, 'utf16le').toString('base64');
    spawn('cmd.exe', ['/c', 'start', '"Instalar Claude Code"', 'powershell', '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  } else if (process.platform === 'darwin') {
    spawn('osascript', ['-e', 'tell application "Terminal" to do script "curl -fsSL https://claude.ai/install.sh | bash"', '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
  } else return false;
  return true;
}
