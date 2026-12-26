// Saca de la hoja global de la app (app/src/styles.css) solo las reglas que usan sus pantallas
// y las limita a .lp-app, para que no toquen el resto de la landing.
const KEEP = /\.(ia__|card\b|field\b|muted\b|btn\b|btn--|brain\b|brain__|orb\b|topbar__menu|topbar__search|tbc__drop|tb2__|tbp|tbg|tbh|lp\b|lp-|player|cover\b|cover__|bar\b|bar__|back\b|eyebrow|badge|ads\b|ads__|ads--|adc|(?:ex|bs|fn)(?:__|--|\b))/;
function blocks(css) {
  const out = []; let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim();
    let d = 1, j = open + 1;
    while (j < css.length && d) { if (css[j] === '{') d++; else if (css[j] === '}') d--; j++; }
    out.push([head.replace(/\/\*[\s\S]*?\*\//g, '').trim(), css.slice(open + 1, j - 1)]);
    i = j;
  }
  return out;
}
const scope = (sel) => sel.split(',').map((s) => s.trim()).filter(Boolean).map((s) => /^(:root|html|body|\*)/.test(s) ? null : `.lp-app ${s}`).filter(Boolean).join(', ');
export function appRules(css) {
  let out = ''; const frames = [];
  for (const [head, body] of blocks(css)) {
    if (head.startsWith('@keyframes')) { frames.push([head, body]); continue; }
    if (head.startsWith('@media') || head.startsWith('@supports')) {
      let inner = '';
      for (const [h, b] of blocks(body)) if (KEEP.test(h)) { const s = scope(h); if (s) inner += `${s}{${b}}\n`; }
      if (inner) out += `${head}{\n${inner}}\n`;
      continue;
    }
    if (head.startsWith('@')) continue;
    if (KEEP.test(head)) { const s = scope(head); if (s) out += `${s}{${body}}\n`; }
  }
  // Solo las animaciones que usan las reglas que quedaron.
  for (const [head, body] of frames) { const n = head.split(/\s+/)[1]; if (new RegExp(`\\b${n}\\b`).test(out)) out += `${head}{${body}}\n`; }
    // Solo las animaciones que usan las reglas que quedaron.
  for (const [head, body] of frames) { const n = head.split(/\s+/)[1]; if (new RegExp(`\\b${n}\\b`).test(out)) out += `${head}{${body}}\n`; }
  return out;
}
