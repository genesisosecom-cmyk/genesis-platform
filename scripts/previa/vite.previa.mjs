// node vite.previa.mjs <repo> <salida.html> [piezas.ts]: arma la vista previa en un solo archivo.
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const [repo, salida, piezas = 'piezas-ejemplo.ts', aviso = 'Vista previa con datos inventados. Nada se guarda.'] = process.argv.slice(2);
const aca = path.dirname(fileURLToPath(import.meta.url));
const req = createRequire(path.join(repo, 'package.json'));
const mod = async (n) => { const m = await import(pathToFileURL(req.resolve(n)).href); return m.default?.default ?? m.default ?? m; };
const vite = await import(pathToFileURL(path.join(repo, 'node_modules/vite/dist/node/index.js')).href);
const dir = path.join(repo, 'src/__previa');
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
for (const f of ['supabase-falso.ts', 'datos.ts', 'entrada.tsx']) fs.copyFileSync(path.join(aca, f), path.join(dir, f));
fs.copyFileSync(path.join(aca, piezas), path.join(dir, 'piezas.ts'));
try {
  const r = await vite.build({ root: repo, configFile: false, logLevel: 'warn', define: { __AVISO__: JSON.stringify(aviso), 'process.env.NODE_ENV': '"production"' },
    resolve: { alias: { '@': path.join(repo, 'src') } },
    plugins: [{ name: 'falso', enforce: 'pre', resolveId: (id) => (/(^|\/)lib\/supabase$/.test(id) ? path.join(dir, 'supabase-falso.ts') : null) }, (await mod('@vitejs/plugin-react'))(), (await mod('@tailwindcss/vite'))()],
    build: { write: false, cssCodeSplit: false, assetsInlineLimit: 1e8, rollupOptions: { input: path.join(dir, 'entrada.tsx'), output: { format: 'iife', inlineDynamicImports: true } } } });
  const out = [r].flat()[0].output;
  const js = out.filter((o) => o.type === 'chunk').map((o) => o.code).join('\n').replace(/<\/script/gi, '<\\/script');
  const css = out.filter((o) => o.fileName.endsWith('.css')).map((o) => o.source).join('\n');
  fs.mkdirSync(path.dirname(path.resolve(salida)), { recursive: true });
  fs.writeFileSync(salida, `<!DOCTYPE html>\n<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Contenido, vista previa</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
  console.log(salida, Math.round(fs.statSync(salida).size / 1024) + ' KB');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
