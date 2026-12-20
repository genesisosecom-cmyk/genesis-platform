#!/usr/bin/env node
// Pasa la carpeta cerebro-campus del repo Cerebro Génesis a la base de conocimiento del campus
// (tabla kb_docs), que leen Genesis AI y los agentes del Test Builder.
// Va en el repo Cerebro Génesis como .github/scripts/cerebro-campus-al-campus.mjs y lo corre la
// acción .github/workflows/cerebro-al-campus.yml con cada cambio en main.
//
// Uso, desde la raíz del repo Cerebro Génesis:
//   node .github/scripts/cerebro-campus-al-campus.mjs . --revisar        → revisa los encabezados y cuenta
//   node .github/scripts/cerebro-campus-al-campus.mjs . --json out.json  → lo deja en un archivo
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node .github/scripts/cerebro-campus-al-campus.mjs . --push
//
// Solo lee cerebro-campus/. Cada archivo .md es una ficha con este encabezado:
//   ---
//   tipo: clase            (clase, conocimiento, skill, sop, regla, fabrica o recurso)
//   agentes: [validador]   (vacío = la leen todos)
//   titulo: "Cómo validar un producto"
//   ---
// Si un encabezado está mal, no sube nada y dice qué archivo arreglar.
// Las llamadas de Fathom no se tocan: esas las maneja la base sola.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const [root = '.', mode = '--revisar', out] = process.argv.slice(2);
const DIR = path.join(root, 'cerebro-campus');
if (!existsSync(DIR)) {
  console.error(`No encontré la carpeta ${DIR}`);
  process.exit(1);
}

const KINDS = ['clase', 'conocimiento', 'skill', 'sop', 'regla', 'fabrica', 'recurso'];
const AGENTS = ['genesis', 'configuracion', 'buscador', 'validador', 'investigador', 'cotizacion', 'fiscal', 'oferta',
  'marca', 'tienda', 'meta', 'estratega', 'creativos', 'lanzador', 'analista'];
const MAX = 40_000; // caracteres por documento; los más largos se parten

const walk = (d) =>
  readdirSync(d, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') && !e.name.startsWith('_'))
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

const slugOf = (rel) =>
  rel.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\.md$/, '').replace(/[^a-z0-9/_.-]+/g, '-').replace(/-+/g, '-').slice(0, 150);

// Cursos y creadores de afuera no se nombran al alumno (regla de Manu): se arma la lista con las
// carpetas de fuentes/ del repo y se sacan las menciones, por si alguna ficha nueva las trae.
const SOURCE_NAMES = (() => {
  const names = new Set(['MRR Ecom Mastery', 'MRR', 'Marca 7D', 'Blue Sense']);
  for (const dir of ['fuentes/youtube', 'fuentes/cursos']) {
    if (!existsSync(path.join(root, dir))) continue;
    for (const f of readdirSync(path.join(root, dir))) {
      if (f === 'manuel-dominguez') continue;
      const words = f.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1));
      if (words.join(' ').length > 3) names.add(words.join(' '));
      if (words.length > 2) names.add(words.slice(0, 2).join(' '));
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
const scrub = (text) =>
  text
    .replace(/\s*\(([^()\n]{0,80})\)/g, (m, inner) => (NAME_RE.test(inner) ? ((NAME_RE.lastIndex = 0), '') : ((NAME_RE.lastIndex = 0), m)))
    .replace(NAME_RE, 'una fuente externa');

/** Encabezado de la ficha: tipo, agentes y título. */
function parse(text, rel, errors) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) { errors.push(`${rel}: falta el encabezado (las líneas entre ---)`); return null; }
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line.trim());
    if (kv) fm[kv[1]] = kv[2].trim();
  }
  const kind = fm.tipo;
  if (!KINDS.includes(kind)) errors.push(`${rel}: "tipo" tiene que ser uno de ${KINDS.join(', ')} (dice "${kind ?? ''}")`);
  const agents = (fm.agentes ?? '').replace(/^\[|\]$/g, '').split(',').map((a) => a.trim()).filter(Boolean);
  const bad = agents.filter((a) => !AGENTS.includes(a));
  if (bad.length) errors.push(`${rel}: agentes que no existen: ${bad.join(', ')} (los que hay: ${AGENTS.join(', ')})`);
  let title = (fm.titulo ?? '').replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"');
  const body = text.slice(m[0].length).trim();
  if (body.length < 40) errors.push(`${rel}: el texto es muy corto (mínimo 40 caracteres)`);
  if (!title) title = (/^#\s+(.+)$/m.exec(body)?.[1] ?? path.basename(rel, '.md')).trim();
  return { kind, agents, title: scrub(title).slice(0, 200), body: scrub(body) };
}

const docs = [];
const errors = [];
for (const file of walk(DIR).sort()) {
  const rel = path.relative(DIR, file).split(path.sep).join('/');
  if (!rel.endsWith('.md')) continue;
  const f = parse(readFileSync(file, 'utf8'), rel, errors);
  if (!f) continue;
  const base = slugOf(rel);
  const source = `cerebro-campus/${rel}`;
  if (f.body.length <= MAX) {
    docs.push({ slug: base, kind: f.kind, title: f.title, agents: f.agents, source, body: f.body });
    continue;
  }
  // Partir por secciones "## " sin pasar el máximo
  const parts = [];
  let cur = '';
  for (const block of f.body.split(/\n(?=## )/)) {
    if (cur && (cur + '\n' + block).length > MAX) { parts.push(cur); cur = block; } else cur = cur ? `${cur}\n${block}` : block;
  }
  if (cur) parts.push(cur);
  parts.flatMap((p) => (p.length > MAX ? p.match(new RegExp(`[\\s\\S]{1,${MAX}}`, 'g')) : [p])).forEach((p, i, all) => {
    docs.push({ slug: `${base}.p${i + 1}`, kind: f.kind, title: `${f.title} (parte ${i + 1} de ${all.length})`, agents: f.agents, source, body: p });
  });
}

const slugs = new Set();
for (const d of docs) {
  if (slugs.has(d.slug)) errors.push(`${d.source}: hay otro archivo con el mismo nombre (${d.slug})`);
  slugs.add(d.slug);
}
if (errors.length) {
  console.error(`No subo nada: hay ${errors.length} cosas para arreglar en cerebro-campus.\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
const byKind = docs.reduce((a, d) => ((a[d.kind] = (a[d.kind] ?? 0) + 1), a), {});
const chars = docs.reduce((a, d) => a + d.body.length, 0);
console.log(`${docs.length} documentos (${Math.round(chars / 1000)} mil caracteres):`, byKind);

if (mode === '--json') {
  writeFileSync(out || 'kb-docs.json', JSON.stringify(docs));
  console.log(`Guardado en ${out || 'kb-docs.json'}`);
} else if (mode === '--push') {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ''), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (los secretos del repo)');
  // Las claves nuevas de Supabase (sb_secret_…) van solo en apikey; las viejas (JWT) también en Authorization.
  const auth = key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` };
  const headers = { apikey: key, ...auth, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' };
  for (let i = 0; i < docs.length; i += 50) {
    const batch = docs.slice(i, i + 50).map((d) => ({ ...d, updated_at: new Date().toISOString() }));
    const r = await fetch(`${url}/rest/v1/kb_docs?on_conflict=slug`, { method: 'POST', headers, body: JSON.stringify(batch) });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }
  // Lo que ya no está en la carpeta se borra (las llamadas de Fathom no: esas las maneja la base).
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
  console.log(`Subidos ${docs.length}; borrados ${stale.length} que ya no estaban en cerebro-campus.`);
}
