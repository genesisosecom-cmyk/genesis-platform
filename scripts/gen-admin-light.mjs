// Genera src/admin/admin-light-legacy.css: para el modo claro del panel admin,
// recorre src/styles.css y reescribe los colores pensados para fondo oscuro
// (blancos translúcidos, fondos casi negros, textos claros) en su versión clara.
// Correr con: node scripts/gen-admin-light.mjs
import fs from 'node:fs';
import postcss from 'postcss';

const SRC = 'src/styles.css';
const OUT = 'src/admin/admin-light-legacy.css';
const SCOPE = 'body.admin-ui--light';

// Hex oscuros/claros puntuales → equivalente en claro.
const HEX = {
  '#ff8a5c': '#b4400c', // aviso/error
  '#ffb08f': '#9a3c0e',
  '#9fd8a8': '#047b5d', // ok
  '#6fcf97': '#047b5d',
  '#e9b38f': '#8a4a1c',
  '#ffd9c2': '#8a4a1c',
  '#a5b0ff': '#4b55c7',
  '#f2c94c': '#8a6100',
  '#5b9dff': '#005bd3',
  '#a78bfa': '#6b46c1',
  '#ff6b6b': '#c70a24',
  '#1b130d': '#ffffff',
  '#120d0a': '#ffffff',
  '#0c0907': '#ebebeb',
  '#0e0b09': '#ffffff',
  '#070504': '#f3f3f3',
  '#050505': '#f1f1f1',
  '#f3ece6': '#303030',
  '#f6f1ec': '#ffffff',
};
// Hex que se dejan como están aunque aparezcan (texto sobre naranja, el naranja).
const KEEP = new Set(['#140802', '#f0641f', '#000', '#fff', '#ffffff', '#000000']);

const SHADOW_PROPS = /shadow|filter/;
const rgbaRe = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g;
const hexRe = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;
const r2 = (n) => Math.round(n * 1000) / 1000;

function convert(prop, value) {
  let changed = false;
  let v = value.replace(rgbaRe, (m, r, g, b, a) => {
    r = +r; g = +g; b = +b; const alpha = a === undefined ? 1 : +a;
    const lum = (r + g + b) / 3;
    if (r === 240 && g === 100 && b === 31) return m; // naranja de Genesis
    if (lum > 200) { // blancos / textos claros translúcidos → negro translúcido
      changed = true;
      if (/^color$|fill/.test(prop)) return `rgba(48, 48, 48, ${r2(Math.min(1, alpha + 0.15))})`;
      return `rgba(0, 0, 0, ${r2(Math.max(0.04, alpha * 0.9))})`;
    }
    if (lum < 45) { // fondos casi negros
      changed = true;
      if (SHADOW_PROPS.test(prop)) return `rgba(26, 26, 26, ${r2(Math.min(0.2, alpha * 0.35))})`;
      if (alpha >= 0.5) return alpha >= 0.9 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`;
      return `rgba(0, 0, 0, ${r2(alpha * 0.25)})`;
    }
    return m;
  });
  v = v.replace(hexRe, (m) => {
    const k = m.toLowerCase();
    if (KEEP.has(k)) return m;
    if (HEX[k]) { changed = true; return HEX[k]; }
    return m;
  });
  if (/color-scheme/.test(prop) && /dark/.test(v)) { v = v.replace('dark', 'light'); changed = true; }
  return changed ? v : null;
}

const root = postcss.parse(fs.readFileSync(SRC, 'utf8'));
const out = postcss.root();
root.walkRules((rule) => {
  if (rule.parent.type === 'atrule' && /keyframes/.test(rule.parent.name)) return;
  const decls = [];
  rule.each((d) => {
    if (d.type !== 'decl') return;
    const v = convert(d.prop, d.value);
    if (v) decls.push(postcss.decl({ prop: d.prop, value: v, important: d.important }));
  });
  if (!decls.length) return;
  const selector = rule.selectors
    .map((s) => (/^(:root|html|body)\b/.test(s) ? null : `${SCOPE} ${s}`))
    .filter(Boolean)
    .join(',\n');
  if (!selector) return;
  const nr = postcss.rule({ selector });
  decls.forEach((d) => nr.append(d));
  if (rule.parent.type === 'atrule') {
    const at = postcss.atRule({ name: rule.parent.name, params: rule.parent.params });
    at.append(nr);
    out.append(at);
  } else out.append(nr);
});

const header = `/* GENERADO por scripts/gen-admin-light.mjs a partir de src/styles.css: no editar a mano.\n   Modo claro del panel admin: los colores pensados para fondo oscuro, en su versión clara.\n   Lo que está en admin-ui.css se carga después y manda. */\n`;
fs.writeFileSync(OUT, header + out.toString() + '\n');
console.log('ok', out.nodes.length, 'reglas');
