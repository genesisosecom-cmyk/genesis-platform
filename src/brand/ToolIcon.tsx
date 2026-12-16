import { useState } from 'react';
import type { Tool } from '../data/content';

const host = (url: string | null) => {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch { return ''; }
};

/** Ícono de una herramienta: el logo del sitio si es un link, el tipo de archivo si se descarga. */
export default function ToolIcon({ tool }: { tool: Tool }) {
  const [failed, setFailed] = useState(false);
  const h = host(tool.url);
  if (tool.filePath) {
    const ext = (tool.fileName?.split('.').pop() || 'archivo').slice(0, 4).toUpperCase();
    return <span className="ticon ticon--file" aria-hidden="true"><span>{ext}</span></span>;
  }
  if (h && !failed) {
    return (
      <span className="ticon" aria-hidden="true">
        <img src={`https://www.google.com/s2/favicons?domain=${h}&sz=128`} alt="" width={28} height={28} loading="lazy" onError={() => setFailed(true)} />
      </span>
    );
  }
  return <span className="ticon ticon--mono" aria-hidden="true">{tool.name.charAt(0).toUpperCase()}</span>;
}
