// La app de verdad (sin empaquetar) contra el campus publicado: que cargue con las reglas nuevas, que los ajustes
// abran, que "Conectar mi Claude" abra una ventana a la vista y que sin internet se recupere.
import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process'; import { mkdirSync } from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import { createServer } from 'node:http';
const { _electron } = createRequire(import.meta.url)('playwright');
const raiz = path.resolve(import.meta.dirname, '../..'); mkdirSync('/tmp/f', { recursive: true });
const foto = (p, n) => p.screenshot({ path: `/tmp/f/${process.platform}-${n}.png` }).catch((e) => console.log('foto', n, e.message.slice(0, 80)));
const exe = createRequire(path.join(raiz, 'desktop/package.json'))('electron');
const abrir = async (env) => { const app = await _electron.launch({ executablePath: exe, args: [path.join(raiz, 'desktop')], env: { ...process.env, GENESIS_DATOS: path.join(process.env.RUNNER_TEMP, `d${Date.now()}`), GENESIS_NO_UPDATE: '1', ...env } }); return { app, p: await app.firstWindow() }; };
const { app, p } = await abrir({}); const mal = []; p.on('console', (m) => { if (/Content Security|Refused|violates/i.test(m.text())) mal.push(m.text()); });
await p.reload(); await p.waitForSelector('input[type=email]', { timeout: 40000 }); await p.waitForTimeout(2500); await foto(p, 'ingreso');
console.log('url', p.url(), 'info', await p.evaluate(() => JSON.stringify(window.genesisDesktop.app)), 'letra', await p.evaluate(() => document.fonts.size), 'csp', mal);
assert.deepEqual(mal, []);
// Lo que la página no puede hacer ni con un script metido adentro.
console.log('afuera:', await p.evaluate(() => fetch('https://example.com', { mode: 'no-cors' }).then(() => 'SALIÓ', () => 'frenado')));
console.log('supabase:', await p.evaluate(() => fetch('https://zanwrwysbmvgytfzymaz.supabase.co/auth/v1/health').then((r) => r.status, () => 'frenado')));
const espera = app.waitForEvent('window'); await p.evaluate(() => { window.genesisDesktop.ia.openSettings(); }); const w = await espera; await w.waitForTimeout(3000); await foto(w, 'conectar');
console.log('ajustes:', (await w.textContent('#status-text')), '|', await w.textContent('#cuenta-texto'));
await w.click('#conectar'); await w.waitForTimeout(9000); await foto(w, 'esperando'); console.log('después:', await w.textContent('#status-text'), '|', await w.textContent('#paso-1'));
const ventanas = process.platform === 'win32'
  ? execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*conectar-claude*' } | ForEach-Object { $q = Get-Process -Id $_.ProcessId; \"$($q.MainWindowHandle) '$($q.MainWindowTitle)' $($_.CommandLine)\" }"], { encoding: 'utf8' })
  : execFileSync('/bin/bash', ['-c', "pgrep -fl conectar-claude || true"], { encoding: 'utf8' });
console.log('ventana:', ventanas.trim()); assert.match(ventanas, /conectar-claude/);
if (process.platform === 'win32') assert.doesNotMatch(ventanas, /^0 /);
await app.close();
// Sin conexión: un servidor propio que se corta y vuelve.
let sirve = true; const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<h1>campus</h1>'); }); await new Promise((ok) => srv.listen(4555, ok)); const { app: a2, p: p2 } = await abrir({ GENESIS_CAMPUS_URL: 'http://localhost:4555' });
await p2.waitForSelector('h1'); srv.close(); srv.closeAllConnections(); await new Promise((r) => setTimeout(r, 500)); await p2.reload().catch(() => {}); await p2.waitForSelector('#reintentar', { timeout: 15000 }); await foto(p2, 'sin-internet');
await new Promise((ok) => srv.listen(4555, ok)); await p2.waitForFunction(() => location.port === '4555' && document.querySelector('h1')?.textContent === 'campus', null, { timeout: 20000 }); console.log('volvió sola'); await a2.close(); srv.close(); srv.closeAllConnections(); process.exit(0);
