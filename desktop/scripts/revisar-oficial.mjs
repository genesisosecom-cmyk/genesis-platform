// Antes de publicar la app de los alumnos: que adentro no haya nada de la de prueba (la vista previa, su
// clave de Vercel ni el canal de prueba). Lee el app.asar que quedó armado.
//   node scripts/revisar-oficial.mjs release
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const raiz = process.argv[2] || 'release';
const asars = [];
const buscar = (dir) => {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p, { throwIfNoEntry: false })?.isDirectory()) buscar(p);
    else if (n === 'app.asar') asars.push(p);
  }
};
buscar(raiz);
if (!asars.length) throw new Error(`No encontré app.asar en ${raiz}`);
const problemas = [];
for (const f of asars) {
  const buf = readFileSync(f);
  // Cabecera de un asar: 4 enteros de 4 bytes y el JSON con la lista de archivos.
  const lista = JSON.parse(buf.toString('utf8', 16, 16 + buf.readUInt32LE(12)));
  const src = lista.files.src.files;
  if (!src['config.js']) problemas.push(`${f}: no está src/config.js`);
  if (src['campus-prueba.json']) problemas.push(`${f}: trae campus-prueba.json (la configuración de prueba)`);
  if (buf.includes('git-claude-app-prueba')) problemas.push(`${f}: apunta a la vista previa de prueba`);
}
if (problemas.length) {
  console.error(problemas.join('\n'));
  process.exit(1);
}
console.log(`OK: ${asars.length} paquete(s) sin nada de la versión de prueba`);
