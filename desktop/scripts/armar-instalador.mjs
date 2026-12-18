// Arma el instalador de Windows desde Linux (sin wine) y el latest.yml de la actualización.
//
//   node scripts/armar-instalador.mjs <carpeta win-unpacked> <carpeta de salida> [--nombre "Genesis Campus Prueba"] [--clave GenesisCampusPrueba]
//
// Deja en la salida Genesis-Campus-Setup-<versión>.exe y latest.yml. Para publicar una versión
// nueva se suben esos dos archivos (al release de GitHub o a la carpeta de UPDATE_URL).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const [src, out] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
if (!src || !out) { console.error('Uso: node scripts/armar-instalador.mjs <win-unpacked> <salida>'); process.exit(1); }

const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const nombre = opt('--nombre', 'Genesis Campus');
const clave = opt('--clave', 'GenesisCampusDesktop');
const exe = readdirSync(src).find((f) => f.endsWith('.exe') && !/^(Uninstall|elevate)/i.test(f));
if (!exe) { console.error('No encontré el .exe de la app en', src); process.exit(1); }
const archivo = `${nombre.replace(/\s+/g, '-')}-Setup-${version}.exe`;
const salida = path.resolve(out, archivo);

// makensis de NSIS 3 (en Ubuntu: apt install nsis).
const makensis = process.env.MAKENSIS || 'makensis';
execFileSync(makensis, [
  '-V2',
  `-DVERSION=${version}`, `-DAPPNAME=${nombre}`, `-DEXENAME=${exe}`, `-DREGKEY=${clave}`,
  `-DSRC=${path.resolve(src)}`, `-DOUTFILE=${salida}`,
  path.join(root, 'build', 'installer-manual.nsi'),
], { stdio: 'inherit' });

const buf = readFileSync(salida);
const sha512 = createHash('sha512').update(buf).digest('base64');
const size = statSync(salida).size;
const yml = `version: ${version}
files:
  - url: ${archivo}
    sha512: ${sha512}
    size: ${size}
path: ${archivo}
sha512: ${sha512}
releaseDate: '${new Date().toISOString()}'
`;
writeFileSync(path.resolve(out, 'latest.yml'), yml);
console.log(`Listo: ${archivo} (${(size / 1e6).toFixed(1)} MB) y latest.yml`);
