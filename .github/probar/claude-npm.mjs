// Claude Code instalado con npm en Windows: la app de antes (VIEJA) y la nueva, la salida para el alumno y la pantalla real.
import assert from 'node:assert/strict'; import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const caso = process.argv[2]; const raiz = path.resolve(import.meta.dirname, '../..'); const vieja = process.env.VIEJA;
const de = (base, f) => import(pathToFileURL(path.join(base, 'desktop/src', f)));
const A = await de(vieja, 'claude.js'); const N = await de(raiz, 'claude.js');
const Ai = await de(vieja, 'ai-bridge.js'); const Ni = await de(raiz, 'ai-bridge.js');
const env = { ...process.env }; delete env.ANTHROPIC_API_KEY;
const cmd = (c) => { const r = spawnSync('cmd.exe', ['/d', '/c', c], { encoding: 'utf8' }); console.log(`> ${c}\n${r.stdout}${r.stderr}salida ${r.status}`); return r; };
const estado = async (m) => { try { return await m.authStatus(env, { forzar: true }); } catch (e) { return `TIRA ${e.message}`; } };
const chat = async (m) => { const ev = []; const t = setTimeout(() => m.cancel?.('x'), 90000); await m.run({ requestId: 'x', request: { agent: 'chat', prompt: 'hola' }, env, workspace: mkdtempSync(path.join(os.tmpdir(), 'ws-')), send: (e) => ev.push(`${e.type}:${e.code ?? e.reason ?? ''}:${String(e.message ?? e.result ?? '').slice(0, 160)}`) }); clearTimeout(t); return ev; };
const { _electron } = createRequire(import.meta.url)('playwright'); const exe = createRequire(path.join(raiz, 'desktop/package.json'))('electron');
mkdirSync('fotos', { recursive: true });
async function pantalla(base, n, conectar) {
  const app = await _electron.launch({ executablePath: exe, args: [path.join(base, 'desktop')], env: { ...env, GENESIS_DATOS: mkdtempSync(path.join(os.tmpdir(), 'd-')), GENESIS_NO_UPDATE: '1' } });
  const p = await app.firstWindow(); await p.waitForSelector('input[type=email]', { timeout: 60000 });
  const e = app.waitForEvent('window'); await p.evaluate(() => { window.genesisDesktop.ia.openSettings(); }); const w = await e; await w.waitForTimeout(8000);
  const leer = async () => ({ estado: await w.textContent('#status-text'), texto: await w.textContent('#cuenta-texto'), error: await w.textContent('#error'), paso1: await w.textContent('#paso-1') });
  const antes = await leer(); await w.screenshot({ path: `fotos/${caso}-${n}.png` }).catch(() => {}); let despues; let ventana;
  if (conectar) {
    await w.click('#conectar'); await w.waitForTimeout(10000); despues = await leer(); await w.screenshot({ path: `fotos/${caso}-${n}-conectar.png` }).catch(() => {});
    ventana = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, 'ventanas.ps1'), '-Foto', path.resolve(`fotos/${caso}-${n}-escritorio.png`)], { encoding: 'utf8' }).trim();
  }
  await Promise.race([app.close(), new Promise((r) => setTimeout(r, 8000))]);
  console.log(`PANTALLA ${n}`, JSON.stringify({ antes, despues, ventana }, null, 1)); return { antes, despues, ventana };
}
function instalar(m) { // el script de la app, sin el inicio de sesión (no hay cuenta)
  const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'á b ')), 'c.ps1'); writeFileSync(f, `\ufeff${m.scriptInstalar().replace('auth login --claudeai', '--version')}\r\n`);
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { env, encoding: 'utf8' }); console.log(r.stdout, r.stderr); assert.match(r.stdout, /quedo conectado/);
}
const oficial = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
cmd('where claude');
console.log('VIEJA', A.resolveClaude(), await estado(A)); console.log('NUEVA', N.resolveClaude(), await estado(N));

// 1. El error del alumno, con la app de antes.
assert.match(A.resolveClaude().path, /claude\.cmd$/i); assert.match(await estado(A), /spawn EINVAL/);
const cv = await chat(Ai); console.log('chat VIEJA', cv);
const pv = await pantalla(vieja, 'vieja', true); assert.match(pv.antes.estado, /Revisando/); assert.match(pv.despues.error, /spawn EINVAL/);

// 2. La nueva.
const s = await estado(N);
if (caso === 'npm') {
  assert.match(N.resolveClaude().path, /node_modules.*claude\.exe$/i); assert.equal(s.installed, true); assert.equal(s.error, undefined); assert.equal(s.loggedIn, false);
  const cn = await chat(Ni); console.log('chat NUEVA', cn); assert.ok(!cn.join().includes('EINVAL')); assert.match(cn.join(), /authentication|login|log in|sesi/i);
} else { assert.equal(N.resolveClaude(), null); assert.equal(s.installed, false); }
const pn = await pantalla(raiz, 'nueva', true); assert.match(pn.antes.estado, /Todavía no está conectado/); assert.equal(pn.despues.error, ''); assert.match(pn.despues.estado, /Esperando/); assert.match(pn.ventana, /VISIBLE \S+ \| .*(claude)/i);

// 3. La salida que se le pasó al alumno, con la app de antes.
const u = cmd('npm uninstall -g @anthropic-ai/claude-code'); assert.equal(u.status, 0); cmd('where claude');
console.log('VIEJA sin npm', A.resolveClaude(), existsSync(oficial));
if (!existsSync(oficial)) { assert.equal(A.resolveClaude(), null); const ps = await pantalla(vieja, 'vieja-sin-npm', false); assert.match(ps.antes.estado, /Todavía no está conectado/); instalar(A); }
assert.equal(A.resolveClaude().path.toLowerCase(), oficial.toLowerCase()); const sa = await estado(A); console.log(sa); assert.equal(sa.error, undefined); assert.equal(sa.installed, true);

// 4. Oficial y npm juntos: la nueva usa el oficial.
cmd('npm install -g @anthropic-ai/claude-code'); assert.equal(N.resolveClaude().path.toLowerCase(), oficial.toLowerCase());
const so = await estado(N); assert.equal(so.error, undefined); assert.equal(so.installed, true); const co = await chat(Ni); console.log('chat NUEVA oficial', co); assert.ok(!co.join().includes('EINVAL'));
console.log('TODO BIEN'); process.exit(0);
