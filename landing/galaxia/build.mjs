// Arma los scripts de la galaxia y del cerebro para la landing del VSL (public/lp/vsl.html).
// Uso: cd landing/galaxia && npm install && npm run build
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';

// Las pantallas reales de la app (app/src, ver app/LEEME.md) con lo mínimo para correr en la landing.
const STUB = `import { createElement } from 'react';
export const supabase = {}; export const unwrap = (x) => x; export const useAuth = () => ({ profile: null });
export const useClaudeOk = () => true; export function useAgentChat() { return {}; }
export const Link = ({ to, children, ...p }) => createElement('a', { href: to, ...p }, children);
export default {};`;
const PATCH = {
  'genesis-ai/GenesisWorkspace.tsx': [["typeof window !== 'undefined' && window.location.pathname.startsWith('/demo')", 'true']],
  'genesis-ai/genesis-ai.css': [['body:has(.gai) { overflow: hidden; }', '']],
  'brand/BrainHologram.tsx': [["'/brand/cerebro-points.bin'", "'/lp/galaxia/cerebro-points.bin'"]],
  'genesis-ai/demo.ts': [
    ['Buscando "oferta suscripción" en el método de Genesis', 'Buscando "hook rate conversión página" en el método de Genesis'],
    // La landing repite la vuelta: con este aviso el ejemplo vuelve a la conversación vacía.
    ['  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);', "  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);\n  useEffect(() => { const f = () => setLines([]); window.addEventListener('gai-demo-reset', f); return () => window.removeEventListener('gai-demo-reset', f); }, []);"],
  ],
};
const appLanding = { name: 'appLanding', setup(b) {
  b.onResolve({ filter: /(lib\/supabase|auth\/AuthContext|useAgentChat|Conexiones)$|^react-router-dom$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: STUB, loader: 'js', resolveDir: process.cwd() }));
  b.onLoad({ filter: /app\/src\/.*\.(tsx?|css)$/ }, (a) => {
    const key = Object.keys(PATCH).find((k) => a.path.endsWith(k));
    if (!key) return;
    let s = readFileSync(a.path, 'utf8');
    for (const [from, to] of PATCH[key]) { if (!s.includes(from)) throw new Error(`${key}: no encontré ${from}`); s = s.split(from).join(to); }
    // En la landing la pantalla de la app es su caja (.lp-gai__app, container-type: size): sus reglas de pantalla
    // chica y sus medidas de pantalla miden la caja, así se ve como la app en una ventana de ese tamaño.
    if (key.endsWith('.css')) s = s.replace(/@media \((max-(?:width|height): \d+px)\)/g, '@container ($1)').replace(/(\d(?:\.\d+)?)vh\b/g, '$1cqh').replace(/(\d(?:\.\d+)?)vw\b/g, '$1cqw');
    return { contents: s, loader: a.path.endsWith('.css') ? 'css' : a.path.endsWith('.tsx') ? 'tsx' : 'ts' };
  });
} };

const out = '../../public/lp/galaxia';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: { galaxia: 'src/galaxia.ts', 'galaxia-tb': 'src/galaxia-tb.ts', cerebro: 'src/cerebro.tsx', 'genesis-ai': 'src/genesis-ai-lp.tsx' },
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
  plugins: [appLanding],
});
copyFileSync('cerebro-points.bin', `${out}/cerebro-points.bin`);
