// Lo que se sumó para el lanzamiento: volver solo cuando hay internet, conectar Claude y qué puede hacer el campus.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { authStatus, resolveClaude, scriptInstalar, scriptLogin } from '../src/claude.js';
import { limitarPermisos, politicaDeContenido } from '../src/permisos.js';
import { sinVideoFlotante } from '../src/proteccion.js';
import { cuidarConexion } from '../src/sin-conexion.js';

const CAMPUS = 'https://campus.ejemplo';
function ventana() {
  const win = new EventEmitter();
  win.webContents = new EventEmitter();
  win.isDestroyed = () => false;
  win.cargadas = [];
  win.loadURL = async (u) => void win.cargadas.push(u);
  win.loadFile = async (f, o) => void win.cargadas.push(`archivo:${o.query.que}`);
  return win;
}
const opciones = (probar) => ({ inicio: `${CAMPUS}/`, esCampus: (u) => u.startsWith(CAMPUS), cada: 60_000, probar });

test('sin internet muestra la página propia y vuelve adonde estaba', async () => {
  const win = ventana();
  let hay = false;
  const c = cuidarConexion(win, opciones(async () => hay));
  win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', `${CAMPUS}/test-builder`, true);
  assert.deepEqual(win.cargadas, ['archivo:internet']);
  assert.equal(await c.reintentar(), false);
  hay = true;
  assert.equal(await c.reintentar(), true);
  assert.equal(win.cargadas.at(-1), `${CAMPUS}/test-builder`);
  assert.equal(c.activa(), false);
  win.emit('closed');
});

test('una navegación frenada o un video que no carga no muestran la página', () => {
  const win = ventana();
  cuidarConexion(win, opciones(async () => true));
  win.webContents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', `${CAMPUS}/`, true);
  win.webContents.emit('did-fail-load', {}, -106, '', 'https://www.loom.com/embed/x', false);
  win.webContents.emit('did-navigate', {}, `${CAMPUS}/`, 200);
  assert.deepEqual(win.cargadas, []);
});

test('con el campus caído lo dice, y dos reintentos juntos son uno', async () => {
  const win = ventana();
  let veces = 0;
  const c = cuidarConexion(win, opciones(async () => { veces++; return true; }));
  win.webContents.emit('did-navigate', {}, `${CAMPUS}/`, 503);
  assert.deepEqual(win.cargadas, ['archivo:campus']);
  await Promise.all([c.reintentar(), c.reintentar()]);
  assert.equal(veces, 1);
  win.emit('closed');
});

test('conectar Claude usa los comandos oficiales y aguanta rutas raras', () => {
  assert.match(scriptInstalar('win32'), /irm https:\/\/claude\.ai\/install\.ps1 \| iex/);
  assert.match(scriptInstalar('darwin'), /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/);
  assert.match(scriptLogin("C:\\Users\\Ana O'Neil\\claude.exe", 'win32'), /& 'C:\\Users\\Ana O''Neil\\claude\.exe' auth login --claudeai/);
  assert.match(scriptLogin("/Users/ana o'neil/claude", 'darwin'), /'\/Users\/ana o'\\''neil\/claude' auth login --claudeai/);
  // La consola de Windows puede mostrar mal las tildes.
  for (const t of [scriptInstalar('win32'), scriptLogin('x', 'win32')]) assert.match(t, /^[\x00-\x7f]*$/);
});

test('el campus solo corre su código y solo le habla a Supabase', () => {
  const p = politicaDeContenido();
  assert.match(p, /script-src 'self';/);
  assert.match(p, /connect-src 'self' https:\/\/\*\.supabase\.co wss:\/\/\*\.supabase\.co/);
  assert.doesNotMatch(p, /localhost|unsafe-eval/);
  let oyente;
  sinVideoFlotante({ webRequest: { onHeadersReceived: (_f, fn) => { oyente = fn; } } }, CAMPUS, p);
  oyente({ responseHeaders: { server: ['x'] } }, ({ responseHeaders }) => {
    assert.deepEqual(responseHeaders['Content-Security-Policy'], [p]);
    assert.deepEqual(responseHeaders['Permissions-Policy'], ['picture-in-picture=()']);
  });
});

test('permisos: copiar y pantalla completa, nada más', () => {
  let pedir;
  let mirar;
  limitarPermisos({ setPermissionRequestHandler: (f) => { pedir = f; }, setPermissionCheckHandler: (f) => { mirar = f; } });
  const r = (p) => { let v; pedir(null, p, (x) => { v = x; }); return v; };
  assert.equal(r('fullscreen'), true);
  assert.equal(r('clipboard-sanitized-write'), true);
  for (const p of ['media', 'geolocation', 'notifications', 'openExternal']) { assert.equal(r(p), false); assert.equal(mirar(null, p), false); }
});

// Cada caso arma una compu de mentira: la carpeta del usuario y el PATH.
function compu(t) {
  const casa = mkdtempSync(path.join(os.tmpdir(), 'claude-'));
  const antes = {};
  const cambiar = (k, v) => { antes[k] = process.env[k]; process.env[k] = v; };
  for (const k of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) cambiar(k, casa);
  cambiar('PATH', path.join(casa, 'en-el-path'));
  t.after(() => {
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    rmSync(casa, { recursive: true, force: true });
  });
  return (archivo, contenido) => {
    const f = path.join(casa, archivo);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, contenido, { mode: 0o755 });
    return f;
  };
}

test('un Claude Code que no arranca se avisa, no rompe la pantalla', async (t) => {
  const poner = compu(t);
  // Dice ser un programa pero no lo es: el sistema se niega a lanzarlo.
  poner(process.platform === 'win32' ? '.local/bin/claude.exe' : '.local/bin/claude', 'MZ\0\0');
  const s = await authStatus(process.env, { forzar: true });
  assert.equal(s.installed, true);
  assert.equal(s.loggedIn, false);
  assert.ok(s.error);
});

test('en Windows con npm usa el claude.exe de al lado, nunca el claude.cmd', { skip: process.platform !== 'win32' }, (t) => {
  const poner = compu(t);
  const paquete = 'en-el-path/node_modules/@anthropic-ai/claude-code';
  poner('en-el-path/claude.cmd', '@echo off');
  assert.equal(resolveClaude()?.source === 'instalado', false); // npm viejo: como no tenerlo
  poner(`${paquete}/bin/claude.exe`, '#!/bin/sh relleno');
  assert.equal(resolveClaude()?.source === 'instalado', false); // npm a medias: el archivo de relleno no sirve
  const npm = poner(`${paquete}/bin/claude.exe`, 'MZ');
  assert.equal(resolveClaude().path, npm);
  const oficial = poner('.local/bin/claude.exe', 'MZ');
  assert.equal(resolveClaude().path, oficial); // el del instalador oficial gana
});
