// Sube una versión de la app a Vercel Blob para que las apps instaladas se actualicen solas.
//
//   BLOB_READ_WRITE_TOKEN=... node scripts/subir-version.mjs <carpeta con el instalador y latest.yml> <canal>
//
// <canal> es "prueba" o "alumnos": cada uno tiene su carpeta en el almacenamiento, así la
// versión de prueba nunca se instala encima de la de los alumnos.
// Sube el instalador y su .blockmap (para que la próxima baje solo lo que cambió) y al final
// latest.yml, que es lo que mira la app. Deja las últimas 3 versiones y borra las más viejas.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { put, list, del } from '@vercel/blob';

const [dir, canal] = process.argv.slice(2);
if (!dir || !['prueba', 'alumnos'].includes(canal)) {
  console.error('Uso: node scripts/subir-version.mjs <carpeta> <prueba|alumnos>');
  process.exit(1);
}
if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.error('Falta BLOB_READ_WRITE_TOKEN (el secreto del almacenamiento de Vercel).');
  process.exit(1);
}
const GUARDAR = 3;

const latest = readFileSync(path.join(dir, 'latest.yml'), 'utf8');
const version = /^version:\s*(.+)$/m.exec(latest)?.[1].trim();
const instalador = /^path:\s*(.+)$/m.exec(latest)?.[1].trim();
if (!version || !instalador) throw new Error('latest.yml no tiene version o path');
const archivos = readdirSync(dir).filter((f) => f === instalador || f === `${instalador}.blockmap`);
if (!archivos.includes(instalador)) throw new Error(`No está ${instalador} en ${dir}`);

const opciones = { access: 'public', addRandomSuffix: false, allowOverwrite: true };
for (const f of archivos) {
  const r = await put(`${canal}/${f}`, readFileSync(path.join(dir, f)), {
    ...opciones,
    multipart: f.endsWith('.exe'),
    cacheControlMaxAge: 60 * 60 * 24 * 365, // los instaladores no cambian: cada versión tiene su nombre
  });
  console.log('subido', r.pathname);
}
// latest.yml al final y con caché corta, así nadie ve una versión que todavía no terminó de subir.
const r = await put(`${canal}/latest.yml`, latest, { ...opciones, contentType: 'text/yaml', cacheControlMaxAge: 60 });
console.log('subido', r.pathname, '→', version);
console.log('Dirección de actualizaciones:', r.url.replace(/latest\.yml$/, ''));

// Limpieza: deja las últimas GUARDAR versiones (el almacenamiento gratis es de 1 GB).
const { blobs } = await list({ prefix: `${canal}/` });
const ver = (p) => /-(\d+\.\d+\.\d+(?:-[\w.]+)?)\.exe(?:\.blockmap)?$/.exec(p)?.[1];
const cmp = (a, b) => a.split(/[.-]/).map(Number).reduce((acc, n, i) => acc || n - (b.split(/[.-]/).map(Number)[i] ?? 0), 0);
const versiones = [...new Set(blobs.map((b) => ver(b.pathname)).filter(Boolean))].sort(cmp).reverse();
const viejas = new Set(versiones.slice(GUARDAR));
const borrar = blobs.filter((b) => viejas.has(ver(b.pathname))).map((b) => b.url);
if (borrar.length) { await del(borrar); console.log('borradas', [...viejas].join(', ')); }
