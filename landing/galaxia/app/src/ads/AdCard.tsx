import { useState } from 'react';
import type { Ad } from './api';
import { label, shortDate } from './labels';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function Stars({ n }: { n: number }) {
  return (
    <span className="adc__stars" aria-label={`${n} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= n ? 'is-on' : ''}>★</span>)}
    </span>
  );
}

/** Tarjeta de anuncio al estilo de la biblioteca de GetHookd: marca, fechas, video, métricas, texto y destino. */
export default function AdCard({ ad, onBrand }: { ad: Ad; onBrand?: (id: number) => void }) {
  const [play, setPlay] = useState(false);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(false);
  // Algunas miniaturas vencen o no se dejan mostrar desde otro sitio: en ese caso, el fondo liso con el play.
  const [sinImagen, setSinImagen] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText([ad.title, ad.body].filter(Boolean).join('\n\n')); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* sin permiso */ }
  };
  const canBrand = !!(onBrand && ad.brandId);

  return (
    <article className="adc">
      <header className="adc__head">
        <span className="adc__logo" aria-hidden="true">{ad.logo ? <img src={ad.logo} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /> : null}<b>{ad.brand.charAt(0)}</b></span>
        <div className="adc__who">
          {canBrand ? <button type="button" className="adc__brand" onClick={() => onBrand!(ad.brandId!)}>{ad.brand}</button> : <span className="adc__brand">{ad.brand}</span>}
          <span className="adc__date"><i className="adc__live" aria-hidden="true" />{ad.start ? shortDate(ad.start) : 'Activo'}{ad.days != null && ` · ${ad.days} días`}</span>
        </div>
        {ad.share && (
          <a className="adc__ext" href={ad.share} target="_blank" rel="noreferrer" aria-label="Abrir el anuncio en GetHookd">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
          </a>
        )}
      </header>

      <div className="adc__media">
        {play && ad.video ? (
          <video src={ad.video} poster={ad.thumb || undefined} controls autoPlay playsInline />
        ) : (
          <>
            {ad.thumb && !sinImagen ? <img src={ad.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setSinImagen(true)} /> : <div className="adc__noimg">{ad.video ? '' : ad.format || 'Anuncio'}</div>}
            {ad.video && (
              <button type="button" className="adc__play" onClick={() => setPlay(true)} aria-label="Reproducir el video">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
              </button>
            )}
            {ad.length != null && <span className="adc__len">{mmss(ad.length)}</span>}
            {!ad.video && ad.format && <span className="adc__fmt">{ad.format}</span>}
          </>
        )}
      </div>

      <div className="adc__metrics">
        {ad.variants != null && ad.variants > 1 && <span title="Versiones del anuncio">⧉ {ad.variants}</span>}
        {ad.used != null && ad.used > 1 && <span title="Veces que se duplicó el creativo">↻ {ad.used}</span>}
        {ad.stars != null && ad.stars > 0 && <Stars n={ad.stars} />}
        {ad.score && ad.score !== 'Not rated yet' && <span className="adc__score">{label(ad.score.toLowerCase())}</span>}
      </div>

      <div className="adc__copy">
        {ad.title && <h3 className="adc__title">{ad.title}</h3>}
        {ad.body && <p className={`adc__body${more ? ' is-open' : ''}`}>{ad.body}</p>}
        {ad.body && (
          <div className="adc__copy-actions">
            <button type="button" onClick={() => setMore((m) => !m)}>{more ? 'Ver menos' : 'Ver más'}</button>
            <button type="button" onClick={copy}>{copied ? 'Copiado' : 'Copiar texto'}</button>
          </div>
        )}
      </div>

      {(ad.domain || ad.cta) && (
        <div className="adc__dest">
          <span className="adc__domain">{ad.domain}{ad.pageType ? ` · ${label(ad.pageType)}` : ''}</span>
          {ad.link && <a href={ad.link} target="_blank" rel="noreferrer">{ad.cta || 'Ver página'} ↗</a>}
        </div>
      )}

      <div className="adc__actions">
        {canBrand && <button type="button" className="btn btn--ghost btn--sm" onClick={() => onBrand!(ad.brandId!)}>Funnel de la marca</button>}
        {ad.meta && <a className="btn btn--ghost btn--sm" href={ad.meta} target="_blank" rel="noreferrer">Ver en Meta</a>}
      </div>
    </article>
  );
}
