// Corre la app de verdad y deja manejar la ventana y ver qué links salen al navegador.
import http from 'node:http';
import { BrowserWindow, shell } from 'electron';
// Solo para medir el refuerzo de Mac por separado.
if (process.env.SIN_ELECTRON) BrowserWindow.prototype.setContentProtection = () => {};
const abiertos = [];
shell.openExternal = async (u) => { abiertos.push(u); };
http.createServer((q, r) => {
  const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('8765'));
  const a = q.url.slice(1);
  if (['minimize', 'restore', 'maximize', 'hide', 'show'].includes(a)) w[a]();
  if (a === 'chica') w.setBounds({ x: 0, y: 0, width: 980, height: 660 });
  r.end(JSON.stringify({ abiertos, protegida: w.isContentProtected(), ventanas: BrowserWindow.getAllWindows().map((x) => [x.webContents.getURL().slice(-30), x.isContentProtected()]) }));
}).listen(8766, '127.0.0.1');
await import('../../src/main.js');
