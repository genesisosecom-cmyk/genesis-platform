import { useEffect, useRef, useState } from 'react';
import BrandMap, { D, Ico } from './BrandMap';
import { hookd, type BrandHit, type BrandReport } from './api';
import { nf } from './labels';

function Logo({ src, name, size = 40 }: { src: string; name: string; size?: number }) {
  return (
    <span className="bs__logo" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {src && <img src={src} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
      <b>{name.trim().charAt(0).toUpperCase()}</b>
    </span>
  );
}

/** El recorrido, vacío: antes de buscar cuenta qué trae el mapa; mientras lo arma, las líneas corren. */
function Guion({ titulo, texto, armando = false }: { titulo: string; texto: string; armando?: boolean }) {
  const pasos: [string, string, string][] = [['La marca', 'Por nombre o por dominio', D.tienda], ['Sus anuncios', 'Qué corre y cuántos', D.anuncio], ['A dónde manda', 'Producto, advertorial, listicle o quiz', D.pagina], ['Qué promete', 'La oferta y el botón', D.carrito]];
  return (
    <div className={`mp__vacio${armando ? ' is-armando' : ''}`} aria-busy={armando || undefined} role={armando ? 'status' : undefined}>
      <h3>{titulo}</h3>
      <p>{texto}</p>
      <ol className="mp__guion">
        {pasos.map(([t, s, d], i) => <li key={t}>{i > 0 && <i className="fl" aria-hidden="true" />}<span className="nodo"><Ico d={d} s={26} w={1.5} /></span><strong>{t}</strong><span>{s}</span></li>)}
      </ol>
    </div>
  );
}

/** Brand Scraper: buscás una marca y te arma el mapa de su Funnel Hacking (marca → funnels → anuncios → página → promesa). */
export default function BrandScraper({ brandId, onPick }: { brandId: number | null; onPick: (id: number | null) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<BrandHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [report, setReport] = useState<BrandReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [daily, setDaily] = useState(5);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    hookd<{ brands_left: number; brands_daily: number }>({ action: 'peek' }).then(({ data }) => {
      if (data) { setLeft(data.brands_left); setDaily(data.brands_daily); }
    });
  }, []);

  useEffect(() => {
    if (!brandId) { setReport(null); setLoading(false); return; }
    let live = true;
    setLoading(true); setError(''); setReport(null);
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    hookd<BrandReport>({ action: 'brand', brand_id: brandId }).then(({ data, error: err, extra }) => {
      if (!live) return;
      setLoading(false);
      if (err || !data) { setError(err ?? ''); if (typeof extra?.brands_left === 'number') setLeft(extra.brands_left); return; }
      setReport(data);
      if (typeof data.brands_left === 'number') setLeft(data.brands_left);
    });
    return () => { live = false; };
  }, [brandId]);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setSearching(true); setError('');
    const { data, error: err } = await hookd<{ brands: BrandHit[] }>({ action: 'brands', query: q.trim() });
    setSearching(false);
    if (err || !data) { setError(err ?? ''); return; }
    setHits(data.brands);
  };

  const r = report;
  // El nombre se sabe si la marca se eligió de la búsqueda; desde un anuncio de Explorar, todavía no.
  const elegida = hits?.find((b) => b.id === brandId)?.name.trim();

  return (
    <div className="bs" ref={top}>
      {!r && <div className="bs__finder">
        <form className="ex__search" onSubmit={search}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre de la marca o su dominio (por ejemplo: marca.com)" aria-label="Buscar marca" />
          <button type="submit" className="btn btn--primary btn--sm" disabled={searching || q.trim().length < 2}>{searching ? 'Buscando…' : 'Buscar marca'}</button>
        </form>
        <div className="bs__quota">
          {left != null && (
            <span className="bs__dots" aria-hidden="true">
              {Array.from({ length: daily }, (_, k) => <i key={k} className={k < left ? 'is-on' : ''} />)}
            </span>
          )}
          <span>{left != null ? <><b>{left} de {daily}</b> reportes disponibles hoy.</> : `${daily} reportes de marca por día.`}</span>
          <span className="bs__quota-note">Las marcas que ya abrió alguien hoy no cuentan.</span>
        </div>
      </div>}

      {error && <p className="ex__error" role="alert">{error}</p>}

      {hits && !r && !loading && (
        hits.length ? (
          <div className="bs__hits">
            {hits.map((b) => (
              <button key={b.id} type="button" className="bs__hit" onClick={() => onPick(b.id)}>
                <Logo src={b.logo} name={b.name} />
                <span className="bs__hit-name">{b.name}<span className="muted">{b.domain || 'Sin tienda vinculada'}</span></span>
                <span className="bs__hit-n">{b.active != null ? <><b>{nf.format(b.active)}</b> anuncios</> : ''}</span>
                <svg className="bs__hit-go" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              </button>
            ))}
          </div>
        ) : <div className="card ex__empty"><p>No encontramos marcas con ese nombre. Probá con el dominio de la tienda.</p></div>
      )}

      {loading && <Guion armando titulo={`Armando el mapa de ${elegida || 'la marca'}`} texto="Anuncios, páginas y ofertas de la marca. La primera vez puede tardar hasta medio minuto." />}

      {r && <BrandMap key={r.brand.id} r={r} logo={<Logo src={r.brand.logo} name={r.brand.name} size={54} />} left={left} daily={daily} onOtra={() => onPick(null)} />}

      {!hits && !r && !loading && <Guion titulo="Desarmá el funnel de cualquier marca" texto="Buscala por nombre o por dominio y te arma el mapa: qué anuncios corre, a qué página manda cada uno y qué promete. También podés abrirlo desde cualquier anuncio de Explorar." />}
    </div>
  );
}
