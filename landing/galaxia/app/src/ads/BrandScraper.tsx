import { useEffect, useRef, useState } from 'react';
import AdCard from './AdCard';
import { hookd, type Ad, type BrandHit, type BrandReport, type Funnel, type Group } from './api';
import { label, nf, shortDate } from './labels';

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const pathOf = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname); } catch { return u; } };
/** Un nombre legible para una página a partir de su dirección: "/products/set-30-piezas" → "Set 30 piezas". */
const pageName = (u: string) => {
  try {
    const segs = new URL(u).pathname.split('/').filter(Boolean);
    if (!segs.length) return 'Página de inicio';
    const fijo: Record<string, string> = { cart: 'Carrito', checkout: 'Checkout', checkouts: 'Checkout', thank_you: 'Página de gracias', 'thank-you': 'Página de gracias' };
    const ultimo = segs[segs.length - 1].toLowerCase();
    if (fijo[ultimo] || fijo[segs[0].toLowerCase()]) return fijo[ultimo] || fijo[segs[0].toLowerCase()];
    const s = decodeURIComponent(segs[segs.length - 1]).replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Página de inicio';
  } catch { return u; }
};
const pct = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: n < 10 ? 2 : 1 })} %`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function Logo({ src, name, size = 40 }: { src: string; name: string; size?: number }) {
  return (
    <span className="bs__logo" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {src && <img src={src} alt="" loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
      <b>{name.charAt(0)}</b>
    </span>
  );
}

const Ext = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>;
const Flecha = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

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

/** Los funnels con más anuncios, como barras: de un vistazo, dónde pone la plata la marca. Un clic baja al funnel. */
function TopFunnels({ funnels }: { funnels: Funnel[] }) {
  const top = funnels.filter((f) => f.ads != null).slice(0, 5);
  if (top.length < 2) return null;
  const max = Math.max(...top.map((f) => f.ads ?? 0), 1);
  const go = (i: number) => document.getElementById(`fn-${i + 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="bs__top">
      <span className="bs__eyebrow">Funnels con más anuncios</span>
      <ol className="bs__top-list">
        {top.map((f, i) => (
          <li key={f.url}>
            <button type="button" className="bs__top-row" onClick={() => go(i)} title={f.url}>
              <span className="bs__top-n">{String(i + 1).padStart(2, '0')}</span>
              <span className="bs__top-name">{pageName(f.url)}</span>
              <span className="bs__top-track"><span style={{ width: `${((f.ads ?? 0) / max) * 100}%` }} /></span>
              <span className="bs__top-val">{nf.format(f.ads ?? 0)}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function FunnelRow({ f, brandId, i, maxAds }: { f: Funnel; brandId: number; i: number; maxAds: number }) {
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sinCaptura, setSinCaptura] = useState(false);
  const open = async () => {
    if (ads) { setAds(null); return; }
    setBusy(true); setErr('');
    const { data, error } = await hookd<{ ads: Ad[] }>({ action: 'funnel_ads', brand_id: brandId, url: f.url });
    setBusy(false);
    if (error || !data) { setErr(error ?? ''); return; }
    setAds(data.ads);
  };
  const lead = f.top[0];
  const thumbs = f.top.slice(0, 4);
  const extra = f.ads != null ? f.ads - thumbs.length : 0;
  const tipo = f.type ? label(f.type) : 'Página de destino';
  const nombre = pageName(f.url);
  const host = hostOf(f.url);
  const conCaptura = Boolean(f.preview) && !sinCaptura;
  // Lo que se puede decir de los anuncios que trae el reporte (los mejores de este funnel).
  const videos = f.top.filter((a) => a.video).length;
  const estaticos = f.top.length - videos;
  const formato = [videos ? `${videos} ${videos === 1 ? 'video' : 'videos'}` : '', estaticos ? `${estaticos} ${estaticos === 1 ? 'estático' : 'estáticos'}` : ''].filter(Boolean).join(' y ');
  const dias = Math.max(0, ...f.top.map((a) => a.days ?? 0));

  return (
    <article className="fn" id={`fn-${i + 1}`}>
      <header className="fn__head">
        <span className="fn__num">{String(i + 1).padStart(2, '0')}</span>
        <div className="fn__title">
          <div className="fn__meta">
            <span className="fn__type">{tipo}</span>
            {host && <span>{host}</span>}
            {f.firstSeen && <span>Desde {shortDate(f.firstSeen)}</span>}
          </div>
          <h4 title={f.url}>{nombre}</h4>
        </div>
        <div className="fn__weight">
          <div className="fn__weight-top">
            <strong>{f.ads != null ? nf.format(f.ads) : '—'}</strong>
            <span>{f.ads === 1 ? 'anuncio' : 'anuncios'}</span>
          </div>
          <span className="fn__weight-track" aria-hidden="true"><span style={{ width: `${Math.max(4, ((f.ads ?? 0) / maxAds) * 100)}%` }} /></span>
          <div className="fn__weight-sub">
            {f.share != null && <span>{pct(f.share)} de la marca</span>}
            {f.change7d != null && (
              <span className={f.change7d > 0 ? 'fn__up' : f.change7d < 0 ? 'fn__down' : ''}>
                {f.change7d > 0 ? '▲' : f.change7d < 0 ? '▼' : '='} {pct(Math.abs(f.change7d))} en 7 días
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="fn__flow">
        <section className="fn__step fn__step--ads" aria-label="Anuncios">
          <span className="fn__label"><b>1</b>Los anuncios</span>
          {thumbs.length > 0 ? (
            <div className="fn__thumbs">
              {thumbs.map((a, k) => (k === thumbs.length - 1 && extra > 0 ? (
                <button key={a.id} type="button" className="fn__thumb" onClick={open} disabled={busy} aria-label={`Ver los ${nf.format(f.ads ?? 0)} anuncios de este funnel`} style={a.thumb ? { backgroundImage: `url("${a.thumb}")` } : undefined}>
                  <span className="fn__more">+{nf.format(extra)}</span>
                </button>
              ) : (
                <a key={a.id} href={a.share || a.meta || undefined} target="_blank" rel="noreferrer" className="fn__thumb" title={a.title || a.body.slice(0, 80)} aria-label={`Abrir el anuncio ${k + 1}${a.title ? `: ${a.title}` : ''}`} style={a.thumb ? { backgroundImage: `url("${a.thumb}")` } : undefined}>
                  {a.video && <span className="fn__play" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>}
                  {a.length != null && <span className="fn__len">{mmss(a.length)}</span>}
                </a>
              )))}
            </div>
          ) : <p className="fn__empty">Sin miniaturas de estos anuncios.</p>}
          {(formato || dias > 0) && (
            <dl className="fn__facts">
              {formato && <div><dt>{f.top.length === 1 ? 'El mejor' : `Los ${f.top.length} mejores`}</dt><dd>{formato}</dd></div>}
              {dias > 0 && <div><dt>El que más corre</dt><dd>{dias} {dias === 1 ? 'día' : 'días'} activo</dd></div>}
            </dl>
          )}
          <button type="button" className="fn__toggle" onClick={open} disabled={busy} aria-expanded={!!ads}>
            {busy ? 'Cargando…' : ads ? 'Ocultar los anuncios' : f.ads != null && f.ads > 1 ? `Ver los ${nf.format(f.ads)} anuncios` : 'Ver el anuncio'}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" className={ads ? 'is-up' : ''}><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </section>

        <span className="fn__arrow"><Flecha /></span>

        <section className="fn__step fn__step--page" aria-label="Página de destino">
          <span className="fn__label"><b>2</b>A dónde manda</span>
          <a className="fn__page" href={f.url} target="_blank" rel="noreferrer" title={f.url}>
            <span className="fn__chrome" aria-hidden="true"><i /><i /><i /><span>{host || pathOf(f.url)}</span></span>
            {conCaptura ? (
              <span className="fn__shot"><img src={f.preview} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setSinCaptura(true)} /></span>
            ) : (
              <span className="fn__ph">
                <span className="fn__ph-type">{tipo}</span>
                <span className="fn__ph-title">{nombre}</span>
                <span className="fn__ph-lines" aria-hidden="true"><i /><i /><i /></span>
              </span>
            )}
          </a>
          <a className="fn__url" href={f.url} target="_blank" rel="noreferrer" title={f.url}><span>{pathOf(f.url)}</span><Ext /></a>
        </section>

        <span className="fn__arrow"><Flecha /></span>

        <section className="fn__step fn__step--next" aria-label="Qué promete y qué pasa después">
          <span className="fn__label"><b>3</b>Qué promete</span>
          {lead && (lead.title || lead.body) ? (
            <figure className="fn__offer">
              <blockquote>{lead.title || lead.body.slice(0, 140)}</blockquote>
              {lead.title && lead.body && lead.body !== lead.title && <p className="fn__body">{lead.body}</p>}
              <figcaption>
                <span>El anuncio con mejor rendimiento</span>
                {lead.cta && <span className="fn__cta">{lead.cta}</span>}
              </figcaption>
            </figure>
          ) : <p className="fn__empty">GetHookd no trae el texto de estos anuncios.</p>}
          <div className="fn__next">
            <span className="fn__next-ico" aria-hidden="true">
              {f.next
                ? <Flecha />
                : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M3 4h2l2.4 11h11l2-8H6.2" /></svg>}
            </span>
            <span className="fn__next-txt">
              <small>Después</small>
              {f.next
                ? <a href={f.next} target="_blank" rel="noreferrer" title={f.next}><span>{pageName(f.next)}</span><Ext /></a>
                : <span>Compra directa en la página</span>}
            </span>
          </div>
        </section>
      </div>

      {err && <p className="ex__error fn__err">{err}</p>}
      {ads && (ads.length ? <div className="ex__grid fn__ads">{ads.map((a) => <AdCard key={a.id} ad={a} />)}</div> : <p className="muted fn__ads">No hay anuncios activos a esta página ahora.</p>)}
    </article>
  );
}

/** Mientras arma el reporte: la forma de lo que viene, en vez de una pantalla vacía. */
function Cargando() {
  return (
    <div className="bs__report" aria-busy="true">
      <div className="card bs__head bs__sk">
        <span className="bs__spinner" aria-hidden="true" />
        <div>
          <strong>Armando el Funnel Hacking</strong>
          <p className="muted">Anuncios, páginas y ofertas de la marca. La primera vez puede tardar hasta medio minuto.</p>
        </div>
      </div>
      {[0, 1].map((k) => <div key={k} className="fn fn--sk" aria-hidden="true" />)}
    </div>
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
  const maxAds = r ? Math.max(1, ...r.funnels.map((f) => f.ads ?? 0)) : 1;
  const conPagina = r && r.brand.active && r.brand.withLanding != null ? (r.brand.withLanding / r.brand.active) * 100 : null;
  const totalFunnels = r ? r.brand.totalFunnels ?? r.funnels.length : 0;

  return (
    <div className="bs" ref={top}>
      <div className="bs__finder">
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
      </div>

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

      {loading && <Cargando />}

      {r && (
        <div className="bs__report">
          <header className="card bs__head">
            <div className="bs__head-main">
              <div className="bs__id">
                <Logo src={r.brand.logo} name={r.brand.name} size={56} />
                <div className="bs__id-txt">
                  <h3>{r.brand.name}</h3>
                  {r.brand.domain && <a href={`https://${r.brand.domain}`} target="_blank" rel="noreferrer">{r.brand.domain} <Ext /></a>}
                </div>
                <button type="button" className="btn btn--ghost btn--sm bs__back" onClick={() => onPick(null)}>Buscar otra marca</button>
              </div>
              <dl className="bs__kpis">
                <div>
                  <dt>Anuncios activos</dt>
                  <dd>{r.brand.active != null ? nf.format(r.brand.active) : '—'}</dd>
                  <span>corriendo hoy en Meta</span>
                </div>
                <div>
                  <dt>Con página de destino</dt>
                  <dd>{r.brand.withLanding != null ? nf.format(r.brand.withLanding) : '—'}</dd>
                  <span>{conPagina != null ? `${pct(Math.min(100, conPagina))} de los activos` : 'llevan a una página'}</span>
                </div>
                <div>
                  <dt>Funnels</dt>
                  <dd>{nf.format(totalFunnels)}</dd>
                  <span>páginas distintas</span>
                </div>
              </dl>
            </div>
            <TopFunnels funnels={r.funnels} />
          </header>

          <section className="bs__section">
            <div className="bs__sec-head">
              <div>
                <h3 className="bs__h">Funnel Hacking</h3>
                <p className="muted bs__lead">Cada fila es un funnel: los anuncios que corren, la página a la que mandan y lo que pasa después. Ordenados por cantidad de anuncios.</p>
              </div>
              {r.funnels.length > 0 && <span className="bs__count">{r.funnels.length < totalFunnels ? `Los ${r.funnels.length} principales de ${nf.format(totalFunnels)}` : `${r.funnels.length} ${r.funnels.length === 1 ? 'funnel' : 'funnels'}`}</span>}
            </div>
            {r.funnels.length ? r.funnels.map((f, i) => <FunnelRow key={f.url} f={f} brandId={r.brand.id} i={i} maxAds={maxAds} />) : <div className="card ex__empty"><p>Esta marca no tiene anuncios activos con página de destino.</p></div>}
          </section>

          <section className="bs__section">
            <div className="bs__sec-head">
              <div>
                <h3 className="bs__h">Cómo vende</h3>
                {!r.overview.analyzed
                  ? <p className="muted bs__lead">GetHookd todavía no analizó los anuncios de esta marca, así que por ahora solo se ven el rendimiento y los formatos. Los ángulos, ofertas, hooks y quién aparece se suman cuando los analice.</p>
                  : <p className="muted bs__lead">Rendimiento, formatos, ofertas, ángulos y hooks de sus anuncios activos.</p>}
              </div>
            </div>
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
          <div className="bs__intro-txt">
            <h3>Desarmá el funnel de cualquier marca</h3>
            <p>Buscala por nombre o por dominio. Te trae todos sus funnels activos y con qué oferta vende cada uno. También podés abrir el funnel de una marca desde cualquier anuncio de Explorar.</p>
          </div>
          <ol className="bs__how" aria-label="Qué trae cada funnel">
            <li><b>1</b><span><strong>Los anuncios</strong>Qué corre y cuántos</span></li>
            <li><b>2</b><span><strong>A dónde manda</strong>Producto, advertorial, listicle o quiz</span></li>
            <li><b>3</b><span><strong>Qué promete</strong>La oferta y el paso siguiente</span></li>
          </ol>
        </div>
      )}
    </div>
  );
}
