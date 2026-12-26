// Arma los scripts de la galaxia y del cerebro para la landing del VSL (public/lp/vsl.html).
// Uso: cd landing/galaxia && npm install && npm run build
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';

const out = '../../public/lp/galaxia';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { galaxia: 'src/galaxia.ts', 'galaxia-tb': 'src/galaxia-tb.ts', cerebro: 'src/cerebro.tsx' },
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  jsx: 'automatic',
  chunkNames: 'c-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'info',
});
copyFileSync('cerebro-points.bin', `${out}/cerebro-points.bin`);
