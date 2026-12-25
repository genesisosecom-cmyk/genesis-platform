// Compila native/captura-mac.c para Intel y Apple Silicon en un solo archivo. Solo corre en Mac.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

if (process.platform !== 'darwin') process.exit(0);
const raiz = path.resolve(import.meta.dirname, '..');
const salida = path.join(raiz, 'build', 'captura-mac');
const headers = path.resolve(path.dirname(process.execPath), '..', 'include', 'node');
if (!existsSync(path.join(headers, 'node_api.h'))) throw new Error(`No encontré node_api.h en ${headers}`);
mkdirSync(salida, { recursive: true });
execFileSync(
  'clang',
  ['-O2', '-Wall', '-bundle', '-undefined', 'dynamic_lookup', '-arch', 'x86_64', '-arch', 'arm64', '-mmacosx-version-min=12.0', '-I', headers,
    '-framework', 'CoreGraphics', '-framework', 'CoreFoundation', '-o', path.join(salida, 'captura.node'), path.join(raiz, 'native', 'captura-mac.c')],
  { stdio: 'inherit' },
);
console.log('OK: build/captura-mac/captura.node');
