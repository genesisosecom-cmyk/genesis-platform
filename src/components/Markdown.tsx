import type { ReactNode } from 'react';

/**
 * Markdown mínimo y seguro (sin HTML): títulos, listas, negrita, cursiva y links.
 * Alcanza para los resúmenes de Fathom. Los links se abren en otra pestaña.
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1]) out.push(<a key={k} href={m[2]} target="_blank" rel="noreferrer">{m[1]}</a>);
    else if (m[3]) out.push(<strong key={k}>{m[3]}</strong>);
    else out.push(<em key={k}>{m[4] ?? m[5]}</em>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    blocks.push(list.ordered ? <ol key={`l${blocks.length}`}>{list.items}</ol> : <ul key={`l${blocks.length}`}>{list.items}</ul>);
    list = null;
  };
  text.split('\n').forEach((raw, n) => {
    const line = raw.trimEnd();
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const level = Math.min(4, h[1].length + 2);
      const Tag = `h${level}` as 'h3' | 'h4';
      blocks.push(<Tag key={n}>{inline(h[2], `h${n}`)}</Tag>);
    } else if (ul || ol) {
      const ordered = Boolean(ol);
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push(<li key={n}>{inline((ul ?? ol)![1], `i${n}`)}</li>);
    } else if (!line.trim()) {
      flush();
    } else {
      flush();
      blocks.push(<p key={n}>{inline(line, `p${n}`)}</p>);
    }
  });
  flush();
  return <div className={`md${className ? ` ${className}` : ''}`}>{blocks}</div>;
}
