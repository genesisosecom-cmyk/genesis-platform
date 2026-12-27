import type { ReactNode } from 'react';

interface Props {
  loading?: boolean;
  title?: string;
  text?: string;
  action?: { label: string; onClick: () => void };
  /** Lo que va debajo del botón: avisos, links. */
  children?: ReactNode;
}

export default function FullScreenMessage({ loading, title, text, action, children }: Props) {
  return (
    <div className="center-screen">
      {loading ? (
        <span className="spinner" aria-label="Cargando" />
      ) : (
        <div className="center-screen__box fade-in">
          <span className="brand">Genesis</span>
          {title && <h1 className="page__title page__title--sm">{title}</h1>}
          {text && <p className="muted">{text}</p>}
          {action && (
            <button className="btn btn--ghost" onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
