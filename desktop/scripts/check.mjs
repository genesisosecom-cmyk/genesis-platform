// Revisa la sintaxis de los archivos de la app y que el motor de IA cargue.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'src');
const files = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(c|m)?js$/.test(e.name)) files.push(p);
  }
};
walk(root);
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
await import('../src/ai-bridge.js');
console.log(`OK: ${files.length} archivos`);
