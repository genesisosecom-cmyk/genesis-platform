// En una compu limpia: instala Claude Code con el mismo texto que usa la app, sin iniciar sesión, y revisa que la app lo encuentre.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
import { authStatus, resolveClaude, scriptInstalar } from '../../desktop/src/claude.js';
const win = process.platform === 'win32';
// Como en la compu de un alumno: sin Git ni bash en el PATH.
const env = { ...process.env }; const k = Object.keys(env).find((x) => x.toLowerCase() === 'path');
env[k] = env[k].split(path.delimiter).filter((d) => !/git|msys|mingw/i.test(d)).join(path.delimiter);
process.env[k] = env[k];
console.log('antes:', resolveClaude()); assert.equal((await authStatus(env)).installed, false);
const dir = mkdtempSync(path.join(os.tmpdir(), 'á b ')); const f = path.join(dir, win ? 'c.ps1' : 'c.command');
// Sin cuenta no hay a dónde entrar: se cambia solo el "auth login" por la versión.
const s = scriptInstalar().replace('auth login --claudeai', '--version'); assert.notEqual(s, scriptInstalar());
writeFileSync(f, win ? `\ufeff${s}\r\n` : `#!/bin/bash\n${s}\n`, { mode: 0o700 });
const t = Date.now();
const r = win ? spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { env, encoding: 'utf8' }) : spawnSync(f, { env: { ...env, TERM: 'xterm' }, encoding: 'utf8' });
console.log(r.stdout, r.stderr, 'salida', r.status, `${Math.round((Date.now() - t) / 1000)} s`);
assert.match(r.stdout, /quedo conectado/);
const c = resolveClaude(); console.log('después:', c); assert.ok(c && existsSync(c.path));
const e = await authStatus(env); console.log('estado:', e);
assert.equal(e.installed, true); assert.equal(e.loggedIn, false); assert.equal(e.error, undefined);
