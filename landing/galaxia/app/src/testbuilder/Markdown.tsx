import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Un link al mismo campus ("/tienda" o la dirección completa del campus) se abre adentro, no en el navegador. */
function rutaInterna(href: string): string | null {
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try {
    const u = new URL(href);
    return u.origin === window.location.origin ? u.pathname + u.search + u.hash : null;
  } catch {
    return null;
  }
}

// Markdown mínimo y seguro para las respuestas de los agentes (sin HTML crudo):
// títulos, párrafos, listas, tablas, citas, bloques de código, negrita, cursiva, código y links.

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(((?:https?:\/\/|\/(?!\/))[^)\s]+)\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = `${key}-${i++}`;
    if (t.startsWith('**')) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (t.startsWith('[')) {
      const label = t.slice(1, t.indexOf(']'));
      const ruta = rutaInterna(m[2]);
      out.push(ruta ? <Link key={k} to={ruta}>{label}</Link> : <a key={k} href={m[2]} target="_blank" rel="noreferrer noopener">{label}</a>);
    } else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const LIST = /^\s*([-*•]|\d+[.)])\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;
const indentOf = (l: string) => l.replace(/\t/g, '  ').search(/\S/);
function dedent(ls: string[]) {
  const min = Math.min(...ls.filter((l) => l.trim()).map(indentOf));
  return ls.map((l) => l.replace(/\t/g, '  ').slice(min)).join('\n');
}

export default function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `b${i}`;
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      blocks.push(<pre key={k}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(4, h[1].length + 2);
      const Tag = `h${level}` as 'h3' | 'h4' | 'h5' | 'h6';
      blocks.push(<Tag key={k}>{inline(h[2], k)}</Tag>);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push(
        <div key={k} className="md__table"><table>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, `${k}h${j}`)}</th>)}</tr></thead>
          <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c, `${k}r${ri}c${j}`)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (LIST.test(line)) {
      // Listas con sub-listas: lo que viene con más sangría va adentro del ítem de arriba,
      // y una lista numerada arranca en su número (para que "3." no se vuelva "1.").
      const ind = indentOf(line);
      const ordered = ORDERED.test(line);
      const start = ordered ? parseInt(line.trim(), 10) || 1 : 1;
      const items: { text: string; sub: string[] }[] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) {
          // Una línea vacía sigue la lista solo si lo de abajo es otro ítem o sigue la sub-lista.
          const nx = lines[i + 1] ?? '';
          if (LIST.test(nx) && (indentOf(nx) > ind + 1 || ORDERED.test(nx) === ordered)) { i++; continue; }
          break;
        }
        if (indentOf(l) > ind + 1 && items.length) { items[items.length - 1].sub.push(l); i++; continue; }
        if (!LIST.test(l) || ORDERED.test(l) !== ordered) break;
        items.push({ text: l.replace(LIST, ''), sub: [] });
        i++;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={k} {...(ordered && start !== 1 ? { start } : {})}>
          {items.map((it, j) => (
            <li key={j}>{inline(it.text, `${k}-${j}`)}{it.sub.length ? <Markdown text={dedent(it.sub)} /> : null}</li>
          ))}
        </List>,
      );
      continue;
    }
    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push(<blockquote key={k}>{inline(body.join(' '), k)}</blockquote>);
      continue;
    }
    if (/^-{3,}$/.test(line.trim())) { blocks.push(<hr key={k} />); i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*([-*•]|\d+[.)])\s+|\s*\|)/.test(lines[i])) para.push(lines[i++]);
    if (!para.length) { blocks.push(<p key={k}>{inline(lines[i++], k)}</p>); continue; }
    blocks.push(<p key={k}>{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, `${k}-${j}`)}</Fragment>)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
