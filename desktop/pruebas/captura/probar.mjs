// Abre la app de verdad contra un campus de mentira (todo rosa) y saca capturas como lo haría un alumno.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
const electron = createRequire(import.meta.url)('electron');
const aca = import.meta.dirname, desktop = path.resolve(aca, '..', '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'cap-'));
const mac = process.platform === 'darwin';
const corre = (c, a, o = {}) => { try { return execFileSync(c, a, { encoding: 'utf8', timeout: 90000, ...o }); } catch (e) { return `error ${e.message.slice(0, 300)} ${e.stdout || ''}`; } };
if (mac) console.log(corre('swiftc', [path.join(aca, 'sck.swift'), '-o', path.join(tmp, 'sck')], { timeout: 300000 }));
const PAG = `<!doctype html><title>campus</title><body style="margin:0;background:#ff00b4;height:100vh"><div id=v style="background:#ff00b4;width:300px;height:200px"></div><iframe id=f src="http://127.0.0.1:8765/externo" allow="fullscreen; picture-in-picture" style="border:0;width:200px;height:80px"></iframe>`;
http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/externo' ? '<body style="background:#ff00b4">x' : PAG); }).listen(8765, '0.0.0.0');
const ud = path.join(tmp, 'ud');
const app = spawn(electron, [path.join(aca, 'envoltorio.mjs'), '--remote-debugging-port=9333', `--user-data-dir=${ud}`], { cwd: desktop, env: { ...process.env, GENESIS_CAMPUS_URL: 'http://localhost:8765' }, stdio: 'inherit' });
let ws, n = 0; const pend = new Map();
for (let i = 0; i < 60 && !ws; i++) {
  await esperar(1000);
  try { const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page' && x.url.includes('localhost:8765')); if (t) { ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); } } catch {}
}
if (!ws) { console.log('no abrió'); process.exit(1); }
ws.onmessage = (m) => { const d = JSON.parse(m.data); pend.get(d.id)?.(d.result); };
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (e) => (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, userGesture: true, returnByValue: true }))?.result?.value;
function bmp(f) {
  const b = readFileSync(f), off = b.readUInt32LE(10), w = b.readInt32LE(18), h = Math.abs(b.readInt32LE(22)), bpp = b.readUInt16LE(28) / 8, fila = Math.ceil((w * bpp) / 4) * 4;
  let c = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = off + y * fila + x * bpp; if (b[i + 2] > 170 && b[i + 1] < 120 && b[i] > 110) c++; }
  return +(c / (w * h)).toFixed(3);
}
const fallas = [];
async function medir(nombre, protegido) {
  await esperar(1500);
  const f = path.join(tmp, 'c.bmp'); const r = {};
  if (mac) {
    const o = corre('screencapture', ['-x', '-t', 'png', path.join(tmp, 'c.png')]); corre('sips', ['-s', 'format', 'bmp', path.join(tmp, 'c.png'), '--out', f]);
    try { r.captura = bmp(f); } catch (e) { r.captura = `sin permiso ${o}`; }
    r.sck = corre(path.join(tmp, 'sck'), []).trim();
  } else {
    const o = corre('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $m=New-Object System.Drawing.Bitmap($b.Width,$b.Height); $g=[System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen(0,0,0,0,$m.Size); $m.Save('${f}',[System.Drawing.Imaging.ImageFormat]::Bmp)`]);
    try { r.captura = bmp(f); } catch (e) { r.captura = `sin permiso ${o}`; }
  }
  const g = corre(electron, [path.join(aca, 'grabador.cjs')]); r.grab = (g.match(/GRAB (.*)/) || [0, g.slice(0, 300)])[1];
  const nums = [r.captura, r.sck && Number(r.sck.replace('SCK ', '')), ...(() => { try { const j = JSON.parse(r.grab); return [j.video, ...j.fuentes.map((x) => x[2])]; } catch { return []; } })()].filter((x) => typeof x === 'number' && !Number.isNaN(x));
  const max = Math.max(...nums), ok = protegido ? max < 0.02 : max > 0.1;
  if (!ok) fallas.push(nombre);
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${nombre} [${protegido ? 'protegido' : 'normal'}] captura=${r.captura} ${r.sck || ''} ${r.grab}`);
}
const ir = (r) => js(`history.pushState({},'','${r}');location.href`);
for (let i = 0; i < 40 && !(await js(`document.title==='campus'&&document.readyState==='complete'`)); i++) await esperar(500);
const parte = process.argv[2];
if (parte === 'd') { await medir('inicio', false); await ir('/modulos/a/1'); await medir('clase', true); }
console.log('sistema', os.release(), corre(mac ? 'sw_vers' : 'cmd', mac ? [] : ['/c', 'ver']).trim());
console.log('pip', await js(`document.pictureInPictureEnabled+' '+('documentPictureInPicture' in window)+' '+('requestPictureInPicture' in HTMLVideoElement.prototype)`));
if (parte === 'a') {
await medir('inicio', false);
await ir('/modulos'); await medir('entrar a Módulos', true);
await ir('/modulos/a/1'); await medir('clase', true);
await cdp('Page.reload'); await medir('recargar en la clase', true);
await js(`document.documentElement.requestFullscreen()`); await esperar(2000); await medir('pantalla completa', true);
await js(`document.exitFullscreen()`); await esperar(2000); await medir('salir de pantalla completa', true);
}
const v = async (a) => (await fetch('http://127.0.0.1:8766/' + a)).json();
if (parte === 'b') {
await ir('/modulos/a/1'); await esperar(500);
await v('minimize'); await esperar(1500); await v('restore'); await medir('minimizar y volver', true);
await v('maximize'); await medir('maximizar', true);
await v('chica'); await medir('achicar', true);
await ir('/ia'); await medir('salir a otra sección', false);
await js(`history.back()`); await medir('atrás a la clase', true);
await js(`history.forward()`); await medir('adelante a otra sección', false);
await js(`location.href='/modulos/a/2'`); await medir('link directo a una clase', true);
await js(`location.href='/'`); await medir('volver al inicio', false);
}
if (parte === 'c') {
  const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.url.includes('/externo'));
  const w2 = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { w2.onopen = r; });
  let k = 0; const enVideo = (e) => new Promise((r) => { const id = ++k; w2.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id === id) r(d.result?.result?.value ?? JSON.stringify(d.result?.exceptionDetails?.text ?? d)); }); w2.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, userGesture: true, returnByValue: true } })); });
  const pip = await enVideo(`(async()=>{const c=document.createElement('canvas');c.getContext('2d').fillRect(0,0,9,9);const v=document.createElement('video');v.muted=true;v.srcObject=c.captureStream();document.body.append(v);await v.play().catch(()=>{});try{await v.requestPictureInPicture();return 'ABRIO'}catch(e){return document.pictureInPictureEnabled+' '+e.name+': '+e.message}})()`);
  console.log('video flotante desde el reproductor:', pip); if (pip === 'ABRIO') fallas.push('pip');
  const ver = async (n, donde, e, sale) => { const antes = (await v('x')).abiertos.length; await donde(e); await esperar(700); const a = (await v('x')).abiertos.slice(antes); const ok = (a.length > 0) === sale; if (!ok) fallas.push(n); console.log(ok ? 'OK  ' : 'FALLA', n, JSON.stringify(a)); };
  const L = 'https://www.loom.com/share/abc', ancla = (rel, target = '_blank') => `(()=>{const a=document.createElement('a');a.href='${L}';a.target='${target}';a.rel='${rel}';document.body.append(a);a.click()})()`;
  await ir('/ia'); await ver('fuera de Módulos: link del reproductor', enVideo, `window.open('${L}');1`, true);
  await ir('/modulos/a/1');
  await ver('clase: window.open del reproductor', enVideo, `window.open('${L}');1`, false);
  await ver('clase: link noreferrer del reproductor', enVideo, ancla('noreferrer'), false);
  await ver('clase: link a toda la ventana', enVideo, ancla('', '_top'), false);
  await ver('clase: recurso de Loom del campus', js, `window.open('${L}','_blank','noopener');1`, true);
  await ver('clase: recurso de Docs del campus', js, `window.open('https://docs.google.com/x','_blank','noopener');1`, true);
  await js(`window.genesisDesktop.ia.openSettings();1`); await esperar(3000);
  const est = await v('x'); console.log('ventana de la IA encima', JSON.stringify(est.ventanas)); if (est.ventanas.length < 2 || est.ventanas.some((x) => !x[1])) fallas.push('modal');
}
console.log(fallas.length ? `FALLAS: ${fallas.join(', ')}` : 'TODO OK');
app.kill(); process.exit(fallas.length ? 1 : 0);
