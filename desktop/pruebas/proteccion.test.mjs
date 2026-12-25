// Módulos protegido contra capturas: cuándo se prende y cuándo se apaga (sin Electron).
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { esModulos, protegerModulos, saleDelVideo } from '../src/proteccion.js';

const O = 'https://campus.example';

test('solo Módulos cuenta como Módulos', () => {
  for (const r of ['/modulos', '/modulos/', '/modulos/abc', '/modulos/abc/def?t=1#x', '/Modulos/abc', '//modulos/abc', '/%6dodulos/abc']) assert.ok(esModulos(O + r, O), r);
  for (const r of ['/', '/avance', '/modulosx', '/ia?volver=/modulos', '/lp/modulos', '/test-builder#/modulos']) assert.ok(!esModulos(O + r, O), r);
  assert.ok(!esModulos('https://otro.example/modulos', O));
  assert.ok(!esModulos('', O));
});

test('el link del reproductor no se abre; los recursos del campus sí', () => {
  assert.ok(saleDelVideo('https://www.loom.com/share/abc', 'https://www.loom.com/', O));
  assert.ok(saleDelVideo('https://www.loom.com/share/abc', '', O));
  assert.ok(!saleDelVideo('https://www.loom.com/share/abc', `${O}/`, O));
  assert.ok(!saleDelVideo('https://docs.google.com/document/d/x', '', O));
  assert.ok(!saleDelVideo('https://noloom.com/share/abc', '', O));
});

function ventana(url) {
  const win = new EventEmitter();
  win.webContents = new EventEmitter();
  win.url = url;
  win.webContents.getURL = () => win.url;
  win.isDestroyed = () => false;
  win.ir = (ruta) => {
    win.url = O + ruta;
    win.webContents.emit('did-navigate-in-page', {}, win.url, true);
  };
  const llamadas = [];
  const p = protegerModulos(win, O, { proteger: (_w, a) => llamadas.push(a), margen: 20 });
  return { win, llamadas, p };
}

test('se prende al entrar, sigue entre clases y se apaga al salir', async () => {
  const { win, llamadas, p } = ventana(`${O}/`);
  win.ir('/avance');
  assert.deepEqual(llamadas, []);
  win.ir('/modulos');
  win.ir('/modulos/a/1');
  win.ir('/modulos/a/2');
  assert.deepEqual(llamadas, [true]);
  win.ir('/ia');
  assert.ok(p.activa(), 'no se apaga antes de que cambie el dibujo');
  await esperar(50);
  assert.deepEqual(llamadas, [true, false]);
});

test('salir y volver rápido no la apaga', async () => {
  const { win, llamadas } = ventana(`${O}/`);
  win.ir('/modulos/a/1');
  win.ir('/');
  win.ir('/modulos/a/1');
  await esperar(50);
  assert.deepEqual(llamadas, [true]);
});

test('una clase abierta por link directo se protege antes de cargar', () => {
  const { win, llamadas } = ventana(`${O}/`);
  win.webContents.emit('did-start-navigation', { url: `${O}/modulos/a/1`, isMainFrame: false });
  assert.deepEqual(llamadas, []);
  win.webContents.emit('did-start-navigation', { url: `${O}/modulos/a/1`, isMainFrame: true });
  assert.deepEqual(llamadas, [true]);
});

test('pantalla completa y restaurar la vuelven a poner solo en Módulos', () => {
  const { win, llamadas } = ventana(`${O}/`);
  win.emit('enter-html-full-screen');
  assert.deepEqual(llamadas, []);
  win.ir('/modulos/a/1');
  win.emit('enter-html-full-screen');
  win.emit('restore');
  assert.deepEqual(llamadas, [true, true, true]);
});
