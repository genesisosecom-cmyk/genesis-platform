import { useEffect, useRef, useState } from 'react';
import AdCard from './AdCard';
import { hookd, type Ad, type BrandHit, type BrandReport, type Funnel, type Group } from './api';
import { label, nf, shortDate } from './labels';

const pathOf = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname); } catch { return u; } };

function Logo({ src, name, size = 40 }: { src: string; name: string; size?: number }) {
  return (
    <span className="bs__logo" style={{ width: size, height: size }} aria-hidden="true">
      {src && <img src={src} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
      <b>{name.charAt(0)}</b>
    </span>
  );
}

function Bars({ groups, title }: { groups: Group[]; title: string }) {
  if (!groups.length) return null;
  return (
    <div className="bs__block">
      <h4>{title}</h4>
      {groups.map((g) => {
        const max = Math.max(...g.items.map((i) => i.count), 1);
        return (
          <div key={g.by} className="bs__group">
            {groups.length > 1 && <span className="bs__group-name">{label(g.by)}</span>}
            {g.items.slice(0, 6).map((i) => (
              <div key={i.value} className="bs__bar">
                <span className="bs__bar-label">{label(i.value)}</span>
                <span className="bs__bar-track"><span style={{ width: `${(i.count / max) * 100}%` }} /></span>
                <span className="bs__bar-n">{i.count}</span>
              </div>
            ))}
          </div>
        );
      })}
      {groups[0]?.basis === 'analyzed_ads' && groups[0].sample != null && <p className="bs__note">Sobre {groups[0].sample} anuncios analizados</p>}
    </div>
  );
}

function FunnelRow({ f, brandId, i }: { f: Funnel; brandId: number; i: number }) {
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = async () => {
    if (ads) { setAds(null); return; }
    setBusy(true); setErr('');
    const { data, error } = await hookd<{ ads: Ad[] }>({ action: 'funnel_ads', brand_id: brandId, url: f.url });
    setBusy(false);
    if (error || !data) { setErr(error ?? ''); return; }
    setAds(data.ads);
  };
  const lead = f.top[0];
  return (
    <article className="fn">
      <div className="fn__num">{String(i + 1).padStart(2, '0')}</div>
      <div className="fn__flow">
        <div className="fn__step fn__step--ads">
          <span className="fn__kicker">Anuncios</span>
          <strong className="fn__big">{f.ads != null ? nf.format(f.ads) : '—'}</strong>
          <span className="fn__sub">{f.share != null ? `${f.share.toLocaleString('es-AR')} % de sus anuncios` : 'anuncios activos'}</span>
          {f.top.length > 0 && (
            <div className="fn__thumbs">
              {f.top.slice(0, 4).map((a) => (
                <a key={a.id} href={a.share || a.meta || undefined} target="_blank" rel="noreferrer" className="fn__thumb" title={a.title || a.body.slice(0, 80)} style={a.thumb ? { backgroundImage: `url("${a.thumb}")` } : undefined}>
                  {a.video && <span aria-hidden="true">▶</span>}
                </a>
              ))}
            </div>
          )}
        </div>
        <span className="fn__arrow" aria-hidden="true">→</span>
        <div className="fn__step fn__step--page">
          <span className="fn__kicker">{f.type ? label(f.type) : 'Página de destino'}</span>
          {f.preview && <a href={f.url} target="_blank" rel="noreferrer" className="fn__shot" style={{ backgroundImage: `url("${f.preview}")` }} aria-label="Captura de la página" />}
          <a className="fn__url" href={f.url} target="_blank" rel="noreferrer">{pathOf(f.url)} ↗</a>
          <span className="fn__sub">
            {f.firstSeen && `Desde ${shortDate(f.firstSeen)}`}
            {f.change7d != null && <span className={f.change7d >= 0 ? 'fn__up' : 'fn__down'}> · {f.change7d >= 0 ? '+' : ''}{f.change7d.toLocaleString('es-AR')} % en 7 días</span>}
          </span>
        </div>
        <span className="fn__arrow" aria-hidden="true">→</span>
        <div className="fn__step fn__step--next">
          <span className="fn__kicker">Siguiente paso</span>
          {f.next ? <a className="fn__url" href={f.next} target="_blank" rel="noreferrer">{pathOf(f.next)} ↗</a> : <span className="fn__sub">Compra directa en la página</span>}
          {lead && (lead.title || lead.cta) && (
            <div className="fn__offer">
              <span className="fn__kicker">Lo que promete el mejor anuncio</span>
              <span>{lead.title || lead.body.slice(0, 110)}</span>
              {lead.cta && <span className="fn__cta">{lead.cta}</span>}
            </div>
          )}
        </div>
      </div>
      <div className="fn__foot">
        <button type="button" className="btn btn--ghost btn--sm" onClick={open} disabled={busy}>{busy ? 'Cargando…' : ads ? 'Ocultar anuncios' : 'Ver los anuncios de este funnel'}</button>
        {err && <span className="ex__error">{err}</span>}
      </div>
      {ads && (ads.length ? <div className="ex__grid fn__ads">{ads.map((a) => <AdCard key={a.id} ad={a} />)}</div> : <p className="muted">No hay anuncios activos a esta página ahora.</p>)}
    </article>
  );
}

/** Brand Scraper: buscás una marca y te arma su Funnel Hacking (anuncios → página → siguiente paso → oferta). */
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
    if (!brandId) { setReport(null); return; }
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
  const tiersTotal = r ? r.overview.tiers.reduce((s, t) => s + t.count, 0) : 0;

  return (
    <div className="bs" ref={top}>
      <form className="ex__search" onSubmit={search}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre de la marca o su dominio (por ejemplo: marca.com)" aria-label="Buscar marca" />
        <button type="submit" className="btn btn--primary btn--sm" disabled={searching || q.trim().length < 2}>{searching ? 'Buscando…' : 'Buscar marca'}</button>
      </form>
      <p className="bs__quota muted">{left != null ? `${left} de ${daily} reportes de marca disponibles hoy. Las marcas que ya abrió alguien hoy no cuentan.` : `${daily} reportes de marca por día.`}</p>

      {error && <p className="ex__error" role="alert">{error}</p>}

      {hits && !r && !loading && (
        hits.length ? (
          <div className="bs__hits">
            {hits.map((b) => (
              <button key={b.id} type="button" className="bs__hit" onClick={() => onPick(b.id)}>
                <Logo src={b.logo} name={b.name} />
                <span className="bs__hit-name">{b.name}<span className="muted">{b.domain || 'Sin tienda vinculada'}</span></span>
                <span className="bs__hit-n">{b.active != null ? `${nf.format(b.active)} anuncios activos` : ''}</span>
              </button>
            ))}
          </div>
        ) : <div className="card ex__empty"><p>No encontramos marcas con ese nombre. Probá con el dominio de la tienda.</p></div>
      )}

      {loading && <div className="card bs__loading"><span className="bs__spinner" aria-hidden="true" />Armando el Funnel Hacking: anuncios, páginas y ofertas de la marca. Puede tardar hasta medio minuto la primera vez…</div>}

      {r && (
        <div className="bs__report">
          <header className="card bs__head">
            <Logo src={r.brand.logo} name={r.brand.name} size={56} />
            <div className="bs__head-main">
              <h3>{r.brand.name}</h3>
              {r.brand.domain && <a href={`https://${r.brand.domain}`} target="_blank" rel="noreferrer">{r.brand.domain} ↗</a>}
            </div>
            <dl className="bs__stats">
              <div><dt>Anuncios activos</dt><dd>{r.brand.active != null ? nf.format(r.brand.active) : '—'}</dd></div>
              <div><dt>Con página de destino</dt><dd>{r.brand.withLanding != null ? nf.format(r.brand.withLanding) : '—'}</dd></div>
              <div><dt>Funnels</dt><dd>{r.brand.totalFunnels ?? r.funnels.length}</dd></div>
            </dl>
            <button type="button" className="btn btn--ghost btn--sm bs__back" onClick={() => onPick(null)}>Otra marca</button>
          </header>

          <section className="bs__section">
            <h3 className="bs__h">Funnel Hacking</h3>
            <p className="muted bs__lead">Cada fila es un funnel: los anuncios que corren, la página a la que mandan y lo que pasa después. Ordenados por cantidad de anuncios.</p>
            {r.funnels.length ? r.funnels.map((f, i) => <FunnelRow key={f.url} f={f} brandId={r.brand.id} i={i} />) : <div className="card ex__empty"><p>Esta marca no tiene anuncios activos con página de destino.</p></div>}
          </section>

          <section className="bs__section">
            <h3 className="bs__h">Cómo vende</h3>
            {!r.overview.analyzed && <p className="muted bs__lead">GetHookd todavía no analizó los anuncios de esta marca, así que por ahora solo se ven el rendimiento y los formatos. Los ángulos, ofertas, hooks y quién aparece se suman cuando los analice.</p>}
            <div className="bs__grid">
              {tiersTotal > 0 && (
                <div className="bs__block">
                  <h4>Rendimiento de sus anuncios</h4>
                  {r.overview.tiers.map((t) => (
                    <div key={t.value} className="bs__bar">
                      <span className="bs__bar-label">{label(t.value)}</span>
                      <span className="bs__bar-track"><span style={{ width: `${(t.count / tiersTotal) * 100}%` }} /></span>
                      <span className="bs__bar-n">{t.count}</span>
                    </div>
                  ))}
                </div>
              )}
              <Bars title="Formatos" groups={r.overview.formats} />
              <Bars title="Ofertas" groups={r.overview.offers} />
              <Bars title="Ángulos" groups={r.overview.angles} />
              <Bars title="Hooks" groups={r.overview.hooks} />
              <Bars title="A quién le habla" groups={r.overview.personas} />
            </div>
          </section>
        </div>
      )}

      {!hits && !r && !loading && (
        <div className="card bs__intro">
          <h3>Desarmá el funnel de cualquier marca</h3>
          <p>Buscala por nombre o por dominio. Te trae todos sus funnels activos: qué anuncios corre, a qué página manda cada uno (producto, advertorial, listicle, quiz), qué pasa después y con qué oferta vende. También podés abrir el funnel de una marca desde cualquier anuncio de Explorar.</p>
        </div>
      )}
    </div>
  );
}
