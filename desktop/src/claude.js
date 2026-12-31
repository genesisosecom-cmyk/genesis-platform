// Dónde está Claude Code en la compu y si tiene una sesión iniciada.
//
// La app nunca lee, guarda ni toca la credencial de Claude: solo le pregunta
// al binario oficial `claude auth status --json`, que contesta si hay sesión y
// de qué tipo, sin devolver la credencial.
import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const isWin = process.platform === 'win32';
const exeName = isWin ? 'claude.exe' : 'claude';

/** Un programa de Windows de verdad: npm puede dejar un archivo de relleno con el mismo nombre si la instalación quedó a medias. */
function esExe(archivo) {
  let fd;
  try {
    fd = openSync(archivo, 'r');
    const b = Buffer.alloc(2);
    return readSync(fd, b, 0, 2, 0) === 2 && b.toString('latin1') === 'MZ';
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** El Claude Code que el usuario instaló, si existe. */
function findInstalledClaude() {
  // Primero donde lo deja el instalador oficial: así, si el del PATH no anda y se instala de nuevo, se usa el nuevo.
  const dirs = [path.join(os.homedir(), '.local', 'bin'), ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
  if (!isWin) return dirs.map((d) => path.join(d, exeName)).find((f) => existsSync(f)) ?? null;
  if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'claude'));
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
  // Con npm, lo que queda en el PATH es claude.cmd, que Node no puede lanzar (spawn EINVAL): se usa el claude.exe
  // que npm guarda al lado. Las versiones viejas de npm no lo traen: es como no tenerlo, y la app instala el oficial.
  return dirs
    .flatMap((d) => [path.join(d, exeName), path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exeName)])
    .find(esExe) ?? null;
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

// Varias pantallas preguntan a la vez (y cada pregunta arranca un proceso): se comparte la que está en curso y,
// por unos segundos, la última respuesta.
const VALE_MS = 2500;
let ultima = null; // { at, clave, valor }
let preguntando = null; // { clave, promesa }

/** Si hay sesión y de qué tipo. `forzar` pregunta de nuevo aunque recién se haya preguntado. */
export function authStatus(env, { forzar = false } = {}) {
  const clave = env?.ANTHROPIC_API_KEY ? 'key' : 'cuenta';
  if (preguntando?.clave === clave) return preguntando.promesa;
  if (!forzar && ultima?.clave === clave && Date.now() - ultima.at < VALE_MS) return Promise.resolve({ ...ultima.valor });
  const promesa = preguntar(env).then((valor) => {
    ultima = { at: Date.now(), clave, valor };
    return { ...valor };
  }).finally(() => {
    if (preguntando?.promesa === promesa) preguntando = null;
  });
  preguntando = { clave, promesa };
  return promesa;
}

/** Corre `claude auth status --json` sin ventana. Devuelve solo si hay sesión y de qué tipo. */
function preguntar(env) {
  const claude = resolveClaude();
  if (!claude) return Promise.resolve({ installed: false, loggedIn: false });
  const noContesto = { installed: true, source: claude.source, loggedIn: false, error: 'Claude Code no contestó' };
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
          resolve(noContesto);
        }
      },
    );
    // Si el sistema ni siquiera lo deja arrancar, execFile tira el error acá mismo en vez de avisar por el callback.
  }).catch(() => noContesto);
}

/** Un texto entre comillas simples para PowerShell y para sh. */
const ps = (t) => `'${String(t).replaceAll("'", "''")}'`;
const sh = (t) => `'${String(t).replaceAll("'", "'\\''")}'`;

/**
 * Abre una terminal visible que corre `script`. Va en un archivo, a la vista, y no en la línea de comandos: así
 * no hay que escapar nada y el antivirus no lo confunde con un comando escondido.
 */
function terminal(script) {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), 'genesis-claude-'));
  if (isWin) {
    const archivo = path.join(carpeta, 'conectar-claude.ps1');
    writeFileSync(archivo, `\ufeff${script}\r\n`);
    spawn('cmd.exe', ['/d', '/c', `start "Conectar Claude" powershell.exe -NoExit -NoLogo -NoProfile -ExecutionPolicy Bypass -File "${archivo}"`], {
      detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: os.homedir(),
    }).unref();
    return true;
  }
  const archivo = path.join(carpeta, 'conectar-claude.command');
  writeFileSync(archivo, `#!/bin/bash\ncd "$HOME"\n${script}\n`, { mode: 0o700 });
  if (process.platform === 'darwin') {
    spawn('open', ['-a', 'Terminal', archivo], { detached: true, stdio: 'ignore' }).unref();
  } else {
    const t = spawn('x-terminal-emulator', ['-e', archivo], { detached: true, stdio: 'ignore' });
    t.on('error', () => {});
    t.unref();
  }
  return true;
}

// Los textos de la terminal van sin tildes: la consola de Windows los puede mostrar mal.
const LISTO = 'Listo: tu Claude quedo conectado. Ya podes cerrar esta ventana y volver a Genesis Campus.';
const NO_ENTRO = 'No se completo el inicio de sesion. Cerra esta ventana y toca Conectar de nuevo en Genesis Campus.';
const ENTRAR = 'Se abre tu navegador: entra con tu cuenta de Claude y toca Autorizar.';

const NO_INSTALO = 'No se pudo instalar. Revisa tu conexion, cerra esta ventana y toca Conectar de nuevo.';
const BAJANDO = 'Paso 1 de 2: instalando Claude Code. Puede tardar unos minutos sin mostrar avance. No cierres esta ventana.';

/** El inicio de sesión de Anthropic (`claude auth login`): abre el navegador y espera. `ruta` ya va citada. */
const entrar = (ruta, plataforma) => (plataforma === 'win32'
  ? [
    `Write-Host ${ps(ENTRAR)}`,
    `& ${ruta} auth login --claudeai`,
    `if ($LASTEXITCODE -eq 0) { Write-Host ''; Write-Host ${ps(LISTO)} -ForegroundColor Green }`,
    `else { Write-Host ''; Write-Host ${ps(NO_ENTRO)} -ForegroundColor Yellow }`,
  ]
  : [
    `echo ${sh(ENTRAR)}`,
    `if ${ruta} auth login --claudeai; then echo; echo ${sh(LISTO)}; else echo; echo ${sh(NO_ENTRO)}; fi`,
  ]);

export function scriptLogin(ruta, plataforma = process.platform) {
  return plataforma === 'win32' ? entrar(ps(ruta), plataforma).join('\r\n') : ['clear', ...entrar(sh(ruta), plataforma)].join('\n');
}

/**
 * Para quien no tiene Claude Code (o tiene uno viejo que no contesta): el instalador oficial de Anthropic
 * (los comandos de code.claude.com/docs/en/setup) y, apenas termina, el inicio de sesión en la misma ventana.
 * No pide permisos de administrador y lo deja en ~/.local/bin, que es donde lo busca findInstalledClaude.
 */
export function scriptInstalar(plataforma = process.platform) {
  if (plataforma === 'win32') {
    return [
      // Con PowerShell 7 instalado, el de Windows puede heredar sus módulos y no encontrar los propios.
      '$env:PSModulePath = "$PSHOME\\Modules;$env:PSModulePath"',
      "$ProgressPreference = 'SilentlyContinue'",
      '[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12',
      `Write-Host ${ps(BAJANDO)}`,
      'try { irm https://claude.ai/install.ps1 | iex } catch { Write-Host $_ }',
      "$claude = Join-Path $env:USERPROFILE '.local\\bin\\claude.exe'",
      `if (-not (Test-Path $claude)) { Write-Host ''; Write-Host ${ps(NO_INSTALO)} -ForegroundColor Yellow; return }`,
      "Write-Host ''",
      "Write-Host 'Paso 2 de 2: inicio de sesion.'",
      ...entrar('$claude', plataforma),
    ].join('\r\n');
  }
  return [
    'clear',
    `echo ${sh(BAJANDO)}`,
    'curl -fsSL https://claude.ai/install.sh | bash',
    'claude="$HOME/.local/bin/claude"',
    `if [ ! -x "$claude" ]; then echo; echo ${sh(NO_INSTALO)}; exit 1; fi`,
    "echo; echo 'Paso 2 de 2: inicio de sesion.'",
    ...entrar('"$claude"', plataforma),
  ].join('\n');
}

/** Abre una terminal visible con el inicio de sesión de Anthropic. La app no participa del login. */
export function openLoginTerminal() {
  const claude = resolveClaude();
  if (!claude) return openInstallTerminal();
  ultima = null;
  return terminal(scriptLogin(claude.path));
}

export function openInstallTerminal() {
  ultima = null;
  if (!isWin && process.platform !== 'darwin') return false;
  return terminal(scriptInstalar());
}
