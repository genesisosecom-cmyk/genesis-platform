#!/usr/bin/env node
// Lleva el cerebro de Genesis a la base de conocimiento del campus (tabla kb_docs),
// para que Genesis AI y los agentes del Test Builder lo lean.
//
// Uso, desde la raíz de genesis-platform:
//   node scripts/cerebro-a-campus.mjs <ruta-al-cerebro> --dry            → cuenta lo que subiría
//   node scripts/cerebro-a-campus.mjs <ruta-al-cerebro> --json out.json  → lo deja en un archivo
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/cerebro-a-campus.mjs <ruta> --push
//   node scripts/cerebro-a-campus.mjs <ruta-al-cerebro> --carpeta <ruta>/cerebro-campus
//        → arma o actualiza la carpeta cerebro-campus del repo (una ficha por archivo). Solo toca
//          los archivos que generó este script (los que tienen "origen:"); los que se escribieron a
//          mano en esa carpeta no se tocan.
//
// Qué lleva: las reglas de Manu, propio/conocimiento, el programa (sin la planificación interna),
// las clases y recursos en texto, la Fábrica de creativos, los principios, las skills activas
// (SKILL.md y references) y las fichas. No lleva fuentes crudas, reuniones, lo confidencial ni
// donde-quedamos. De las fichas saca las fuentes (no se nombran cursos ni creadores).
// Cada documento lleva los agentes que lo usan como base; vacío = todos.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';

const [root, mode = '--dry', out] = process.argv.slice(2);
if (!root || !existsSync(path.join(root, 'propio'))) {
  console.error('Uso: node scripts/cerebro-a-campus.mjs <ruta-al-cerebro> [--dry | --json archivo | --push]');
  process.exit(1);
}

const MAX = 40_000; // caracteres por documento; los más largos se parten
const docs = [];

const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const list = (rel, re = /\.(md|txt)$/) =>
  existsSync(path.join(root, rel))
    ? readdirSync(path.join(root, rel)).filter((f) => re.test(f) && !f.startsWith('_')).sort().map((f) => `${rel}/${f}`)
    : [];
const slugOf = (rel) =>
  rel.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^propio\//, '').replace(/\.(md|txt|html)$/, '')
    .replace(/[^a-z0-9/_.-]+/g, '-').replace(/-+/g, '-').slice(0, 150);

/** HTML de una clase → texto plano legible. */
function htmlToText(html) {
  return html
    .replace(/<(script|style|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<t[dh][^>]*>/gi, ' | ')
    .replace(/<h([1-6])[^>]*>/gi, (_, n) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&[a-z]+;/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

/** Ficha: título y etiquetas del frontmatter, sin fuentes. */
function cleanFicha(text) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { title: null, body: text, tema: null };
  const fm = m[1];
  const get = (k) => (new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(fm)?.[1] ?? '').trim();
  const meta = ['tema', 'subtema', 'estadio', 'formato'].map((k) => (get(k) ? `${k}: ${get(k)}` : '')).filter(Boolean).join(' · ');
  let body = text.slice(m[0].length).replace(/\n## Fuentes?[\s\S]*?(?=\n## |$)/i, '\n');
  return { title: get('titulo') || null, tema: get('tema') || null, body: `${meta}\n\n${body.trim()}` };
}

// Cursos y creadores de afuera: no se nombran al alumno (regla de Manu). Se arma la lista con las
// carpetas de fuentes/ y se sacan las menciones (los paréntesis que solo atribuyen se borran enteros).
const SOURCE_NAMES = (() => {
  const names = new Set(['MRR Ecom Mastery', 'MRR', 'Marca 7D', 'Blue Sense']);
  for (const dir of ['fuentes/youtube', 'fuentes/cursos']) {
    if (!existsSync(path.join(root, dir))) continue;
    for (const f of readdirSync(path.join(root, dir))) {
      if (f === 'manuel-dominguez') continue;
      const words = f.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1));
      if (words.join(' ').length > 3) names.add(words.join(' '));
      if (words.length > 2) names.add(words.slice(0, 2).join(' '));
      // Personas: también el apellido y un nombre de pila poco común
      if (dir.endsWith('youtube') && words.length === 2) {
        if (words[1].length >= 5) names.add(words[1]);
        if (words[0].length >= 6) names.add(words[0]);
      }
    }
  }
  return [...names].sort((a, b) => b.length - a.length);
})();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAME_RE = new RegExp(`\\b(${SOURCE_NAMES.map(esc).join('|')})\\b`, 'gi');
function scrubSources(text) {
  return text
    .replace(/\s*\(([^()\n]{0,80})\)/g, (m, inner) => (NAME_RE.test(inner) ? ((NAME_RE.lastIndex = 0), '') : ((NAME_RE.lastIndex = 0), m)))
    .replace(NAME_RE, 'una fuente externa');
}

function firstHeading(text, fallback) {
  return (/^#\s+(.+)$/m.exec(text)?.[1] ?? fallback).trim().slice(0, 200);
}

function add({ rel, kind, agents, title, body }) {
  body = scrubSources(body.trim());
  if (title) title = scrubSources(title);
  if (body.length < 40) return;
  const base = slugOf(rel);
  const t = title || firstHeading(body, path.basename(rel).replace(/\.\w+$/, ''));
  if (body.length <= MAX) {
    docs.push({ slug: base, kind, title: t, agents, source: rel, body });
    return;
  }
  // Partir por secciones "## " sin pasar el máximo
  const parts = [];
  let cur = '';
  for (const block of body.split(/\n(?=## )/)) {
    if (cur && (cur + '\n' + block).length > MAX) { parts.push(cur); cur = block; } else cur = cur ? `${cur}\n${block}` : block;
  }
  if (cur) parts.push(cur);
  parts.flatMap((p) => (p.length > MAX ? p.match(new RegExp(`[\\s\\S]{1,${MAX}}`, 'g')) : [p])).forEach((p, i, all) => {
    docs.push({ slug: `${base}.p${i + 1}`, kind, title: `${t} (parte ${i + 1} de ${all.length})`, agents, source: rel, body: p });
  });
}

// ---------- Reglas, conocimiento y programa ----------
add({ rel: 'propio/reglas-de-manu.md', kind: 'regla', agents: [], body: read('propio/reglas-de-manu.md') });

const CONOCIMIENTO = {
  'producto-e-investigacion': ['buscador', 'validador', 'investigador'],
  'marca-y-oferta': ['oferta', 'marca'],
  'creativos-funnels-meta': ['estratega', 'creativos', 'lanzador', 'analista', 'meta'],
  'operaciones-y-temporada': ['fiscal', 'tienda'],
  'rail-de-cobro-ar': ['tienda', 'fiscal'],
  'retencion-y-email': ['genesis'],
  'comunicacion-publica': ['genesis'],
  'sistema-de-creadoras-propio': ['creativos'],
};
for (const rel of list('propio/conocimiento')) {
  const k = path.basename(rel, '.md');
  add({ rel, kind: 'conocimiento', agents: CONOCIMIENTO[k] ?? [], body: read(rel) });
}

const PROGRAMA = {
  'programa-genesis': [],
  'adaptacion-argentina': [],
  'nomenclatura-genesis': ['estratega', 'creativos', 'lanzador', 'analista'],
  'sistema-meta-genesis': ['meta', 'estratega', 'lanzador', 'analista'],
  'formatos-creativos-como-se-hacen': ['estratega', 'creativos'],
  'prompt-guiones-para-editor': ['creativos'],
  'fast-roadmap-resto': ['genesis'],
  'modulo-maestria-suscripciones': ['genesis', 'oferta'],
};
for (const [k, agents] of Object.entries(PROGRAMA)) {
  const rel = `propio/programa/${k}.md`;
  if (existsSync(path.join(root, rel))) add({ rel, kind: 'clase', agents, body: read(rel) });
}

for (const rel of list('propio/principios')) add({ rel, kind: 'recurso', agents: [], body: read(rel) });

// ---------- Clases y recursos ----------
const CLASES = {
  'genesis-importante.html': ['genesis'],
  'genesis-como-trabajar-v3.html': ['genesis'],
  'genesis-oferta.html': ['oferta'],
  'genesis-poder-suscripciones.html': ['oferta', 'genesis'],
  'genesis-setup-fiscal.html': ['fiscal'],
  'genesis-meta-teoria.html': ['meta'],
  'genesis-que-creativos-haces.html': ['estratega', 'creativos'],
  'prompt-busqueda-productos.html': ['buscador'],
  'template-candidatos-producto.html': ['buscador'],
  'sop-softwares-precios-absurdos.html': ['buscador'],
  'prompt-configuracion-shopify.html': ['tienda'],
  'guion-campana-lanzamiento.md': ['estratega', 'lanzador', 'meta'],
  'guion-estaticos-plantillas-e-ia.md': ['creativos'],
  'guion-fanpages.md': ['meta'],
  'guion-loom-pixel.md': ['tienda', 'meta'],
  'guion-metricas-relanzar-escalar.md': ['analista'],
  'guion-native-ads.md': ['creativos'],
  'native-ads.md': ['creativos'],
  'guion-setup-vscode-claude-code.md': ['configuracion'],
  'palabras-ocultar-comentarios.txt': ['meta'],
  'palabras-ocultar-comentarios-amplia.txt': ['meta'],
  'politicas-genericas.md': ['tienda'],
  'prompt-replica-estaticos.txt': ['creativos'],
};
for (const [file, agents] of Object.entries(CLASES)) {
  const rel = `propio/clases-y-recursos/${file}`;
  if (!existsSync(path.join(root, rel))) continue;
  const raw = read(rel);
  const body = file.endsWith('.html') ? htmlToText(raw) : raw;
  const title = file.endsWith('.html') ? (/<title>([^<]+)<\/title>/i.exec(raw)?.[1]?.trim() ?? null) : null;
  add({ rel, kind: file.startsWith('prompt') || file.endsWith('.txt') ? 'recurso' : 'clase', agents, title, body });
}

// ---------- Fábrica de creativos ----------
const FABRICA = {
  '00': ['estratega', 'creativos', 'lanzador', 'analista'],
  '01': ['estratega'],
  '02': ['estratega', 'creativos'],
  '03': ['creativos'],
  '04': ['creativos'],
  '05': ['creativos'],
  '06': ['creativos'],
  '07': ['lanzador', 'analista'],
  '08': ['configuracion', 'creativos'],
};
for (const rel of list('propio/fabrica-de-creativos')) {
  add({ rel, kind: 'fabrica', agents: FABRICA[path.basename(rel).slice(0, 2)] ?? [], body: read(rel) });
}

// ---------- Skills activas ----------
const SKILLS = {
  'documento-validacion': ['validador'],
  'documento-fundacional': ['investigador'],
  'brand-board-builder': ['marca'],
  'shopify-landing-sections': ['tienda'],
  'fotos-producto': ['tienda', 'creativos'],
  'product-statics-builder': ['creativos'],
  'native-ads-builder': ['creativos'],
  'copy-anuncios': ['creativos'],
  'hook-script-builder': ['creativos'],
  'klaviyo-email-flows': ['genesis'],
};
for (const [skill, agents] of Object.entries(SKILLS)) {
  const dir = `propio/skills/activas/${skill}`;
  if (!existsSync(path.join(root, dir))) continue;
  add({ rel: `${dir}/SKILL.md`, kind: 'skill', agents, title: `Skill ${skill}`, body: read(`${dir}/SKILL.md`).replace(/^---\n[\s\S]*?\n---\n?/, '') });
  for (const rel of list(`${dir}/references`)) {
    if (path.basename(rel) === 'principios-copy.md') continue; // ya está en principios
    add({ rel, kind: 'skill', agents, body: read(rel) });
  }
}

// ---------- Fichas ----------
const TEMA = {
  producto: ['buscador', 'validador', 'investigador'],
  oferta: ['oferta'],
  creativos: ['estratega', 'creativos'],
  'meta-ads': ['meta', 'estratega', 'lanzador', 'analista'],
  tienda: ['tienda'],
  retencion: ['genesis'],
  marca: ['marca'],
  operaciones: ['fiscal', 'tienda'],
  mentalidad: ['genesis'],
  'google-ads': ['genesis'],
};
for (const rel of list('fichas', /\.md$/)) {
  const f = cleanFicha(read(rel));
  add({ rel, kind: 'conocimiento', agents: TEMA[f.tema] ?? [], title: f.title, body: f.body });
}

// ---------- Salida ----------
const slugs = new Set();
for (const d of docs) {
  if (slugs.has(d.slug)) throw new Error(`Slug repetido: ${d.slug}`);
  slugs.add(d.slug);
}
const byKind = docs.reduce((a, d) => ((a[d.kind] = (a[d.kind] ?? 0) + 1), a), {});
const chars = docs.reduce((a, d) => a + d.body.length, 0);
console.log(`${docs.length} documentos (${Math.round(chars / 1000)} mil caracteres):`, byKind);

if (mode === '--carpeta') {
  // Una ficha por archivo, con su encabezado. Las partes de un documento largo vuelven a juntarse.
  const dir = out || path.join(root, 'cerebro-campus');
  const bySource = new Map();
  for (const d of docs) {
    if (!bySource.has(d.source)) bySource.set(d.source, []);
    bySource.get(d.source).push(d);
  }
  const written = new Set();
  let changed = 0;
  for (const [source, parts] of bySource) {
    const first = parts[0];
    const title = first.title.replace(/ \(parte 1 de \d+\)$/, '');
    const body = parts.map((p) => p.body).join('\n');
    const rel = source.replace(/^propio\//, '').replace(/\.(md|txt|html)$/, '') + '.md';
    const file = path.join(dir, rel);
    const text = [
      '---',
      `tipo: ${first.kind}`,
      `agentes: [${first.agents.join(', ')}]`,
      `titulo: ${JSON.stringify(title)}`,
      `origen: ${source}`,
      '---',
      '',
      body.trim(),
      '',
    ].join('\n');
    written.add(path.resolve(file));
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    changed += 1;
  }
  // Se borran solo las fichas generadas cuyo origen ya no existe.
  let removed = 0;
  const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  for (const f of walk(dir)) {
    if (!f.endsWith('.md') || written.has(path.resolve(f))) continue;
    if (/^origen:/m.test(readFileSync(f, 'utf8').split('\n---')[0])) { unlinkSync(f); removed += 1; }
  }
  console.log(`Carpeta ${dir}: ${bySource.size} fichas, ${changed} nuevas o cambiadas, ${removed} borradas.`);
} else if (mode === '--json') {
  writeFileSync(out || 'kb-docs.json', JSON.stringify(docs));
  console.log(`Guardado en ${out || 'kb-docs.json'}`);
} else if (mode === '--push') {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' };
  for (let i = 0; i < docs.length; i += 50) {
    const batch = docs.slice(i, i + 50).map((d) => ({ ...d, updated_at: new Date().toISOString() }));
    const r = await fetch(`${url}/rest/v1/kb_docs?on_conflict=slug`, { method: 'POST', headers, body: JSON.stringify(batch) });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }
  // Lo que ya no está en el cerebro se borra (las llamadas de Fathom no: esas las maneja la base)
  const existing = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${url}/rest/v1/kb_docs?select=slug&kind=not.in.(llamada,aprendizaje)&order=slug`, { headers: { ...headers, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status} al listar`);
    const page = await r.json();
    existing.push(...page.map((d) => d.slug));
    if (page.length < 1000) break;
  }
  const stale = existing.filter((s) => !slugs.has(s));
  for (let i = 0; i < stale.length; i += 100) {
    const inList = stale.slice(i, i + 100).map((s) => `"${s}"`).join(',');
    const d = await fetch(`${url}/rest/v1/kb_docs?kind=not.in.(llamada,aprendizaje)&slug=in.(${encodeURIComponent(inList)})`, { method: 'DELETE', headers });
    if (!d.ok) throw new Error(`Supabase respondió ${d.status} al borrar`);
  }
  console.log(`Subidos ${docs.length}; borrados ${stale.length} que ya no estaban.`);
}
