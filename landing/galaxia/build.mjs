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
  // Sin WebGL el cerebro no avisa dónde está, y la órbita y la base caían en el medio de la pantalla, encima del título.
  // En la landing siguen el lugar que ya midió la pantalla (inicio o conversación), como pasa con WebGL.
  'brand/GenesisBrain.tsx': [
    ['const o = look?.current.out;', 'const L0 = look?.current as any; const o = L0?.out && L0.out.bw > 0 ? L0.out : L0?.hero ? { ...(L0.ambient ? L0.back : L0.hero), fx: 1 } : undefined;'],
  ],
  'pages/TestBuilderPage.tsx': [
    ["document.querySelector('.shell__main')?.clientWidth || window.innerWidth", "document.querySelector('[data-tb-app]')?.clientWidth || window.innerWidth"],
    ["(typeof window === 'undefined' ? vw : window.innerWidth) >= WIDE", 'vw >= WIDE'],
    // En la app la pantalla arranca arriba; en la landing eso tiraba la página entera al principio al llegar a la sección.
    ['useEffect(() => { window.scrollTo(0, 0); }, []);', ''],
  ],
  // La vuelta de ejemplo cambia de marca sola: que no mueva la página de la landing hasta el informe.
  'ads/BrandScraper.tsx': [["    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });\n", '']],
  // El campo de Genesis AI toma el foco sin mover la página.
  'genesis-ai/Composer.tsx': [['focus: () => area.current?.focus()', 'focus: () => area.current?.focus({ preventScroll: true })']],
  // Anuncios con los datos de ejemplo de su demo (app/src/ads/demo.ts), sin llamar a GetHookd.
  'ads/api.ts': [["if (window.location.pathname.startsWith('/demo/')) {", 'if (true) {']],
  // La landing dice 15 búsquedas por día: el ejemplo no puede mostrar más que eso.
  'ads/demo.ts': [['remaining_today: 47', 'remaining_today: 12']],
  // Contactos abierto, como la demo de la app con ?contactos=1.
  'testbuilder/Contactos.tsx': [["new URLSearchParams(window.location.search).has('contactos')", 'true']],
  // La conversación de ejemplo de la app es del Validador: en la landing se ve solo en el Validador.
  'testbuilder/AgentChat.tsx': [["const demo = test?.id === 'demo';", "const demo = test?.id === 'demo' && agent === 'validador';"]],
  'genesis-ai/GenesisWorkspace.tsx': [["typeof window !== 'undefined' && window.location.pathname.startsWith('/demo')", 'true']],
  // Galaxia en la landing: los nombres de los agentes no se pisan entre sí ni tapan otras estrellas.
  'testbuilder/galaxyScene.ts': [
    ["    const kk = ease(0.8);\n    PATH.forEach((a, i) => {", "    const kk = ease(0.8);\n    const LB: { x: number; y: number; w: number; pr: number; sx: number; sy: number; draw: (ox: number, oy: number) => void }[] = [];\n    PATH.forEach((a, i) => {"],
    ["      const ty = q.y - lift * z + (1 - appear) * 8;", "      const ty0 = q.y - lift * z + (1 - appear) * 8;"],
    ["      const tw = ctx.measureText(label).width + 18 + ico;\n      ctx.globalAlpha = appear;", "      const tw = ctx.measureText(label).width + 18 + ico;\n      LB.push({ x: q.x, y: ty0, w: tw, pr: live ? 3 : sel ? 2 : busy ? 1 : 0, sx: q.x, sy: q.y, draw: (ox: number, oy: number) => {\n      const qx = q.x + ox, ty = ty0 + oy;\n      ctx.font = `500 ${fs}px Geist, \"DM Sans\", system-ui, sans-serif`;\n      ctx.textAlign = 'center';\n      ctx.textBaseline = 'alphabetic';\n      ctx.globalAlpha = appear;"],
    ["      ctx.roundRect(q.x - tw / 2, ty - 15, tw, 22, 11);", "      ctx.roundRect(qx - tw / 2, ty - 15, tw, 22, 11);"],
    ["      const ix = q.x - tw / 2 + 13, iy = ty - 4;", "      const ix = qx - tw / 2 + 13, iy = ty - 4;"],
    ["      ctx.fillText(label, q.x + ico / 2, ty);\n      if (appear > 0.6) {", "      ctx.fillText(label, qx + ico / 2, ty);\n      } });\n      if (appear > 0.6) {"],
    ["        H.push({ id: a.id, x: q.x, y: ty - 4, r: Math.max(14, tw / 2) });\n      }\n    });\n", "        H.push({ id: a.id, x: q.x, y: ty0 - 4, r: Math.max(14, tw / 2) });\n      }\n    });\n    // Landing: cada nombre busca un lugar libre (arriba, abajo o al costado de su estrella) para que ninguno pise a otro.\n    {\n      const pad = 3;\n      const rects: { l: number; t: number; r: number; b: number }[] = [];\n      const hit = (k: number, l: number, t: number, r: number, b: number) => {\n        let s = 0;\n        for (const q of rects) { const x = Math.min(r, q.r) - Math.max(l, q.l), y = Math.min(b, q.b) - Math.max(t, q.t); if (x > 0 && y > 0) s += x * y; }\n        LB.forEach((p, j) => { if (j !== k && p.sx > l - 9 && p.sx < r + 9 && p.sy > t - 9 && p.sy < b + 9) s += 400; });\n        return s;\n      };\n      const order = LB.map((_, k) => k).sort((a, b) => LB[b].pr - LB[a].pr);\n      ctx.globalCompositeOperation = 'source-over';\n      for (const k of order) {\n        const o = LB[k];\n        const up = o.y, dn = o.sy + (o.sy - o.y) + 14, side = o.sy + 4;\n        const cands: [number, number][] = [[0, up], [0, dn], [o.w / 2 + 16, side], [-(o.w / 2 + 16), side], [0, up - 26], [0, dn + 26]];\n        let bx = o.x, byy = up, bs = Infinity;\n        for (const [dx, cy] of cands) {\n          const cx = Math.min(Math.max(o.x + dx, o.w / 2 + 4), free - o.w / 2 - 6);\n          const l = cx - o.w / 2 - pad, r = cx + o.w / 2 + pad, t = cy - 15 - pad, b = cy + 7 + pad;\n          const sc = hit(k, l, t, r, b) + (t < 2 || b > h - 2 ? 1e6 : 0) + (b > h - 78 ? 5e5 : 0);\n          if (sc < bs) { bs = sc; bx = cx; byy = cy; if (sc === 0) break; }\n        }\n        rects.push({ l: bx - o.w / 2 - pad, t: byy - 15 - pad, r: bx + o.w / 2 + pad, b: byy + 7 + pad });\n        o.draw(bx - o.x, byy - o.y);\n      }\n      ctx.globalAlpha = 1;\n    }\n"],
  ],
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
