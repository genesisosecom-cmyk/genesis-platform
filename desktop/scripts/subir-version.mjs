// Sube una versión de la app a Cloudflare R2 para que las apps instaladas se actualicen solas.
//
//   R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=… \
//   node scripts/subir-version.mjs <carpeta con el instalador y latest.yml> <canal> [win|mac]
//
// Con "mac" sube latest-mac.yml, el .zip (lo que usa la actualización automática en Mac) y el .dmg
// (lo que se baja desde la landing). Sin tercer parámetro es Windows, como siempre.
//
// <canal> es "prueba" o "alumnos": cada uno tiene su carpeta en el bucket, así la versión de prueba
// nunca se instala encima de la de los alumnos. Sube el instalador y su .blockmap (para que la
// próxima baje solo lo que cambió) y al final latest.yml, que es lo que mira la app. Deja las
// últimas 3 versiones y borra las más viejas.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';

const [dir, canal, plataforma = 'win'] = process.argv.slice(2);
if (!dir || !['prueba', 'alumnos'].includes(canal) || !['win', 'mac'].includes(plataforma)) {
  console.error('Uso: node scripts/subir-version.mjs <carpeta> <prueba|alumnos> [win|mac]');
  process.exit(1);
}
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT } = process.env;
const faltan = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'].filter((k) => !process.env[k] && !(k === 'R2_ACCOUNT_ID' && R2_ENDPOINT));
if (faltan.length) {
  console.error(`Faltan los secretos de R2: ${faltan.join(', ')}`);
  process.exit(1);
}
const GUARDAR = 3;
const s3 = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  forcePathStyle: Boolean(R2_ENDPOINT),
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

const yml = plataforma === 'mac' ? 'latest-mac.yml' : 'latest.yml';
const latest = readFileSync(path.join(dir, yml), 'utf8');
const version = /^version:\s*(.+)$/m.exec(latest)?.[1].trim();
const instalador = /^path:\s*(.+)$/m.exec(latest)?.[1].trim();
if (!version || !instalador) throw new Error(`${yml} no tiene version o path`);
// Windows: el .exe y su .blockmap. Mac: los .zip que lista latest-mac.yml con sus .blockmap, más el .dmg.
const nombres = new Set([instalador, ...[...latest.matchAll(/^\s*-?\s*url:\s*(.+)$/gm)].map((m) => m[1].trim())]);
const archivos = readdirSync(dir).filter(
  (f) =>
    nombres.has(f) ||
    nombres.has(f.replace(/\.blockmap$/, '')) ||
    (plataforma === 'mac' && f.endsWith('.dmg') && f.includes(`-${version}-`)),
);
if (!archivos.includes(instalador)) throw new Error(`No está ${instalador} en ${dir}`);

const subir = (key, body, extra) => s3.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ...extra }));
for (const f of archivos) {
  // Los instaladores no cambian (cada versión tiene su nombre): se pueden guardar en caché un año.
  await subir(`${canal}/${f}`, readFileSync(path.join(dir, f)), {
    ContentType: 'application/octet-stream',
    CacheControl: 'public, max-age=31536000, immutable',
  });
  console.log('subido', `${canal}/${f}`);
}
// Copia con nombre fijo: el link de descarga que no cambia nunca y siempre baja la última versión.
const fijo = plataforma === 'mac' ? 'Genesis-Campus-Mac.dmg' : 'Genesis-Campus-Windows.exe';
const ultimo = plataforma === 'mac' ? archivos.find((f) => f.endsWith('.dmg')) : instalador;
if (ultimo) {
  await subir(`${canal}/${fijo}`, readFileSync(path.join(dir, ultimo)), {
    ContentType: 'application/octet-stream',
    ContentDisposition: `attachment; filename="${fijo}"`,
    CacheControl: 'public, max-age=60',
  });
  console.log('subido', `${canal}/${fijo}`, '=', ultimo);
}
// latest.yml (o latest-mac.yml) al final y sin caché larga, así nadie ve una versión que todavía no
// terminó de subir.
await subir(`${canal}/${yml}`, latest, { ContentType: 'text/yaml', CacheControl: 'public, max-age=60' });
console.log('subido', `${canal}/${yml}`, '→', version);

// Limpieza: deja las últimas GUARDAR versiones.
const { Contents = [] } = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: `${canal}/` }));
const ver = (p) =>
  /-(\d+\.\d+\.\d+(?:-[\w.]+)?)\.exe(?:\.blockmap)?$/.exec(p)?.[1] ||
  /-(\d+\.\d+\.\d+)-(?:universal|arm64|x64)(?:-mac)?\.(?:zip|dmg)(?:\.blockmap)?$/.exec(p)?.[1];
const num = (v) => v.split(/[.-]/).map(Number);
const cmp = (a, b) => num(a).reduce((acc, n, i) => acc || n - (num(b)[i] ?? 0), 0);
const versiones = [...new Set(Contents.map((o) => ver(o.Key)).filter(Boolean))].sort(cmp).reverse();
const viejas = new Set(versiones.slice(GUARDAR));
const borrar = Contents.filter((o) => viejas.has(ver(o.Key))).map((o) => ({ Key: o.Key }));
if (borrar.length) {
  await s3.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET, Delete: { Objects: borrar } }));
  console.log('borradas', [...viejas].join(', '));
}
