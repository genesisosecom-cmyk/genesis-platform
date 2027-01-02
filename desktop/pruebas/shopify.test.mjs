// Shopify: lo que se puede probar sin Electron ni cuentas (el git mínimo que usa su herramienta).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const git = path.join(import.meta.dirname, '..', 'src', 'shopify-git.cjs');
const correr = (args, env = {}) => execFileSync(process.execPath, [git, ...args], { env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' });

test('el git mínimo dice su versión y no hace nada al iniciar el repositorio', () => {
  assert.match(correr(['--version']), /^git version \d+\.\d+\.\d+/);
  assert.equal(correr(['init']), '');
  assert.equal(correr(['checkout', '-b', 'main']), '');
});

test('"clone" deja un proyecto vacío, solo con los permisos del campus', () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'José & cía '));
  try {
    const d = path.join(base, 'download');
    correr(['clone', '--recurse-submodules', '--depth', '1', 'https://github.com/Shopify/plantilla', d], { GENESIS_SHOPIFY_PERMISOS: 'read_orders,write_products' });
    assert.deepEqual(readdirSync(d).sort(), ['package.json', 'shopify.app.toml']);
    const t = readFileSync(path.join(d, 'shopify.app.toml'), 'utf8');
    assert.match(t, /scopes = "read_orders,write_products"/);
    assert.doesNotMatch(t, /metaobject|extensions/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('cualquier otro pedido falla a la vista', () => {
  assert.throws(() => correr(['push']), /no está disponible/);
});
