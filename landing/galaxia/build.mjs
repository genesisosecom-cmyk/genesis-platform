// Arma los scripts de la galaxia y del cerebro para la landing del VSL (public/lp/vsl.html).
// Uso: cd landing/galaxia && npm install && npm run build
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { appRules } from './lib-css.mjs';

// Las pantallas reales de la app (app/src, ver app/LEEME.md) con lo mínimo para correr en la landing.
const STUB = `import { createElement } from 'react';
export const supabase = {}; export const unwrap = (x) => x; export const useAuth = () => ({ profile: null });
export const useClaudeOk = () => true; export function useAgentChat() { return {}; }
export const Link = ({ to, children, ...p }) => createElement('a', { href: to, ...p }, children);
export const useSearchParams = () => [new URLSearchParams(), () => {}];
export default {};`;
const RUNS = resolve('app/src/testbuilder/runs.ts');
// En el Test Builder de la landing el chat de cada agente lee lo que va haciendo su pedido de ejemplo (runs.ts),
// el mismo almacén que usa la demo de la app con ?trabajando=; no llama a nadie.
const CHAT_DEMO = `import { useRun, runKey } from ${JSON.stringify(RUNS)};
export { useAnyChatBusy } from ${JSON.stringify(RUNS)};
export function useAgentChat(agent, test) {
  const r = useRun(runKey(agent, agent === 'genesis' ? null : (test && test.id) || null));
  const lines = [];
  if (r && r.userLine) lines.push(r.userLine);
  if (r && r.busy && r.live) lines.push({ id: 'live', role: 'assistant', content: r.live, streaming: true });
  else if (r && r.savedLine) lines.push(r.savedLine);
  return { lines, loading: false, busy: Boolean(r && r.busy), available: true, error: null, activity: r && r.busy ? r.activity : null,
    steps: r && r.busy ? r.steps : [], startedAt: (r && r.startedAt) || 0, send() {}, cancel() {} };
}`;
// En el Fast Roadmap de la landing, el contenido, el progreso y la clase abierta salen de src/fr-demo.ts.
const FR = resolve('src/fr-demo.ts');
const FR_DEMO = `export { useContent, useProgress, useParams, Navigate, openFileOrLink } from ${JSON.stringify(FR)};
import { createElement } from 'react';
export const Link = ({ to, children, ...p }) => createElement('a', { href: to, ...p }, children);`;
const PATCH = {
  // La clase no tiene video en la landing: el lugar del video queda con el botón de play, sin el texto de "próximamente".
  'components/VideoPlayer.tsx': [['<span className="eyebrow">Video próximamente</span>', '']],
  // La pantalla mide su caja en la landing (no la ventana): se ve como la app en una ventana de ese tamaño.
  'pages/TestBuilderPage.tsx': [
    ["document.querySelector('.shell__main')?.clientWidth || window.innerWidth", "document.querySelector('[data-tb-app]')?.clientWidth || window.innerWidth"],
    ["(typeof window === 'undefined' ? vw : window.innerWidth) >= WIDE", 'vw >= WIDE'],
  ],
  // Anuncios con los datos de ejemplo de su demo (app/src/ads/demo.ts), sin llamar a GetHookd.
  'ads/api.ts': [["if (window.location.pathname.startsWith('/demo/')) {", 'if (true) {']],
  // Contactos abierto, como la demo de la app con ?contactos=1.
  'testbuilder/Contactos.tsx': [["new URLSearchParams(window.location.search).has('contactos')", 'true']],
  // La conversación de ejemplo de la app es del Validador: en la landing se ve solo en el Validador.
  'testbuilder/AgentChat.tsx': [["const demo = test?.id === 'demo';", "const demo = test?.id === 'demo' && agent === 'validador';"]],
  'genesis-ai/GenesisWorkspace.tsx': [["typeof window !== 'undefined' && window.location.pathname.startsWith('/demo')", 'true']],
  'genesis-ai/genesis-ai.css': [['body:has(.gai) { overflow: hidden; }', '']],
  'brand/BrainHologram.tsx': [["'/brand/cerebro-points.bin'", "'/lp/galaxia/cerebro-points.bin'"]],
  'genesis-ai/demo.ts': [
    ['Buscando "oferta suscripción" en el método de Genesis', 'Buscando "hook rate conversión página" en el método de Genesis'],
    // La landing repite la vuelta: con este aviso el ejemplo vuelve a la conversación vacía.
    ['  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);', "  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);\n  useEffect(() => { const f = () => setLines([]); window.addEventListener('gai-demo-reset', f); return () => window.removeEventListener('gai-demo-reset', f); }, []);"],
  ],
};
// Las reglas de pantalla de la app miden su caja en la landing (container-type: size), no la ventana.
const aCaja = (s) => s.replace(/@media ((?:\((?:min|max)-(?:width|height): \d+px\)(?: and )?)+)\s*\{/g, '@container $1 {')
  .replace(/(\d(?:\.\d+)?)vh\b/g, '$1cqh').replace(/(\d(?:\.\d+)?)vw\b/g, '$1cqw');
const appLanding = (stub, frRouter = false) => ({ name: 'appLanding', setup(b) {
  b.onResolve({ filter: stub }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: /useAgentChat$/.test(a.path) ? CHAT_DEMO : /(ContentContext|ProgressContext|content\/files)$/.test(a.path) || (frRouter && a.path === 'react-router-dom') ? FR_DEMO : STUB, loader: /ContentContext|ProgressContext|content\/files/.test(a.path) || (frRouter && a.path === 'react-router-dom') ? 'ts' : 'js', resolveDir: process.cwd() }));
  b.onResolve({ filter: /^app-globals\.css$/ }, () => ({ path: 'app-globals.css', namespace: 'appcss' }));
  b.onLoad({ filter: /.*/, namespace: 'appcss' }, () => ({ contents: aCaja(appRules(readFileSync('app/src/styles.css', 'utf8'))), loader: 'css' }));
  b.onLoad({ filter: /app\/src\/.*\.(tsx?|css)$/ }, (a) => {
    const key = Object.keys(PATCH).find((k) => a.path.endsWith(k));
    if (!key && !a.path.endsWith('.css')) return;
    let s = readFileSync(a.path, 'utf8');
    for (const [from, to] of PATCH[key] ?? []) { if (!s.includes(from)) throw new Error(`${key}: no encontré ${from}`); s = s.split(from).join(to); }
    // En la landing la pantalla de la app es su caja (.lp-gai__app, container-type: size): sus reglas de pantalla
    // chica y sus medidas de pantalla miden la caja, así se ve como la app en una ventana de ese tamaño.
    if (a.path.endsWith('.css')) s = aCaja(s);
    return { contents: s, loader: a.path.endsWith('.css') ? 'css' : a.path.endsWith('.tsx') ? 'tsx' : 'ts' };
  });
} });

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
  plugins: [appLanding(/(lib\/supabase|auth\/AuthContext|useAgentChat|Conexiones)$|^react-router-dom$/)],
});
// El Test Builder de la landing (app/src/pages/TestBuilderPage.tsx en su modo de ejemplo), aparte:
// usa las conexiones reales de la app y el chat de ejemplo de arriba.
await build({
  entryPoints: { 'test-builder': 'src/test-builder-lp.tsx', anuncios: 'src/anuncios-lp.tsx', contactos: 'src/contactos-lp.tsx' },
  splitting: true,
  chunkNames: 'c-[hash]',
  outdir: out,
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_SHOPIFY_FN': 'undefined' },
  legalComments: 'none',
  logLevel: 'info',
  plugins: [appLanding(/(lib\/supabase|auth\/AuthContext|useAgentChat)$|^react-router-dom$/)],
});
// El Fast Roadmap de la landing (app/src/pages/ModuleDetailPage.tsx) con el contenido y el progreso de ejemplo.
await build({
  entryPoints: { 'fast-roadmap': 'src/fast-roadmap-lp.tsx' },
  outdir: out,
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'info',
  plugins: [appLanding(/(lib\/supabase|auth\/AuthContext|content\/ContentContext|progress\/ProgressContext|content\/files)$|^react-router-dom$/, true)],
});
copyFileSync('cerebro-points.bin', `${out}/cerebro-points.bin`);
