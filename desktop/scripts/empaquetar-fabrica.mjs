// Arma la copia de la Fábrica Genesis que va dentro del instalador (build/fabrica).
//
// Toma solo los archivos que Genesis versiona en el repo de la Fábrica (git ls-files: el .gitignore de la
// Fábrica es una lista blanca, así que nunca entran claves, marcas, datos ni videos) y escribe COPIA.json
// con la versión, la huella de las dependencias del motor y la lista de archivos.
//
// Uso: FABRICA_DIR=/ruta/a/fabrica-genesis node scripts/empaquetar-fabrica.mjs
// (por defecto, ../../fabrica-genesis al lado de genesis-platform).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const desktop = path.resolve(import.meta.dirname, '..');
const origen = path.resolve(process.env.FABRICA_DIR || path.join(desktop, '..', '..', 'fabrica-genesis'));
const destino = path.join(desktop, 'build', 'fabrica');

if (!existsSync(path.join(origen, 'fabrica', 'mcp.js'))) {
  console.error(`No encontré la Fábrica en ${origen}. Pasá FABRICA_DIR.`);
  process.exit(1);
}
const git = (...a) => execFileSync('git', ['-C', origen, ...a], { encoding: 'utf8' });
const archivos = git('ls-files', '-z').split('\0').filter(Boolean);
// Por las dudas: nada de claves ni archivos de marcas aunque alguien los haya versionado.
const fuera = (f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.ejemplo');
const lista = archivos.filter((f) => !fuera(f) && existsSync(path.join(origen, f)));
const version = git('describe', '--tags', '--always', '--dirty').trim();
const lock = path.join(origen, 'motor', 'package-lock.json');
const dependencias = createHash('sha256').update(readFileSync(lock)).digest('hex').slice(0, 16);

rmSync(destino, { recursive: true, force: true });
for (const f of lista) {
  const a = path.join(destino, f);
  mkdirSync(path.dirname(a), { recursive: true });
  copyFileSync(path.join(origen, f), a);
}
writeFileSync(path.join(destino, 'COPIA.json'), `${JSON.stringify({ version, dependencias, armada: new Date().toISOString(), archivos: lista }, null, 2)}\n`);
console.log(`Fábrica ${version}: ${lista.length} archivos en build/fabrica`);

// npm entero, con sus dependencias, para instalar el motor de la Fábrica y la herramienta de Shopify.
const npmOrigen = path.join(desktop, 'node_modules', 'npm');
const npmDestino = path.join(desktop, 'build', 'npm');
rmSync(npmDestino, { recursive: true, force: true });
cpSync(npmOrigen, npmDestino, { recursive: true, dereference: true });
for (const dep of ['semver', 'graceful-fs', 'proc-log', '@npmcli/config']) {
  if (!existsSync(path.join(npmDestino, 'node_modules', ...dep.split('/'), 'package.json'))) {
    console.error(`A npm le falta ${dep}: no se puede armar la app.`);
    process.exit(1);
  }
}
const npmVersion = JSON.parse(readFileSync(path.join(npmDestino, 'package.json'), 'utf8')).version;
console.log(`npm ${npmVersion} en build/npm`);
