// La de alumnos y la de prueba no se pisan: identidad, datos, dirección y actualizaciones de cada una.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { after, test } from 'node:test';

const archivo = new URL('../src/campus-prueba.json', import.meta.url);
const habia = existsSync(archivo) ? readFileSync(archivo) : null;
after(() => (habia ? writeFileSync(archivo, habia) : rmSync(archivo, { force: true })));
const paquete = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const accion = readFileSync(new URL('../../.github/workflows/app-escritorio.yml', import.meta.url), 'utf8');

test('la oficial abre producción y no lleva nada de prueba', async () => {
  rmSync(archivo, { force: true });
  const c = await import('../src/config.js?oficial');
  assert.equal(c.CANAL, 'alumnos');
  assert.equal(c.CAMPUS_URL, 'https://genesis-platform-pi.vercel.app');
  assert.equal(c.VERCEL_BYPASS, '');
  assert.deepEqual(c.LOGIN_HOSTS, []);
  assert.match(c.UPDATE_URL, /\/alumnos\/$/);
  // El id de la ventana es el del acceso directo: de ahí saca Windows el nombre de la barra de tareas.
  assert.equal(c.APP_ID, paquete.build.appId);
});

test('la de prueba tiene su propia identidad, sus datos y su canal', async () => {
  writeFileSync(archivo, JSON.stringify({ url: 'https://prueba.example', actualizaciones: 'https://r2.example/prueba/' }));
  const p = await import('../src/config.js?prueba');
  const o = { id: paquete.build.appId, datos: 'Genesis Campus App' };
  assert.equal(p.CANAL, 'prueba');
  assert.notEqual(p.APP_ID, o.id);
  assert.ok(accion.includes(`-c.appId=${p.APP_ID} `), 'el appId de la acción tiene que ser el mismo');
  assert.notEqual(p.CARPETA_DATOS, o.datos);
  assert.equal(p.UPDATE_URL, 'https://r2.example/prueba/');
});

test('pagos, landings y descarga van al navegador; el campus queda en la app', async () => {
  const c = await import('../src/config.js?rutas');
  for (const r of ['/api/lp/checkout', '/lp/vsl3', '/f/x', '/activar', '/descargar']) assert.ok(c.isWebOnlyPath(r), r);
  for (const r of ['/', '/test-builder', '/ia', '/anuncios', '/modulos/a/b', '/tienda', '/login']) assert.ok(!c.isWebOnlyPath(r), r);
});
