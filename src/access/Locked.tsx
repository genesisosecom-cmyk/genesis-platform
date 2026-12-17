import type { ReactNode } from 'react';
import './locked.css';

export const LockIcon = (p: { width?: number; height?: number }) => (
  <svg viewBox="0 0 24 24" width={p.width ?? 16} height={p.height ?? 16} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);

/** Panel de bloqueo: lo que la cuenta no tiene en su plan. Se ve la sección, el contenido queda cerrado. */
export function LockedPanel({ title, text, cta, href, children }: { title: string; text: string; cta: string; href: string; children?: ReactNode }) {
  return (
    <div className="locked glass fade-in" role="region" aria-label={title}>
      <span className="locked__icon"><LockIcon width={22} height={22} /></span>
      <h2 className="locked__title">{title}</h2>
      <p className="locked__text">{text}</p>
      {children}
      <a className="btn btn--primary" href={href}>{cta}</a>
    </div>
  );
}
