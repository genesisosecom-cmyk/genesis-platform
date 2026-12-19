// La Fábrica Genesis viene dentro de la app.
//
// El instalador trae una copia del código de la Fábrica (solo los archivos que Genesis versiona: nada de
// claves, marcas ni videos), armada por scripts/empaquetar-fabrica.mjs. La primera vez, y en cada versión
// nueva de la app, se copia a la carpeta de datos de la app y se instalan las dependencias del motor de
// edición. El alumno no necesita GitHub, la invitación ni instalar Node: todo corre con el Node que ya
// trae la app (Electron en modo Node).
//
// Lo que es del alumno (sus .env, sus marcas en cerebro/, fabrica/datos, pedidos, lo aprendido y lo local)
// no viene en la copia, así que actualizar nunca lo pisa.
import electron from 'electron';
import { spawn } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const isWin = process.platform === 'win32';
const here = path.dirname(fileURLToPath(import.meta.url));

/** Dónde viene la copia: en el instalador, en resources/fabrica; en desarrollo, en build/fabrica. */
export function origen() {
  const dir = electron.app?.isPackaged ? path.join(process.resourcesPath, 'fabrica') : path.join(here, '..', 'build', 'fabrica');
  return existsSync(path.join(dir, 'fabrica', 'mcp.js')) ? dir : null;
}

/** Dónde corre: en los datos de la app (se puede escribir sin permisos de administrador). */
export function destino() {
  return path.join(electron.app.getPath('userData'), 'fabrica-genesis');
}

function leerJson(f) {
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

/** Versión de la copia que trae la app (la escribe el script de empaquetado). */
export function versionIncluida() {
  const o = origen();
  return o ? leerJson(path.join(o, 'COPIA.json')) : null;
}

const marca = () => path.join(destino(), '.copia-de-la-app.json');

/** Si la copia de la app ya está en su lugar y con sus dependencias. */
export function lista() {
  const v = versionIncluida();
  const m = leerJson(marca());
  return Boolean(v && m && m.version === v.version && m.dependencias === v.dependencias && existsSync(path.join(destino(), 'fabrica', 'mcp.js')));
}

/** Copia la lista de archivos de la copia encima de la carpeta de la Fábrica (no borra nada del alumno). */
function copiar(o, d, todo) {
  const lista = leerJson(path.join(o, 'COPIA.json'))?.archivos;
  if (!Array.isArray(lista)) throw new Error('La copia de la Fábrica que trae la app está incompleta.');
  let n = 0;
  for (const rel of lista) {
    if (typeof rel !== 'string' || rel.includes('..') || path.isAbsolute(rel)) continue;
    const de = path.join(o, rel);
    const a = path.join(d, rel);
    if (!existsSync(de)) continue;
    mkdirSync(path.dirname(a), { recursive: true });
    // Misma versión, mismo tamaño y no más viejo: ya está. Con una versión nueva se copia todo.
    if (!todo && existsSync(a)) {
      const s1 = statSync(de);
      const s2 = statSync(a);
      if (s1.size === s2.size && s2.mtimeMs >= s1.mtimeMs) continue;
    }
    copyFileSync(de, a);
    if (/\.(sh|command)$/.test(rel) && !isWin) chmodSync(a, 0o755);
    n++;
  }
  return n;
}

// ---------- Node y npm de la app ----------
// Carpeta con "node" y "npx" que corren el Electron de la app como Node. La Fábrica y el motor llaman a
// "node" y "npx" por nombre: con esta carpeta primero en el PATH, no hace falta tener Node instalado.
// npm viaja entero (con sus propias dependencias) en resources/npm, copiado por scripts/despues-de-empaquetar.cjs:
// como dependencia o como extraResources, el empaquetador le saca node_modules y npm no arranca (pasó en la 0.4.3).
export function npmCli(nombre) {
  const base = electron.app?.isPackaged ? path.join(process.resourcesPath, 'npm', 'bin') : path.join(here, '..', 'node_modules', 'npm', 'bin');
  const f = path.join(base, nombre);
  return existsSync(f) ? f : null;
}

export function carpetaBin() {
  const dir = path.join(electron.app.getPath('userData'), 'bin');
  mkdirSync(dir, { recursive: true });
  const exe = process.execPath;
  const npm = npmCli('npm-cli.js');
  const npx = npmCli('npx-cli.js');
  const escribir = (f, txt) => {
    const ruta = path.join(dir, f);
    if (existsSync(ruta) && readFileSync(ruta, 'utf8') === txt) return;
    writeFileSync(ruta, txt, { mode: 0o755 });
  };
  if (isWin) {
    escribir('node.cmd', `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" %*\r\n`);
    if (npm) escribir('npm.cmd', `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${npm}" %*\r\n`);
    if (npx) escribir('npx.cmd', `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${npx}" %*\r\n`);
  } else {
    const q = (s) => `'${s.replaceAll("'", "'\\''")}'`;
    escribir('node', `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} "$@"\n`);
    if (npm) escribir('npm', `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${q(npm)} "$@"\n`);
    if (npx) escribir('npx', `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${q(npx)} "$@"\n`);
  }
  return dir;
}

/** ffmpeg y ffprobe: los que trae el renderizador de Remotion del motor (no hace falta instalarlos). */
function carpetaFfmpeg(dir) {
  const base = path.join(dir, 'motor', 'node_modules', '@remotion');
  try {
    for (const p of readdirSync(base).filter((x) => x.startsWith('compositor-'))) {
      const d = path.join(base, p);
      if (existsSync(path.join(d, isWin ? 'ffmpeg.exe' : 'ffmpeg'))) return d;
    }
  } catch {
    /* sin motor instalado todavía */
  }
  return null;
}

/** Entorno para correr la Fábrica de la app (y lo que ella lanza). */
export function entorno(dir = destino()) {
  const bin = carpetaBin();
  const ff = carpetaFfmpeg(dir);
  const sep = path.delimiter;
  const clave = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  return {
    [clave]: [bin, process.env[clave] || ''].filter(Boolean).join(sep),
    ELECTRON_RUN_AS_NODE: '1',
    // La copia de la app se actualiza con la app, no sola.
    FAB_ACTUALIZAR: 'no',
    ...(ff ? { FAB_FFMPEG_DIR: ff } : {}),
  };
}

function correr(cmd, args, cwd, env, log) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const cola = [];
    const guardar = (d) => {
      const t = String(d);
      log?.(t);
      cola.push(t);
      if (cola.length > 40) cola.shift();
    };
    p.stdout.on('data', guardar);
    p.stderr.on('data', guardar);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`npm terminó con error (${code}): ${cola.join('').slice(-600)}`))));
  });
}

let preparando = null;

/**
 * Deja la Fábrica de la app lista para usar: copia el código nuevo y, si cambiaron, instala las
 * dependencias del motor. Tarda unos minutos la primera vez (baja Remotion); las siguientes, segundos.
 * `aviso` recibe { paso, detalle } para mostrar el avance.
 */
export function preparar(aviso = () => {}) {
  if (preparando) return preparando;
  preparando = (async () => {
    const o = origen();
    if (!o) throw new Error('Esta versión de la app no trae la Fábrica.');
    const v = versionIncluida();
    const d = destino();
    mkdirSync(d, { recursive: true });
    aviso({ paso: 'copiando', detalle: `Fábrica ${v.version}` });
    const m = leerJson(marca()) ?? {};
    copiar(o, d, m.version !== v.version);
    if (m.dependencias !== v.dependencias || !existsSync(path.join(d, 'motor', 'node_modules'))) {
      const npm = npmCli('npm-cli.js');
      if (!npm) throw new Error('Esta versión de la app no trae npm para instalar el motor de edición.');
      aviso({ paso: 'instalando', detalle: 'Bajando el motor de edición (la primera vez tarda unos minutos).' });
      const env = { ...entorno(d), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
      await correr(process.execPath, [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], path.join(d, 'motor'), env, (t) => aviso({ paso: 'instalando', detalle: t.trim().slice(-200) }));
    }
    writeFileSync(marca(), JSON.stringify({ version: v.version, dependencias: v.dependencias, en: new Date().toISOString() }, null, 2));
    aviso({ paso: 'lista', detalle: `Fábrica ${v.version}` });
    return d;
  })().finally(() => {
    preparando = null;
  });
  return preparando;
}
