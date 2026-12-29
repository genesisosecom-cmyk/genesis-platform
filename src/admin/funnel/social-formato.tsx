import { useState } from 'react';
import { fmtDate } from '../../lib/format';
import { NETWORKS, type Network, type SocialAccount, type SocialPost } from '../../funnels/social';

// Lo que comparten los totales, la grilla y el detalle de las publicaciones.
export const DAY = 86400000;
export const n0 = (v: number) => v.toLocaleString('es-AR');
/** Corto desde 10.000, dicho como las redes en español: «28,9 mil» y no «28,9 k». */
export const small = (v: number) => (v < 10000 ? n0(v) : v.toLocaleString('es-AR', { notation: 'compact', maximumFractionDigits: 1 }).replace(/\s?k$/i, ' mil'));
export const pct = (v: number) => `${v.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;
export const secs = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${clock(s)} min`; };
export const hours = (min: number) => `${n0(Math.round(min / 60))} h`;
export const clock = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; const r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
export const netLabel = (n: Network) => NETWORKS.find(([k]) => k === n)![1];

const NoData = () => <span className="nodata">Sin dato</span>;
export const show = (v: number | null, f: (v: number) => string = small) => (v === null ? <NoData /> : f(v));

export const inRange = (p: SocialPost, from: number, to: number) => { const t = p.published_at ? Date.parse(p.published_at) : NaN; return t >= from && t < to; };
/** Comienzo del día de hace N-1 días: «7 días» es hoy y los 6 anteriores. */
export const rangeStart = (days: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() - (days - 1) * DAY; };

/** Hace cuánto, como lo dice cada red: Instagram «3 sem», YouTube «hace 3 semanas». */
export function ago(v: string | null, long = false) {
  if (!v) return '';
  const d = (Date.now() - Date.parse(v)) / DAY;
  if (!Number.isFinite(d)) return '';
  const [n, s, uno, varios] = d < 1 / 24 ? [d * 1440, 'min', 'minuto', 'minutos'] as const
    : d < 1 ? [d * 24, 'h', 'hora', 'horas'] as const
      : d < 7 ? [d, 'd', 'día', 'días'] as const
        : d < 30 ? [d / 7, 'sem', 'semana', 'semanas'] as const
          : d < 365 ? [d / 30.44, 'mes', 'mes', 'meses'] as const
            : [d / 365, 'año', 'año', 'años'] as const;
  const x = Math.max(1, Math.floor(n));
  if (long) return `hace ${x} ${x === 1 ? uno : varios}`;
  // Instagram pasa a la fecha cuando ya es viejo.
  return d >= 30 ? fmtDate(v) : `${x} ${s}`;
}

export function Avatar({ account, className = '' }: { account: Pick<SocialAccount, 'username' | 'picture_url'>; className?: string }) {
  const [broken, setBroken] = useState(false);
  return account.picture_url && !broken
    ? <img className={`social__avatar ${className}`} src={account.picture_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
    : <span className={`social__avatar ${className}`} aria-hidden="true">{account.username.charAt(0).toUpperCase() || '?'}</span>;
}
