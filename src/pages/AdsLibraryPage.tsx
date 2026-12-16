import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type LiveAd = { id: string; brand: string; hook: string; format: string; score: string; share: string; market: string; niche: string; days: number | null; thumb: string; video: string; link: string };

type Opt = { v: string; l: string };
type Filters = Record<string, string | boolean>;

// Valores de los filtros de GetHookd con su nombre en el campus. La función del servidor vuelve a validar cada uno.
const STYLES: { key: string; field: 'video_format' | 'static_format' | 'is_drama'; v: string; l: string }[] = [
  { key: 'ugc', field: 'video_format', v: 'ugc', l: 'UGC' },
  { key: 'native', field: 'static_format', v: 'native', l: 'Native' },
  { key: 'demo', field: 'video_format', v: 'demo', l: 'Demo' },
  { key: 'ba-v', field: 'video_format', v: 'before_after', l: 'Antes y después' },
  { key: 'podcast', field: 'video_format', v: 'podcast', l: 'Podcast' },
  { key: 'founder', field: 'video_format', v: 'founder_ad', l: 'Fundador' },
  { key: 'yapper', field: 'video_format', v: 'yapper', l: 'Yapper' },
  { key: 'ai_avatar', field: 'video_format', v: 'ai_avatar', l: 'Avatar con IA' },
  { key: 'animation', field: 'video_format', v: 'animation', l: 'Animado' },
  { key: 'drama', field: 'is_drama', v: 'true', l: 'AI drama' },
  { key: 'vsl', field: 'video_format', v: 'vsl', l: 'VSL' },
  { key: 'broll', field: 'video_format', v: 'broll', l: 'B-roll' },
  { key: 'skit', field: 'video_format', v: 'skit', l: 'Sketch' },
  { key: 'news', field: 'video_format', v: 'news_style', l: 'Estilo noticia' },
  { key: 'comparison', field: 'static_format', v: 'infographic_comparison', l: 'Comparativa' },
  { key: 'organic', field: 'static_format', v: 'organic_photo', l: 'Foto casera' },
  { key: 'screenshot', field: 'static_format', v: 'screenshot', l: 'Captura' },
  { key: 'proof', field: 'static_format', v: 'social_proof_graphic', l: 'Prueba social' },
  { key: 'sale', field: 'static_format', v: 'sale_graphic', l: 'Oferta gráfica' },
  { key: 'product', field: 'static_format', v: 'product_shot', l: 'Foto de producto' },
  { key: 'lifestyle', field: 'static_format', v: 'lifestyle', l: 'Lifestyle' },
  { key: 'ba-s', field: 'static_format', v: 'before_after', l: 'Antes y después (estático)' },
  { key: 'meme', field: 'static_format', v: 'cartoon_meme', l: 'Meme' },
];
const QUICK_STYLES = ['ugc', 'native', 'demo', 'ba-v', 'podcast', 'founder', 'ai_avatar', 'animation', 'drama', 'vsl', 'comparison'];

const SELECTS: { key: string; label: string; opts: Opt[] }[] = [
  { key: 'language', label: 'Idioma', opts: [{ v: 'es', l: 'Español' }, { v: 'en', l: 'Inglés' }, { v: 'pt', l: 'Portugués' }] },
  { key: 'geo', label: 'País', opts: [{ v: 'US', l: 'Estados Unidos' }, { v: 'ES', l: 'España' }, { v: 'GB', l: 'Reino Unido' }, { v: 'PT', l: 'Portugal' }, { v: 'FR', l: 'Francia' }, { v: 'DE', l: 'Alemania' }, { v: 'IT', l: 'Italia' }] },
  { key: 'niche', label: 'Nicho', opts: [{ v: '30', l: 'Suplementos' }, { v: '16', l: 'Salud y bienestar' }, { v: '5', l: 'Belleza' }, { v: '32', l: 'Skincare' }, { v: '13', l: 'Alimentos y bebidas' }, { v: '23', l: 'Mascotas' }, { v: '20', l: 'Bebés y niños' }, { v: '17', l: 'Hogar' }, { v: '26', l: 'Deporte' }, { v: '11', l: 'Moda' }, { v: '1', l: 'Accesorios' }, { v: '19', l: 'Joyas y relojes' }, { v: '27', l: 'Tecnología' }, { v: '22', l: 'Salud (médico)' }, { v: '34', l: 'Cajas de suscripción' }] },
  { key: 'ad_format', label: 'Formato', opts: [{ v: 'video', l: 'Video' }, { v: 'image', l: 'Estático' }, { v: 'carousels', l: 'Carrusel' }] },
  { key: 'who_in_ad', label: 'Quién aparece', opts: [{ v: 'customer_creator', l: 'Creadora o clienta' }, { v: 'expert', l: 'Experto' }, { v: 'founder', l: 'Fundador' }, { v: 'ai_person', l: 'Persona hecha con IA' }, { v: 'mascot', l: 'Mascota o personaje' }, { v: 'celebrity', l: 'Celebridad' }, { v: 'employee', l: 'Alguien del equipo' }, { v: 'multiple_people', l: 'Varias personas' }, { v: 'nobody', l: 'Nadie, solo producto' }] },
  { key: 'awareness', label: 'Estadio de conciencia', opts: [{ v: 'unaware', l: 'Inconsciente' }, { v: 'problem_aware', l: 'Consciente del problema' }, { v: 'solution_aware', l: 'Consciente de la solución' }, { v: 'product_aware', l: 'Consciente del producto' }, { v: 'ready_to_buy', l: 'Listo para comprar' }] },
  { key: 'angle', label: 'Ángulo', opts: [{ v: 'problem_solution', l: 'Problema y solución' }, { v: 'benefits', l: 'Beneficios' }, { v: 'mechanism', l: 'Mecanismo' }, { v: 'dream_outcome', l: 'Resultado soñado' }, { v: 'fear', l: 'Miedo' }, { v: 'social_proof', l: 'Prueba social' }, { v: 'educational', l: 'Educativo' }, { v: 'old_way_vs_new_way', l: 'Lo viejo contra lo nuevo' }, { v: 'myth_busting', l: 'Derribar un mito' }, { v: 'founder_story', l: 'Historia del fundador' }, { v: 'david_vs_goliath', l: 'David contra Goliat' }, { v: 'cost_of_waiting', l: 'Lo que cuesta esperar' }, { v: 'urgency', l: 'Urgencia' }, { v: 'offer', l: 'Oferta' }, { v: 'new_launch', l: 'Lanzamiento' }, { v: 'seasonal', l: 'Fecha especial' }] },
  { key: 'offer_type', label: 'Oferta', opts: [{ v: 'percent_off', l: 'Descuento en %' }, { v: 'dollar_off', l: 'Descuento fijo' }, { v: 'bogo_1_1', l: '2x1' }, { v: 'bogo_2_1', l: 'Llevá 3, pagá 2' }, { v: 'bundle', l: 'Packs' }, { v: 'free_gift', l: 'Regalo' }, { v: 'free_shipping', l: 'Envío gratis' }, { v: 'guarantee', l: 'Garantía' }, { v: 'subscription', l: 'Suscripción' }, { v: 'free_trial', l: 'Prueba gratis' }, { v: 'payment_plans', l: 'Cuotas' }, { v: 'limited_drop', l: 'Edición limitada' }, { v: 'quiz', l: 'Quiz' }, { v: 'none', l: 'Sin oferta' }] },
  { key: 'performance_scores', label: 'Rendimiento', opts: [{ v: 'winning', l: 'Solo ganadores' }, { v: 'winning,optimized', l: 'Ganadores y optimizados' }, { v: 'winning,optimized,growing', l: 'Creciendo para arriba' }, { v: 'scaling', l: 'Escalando' }, { v: 'testing', l: 'En testeo' }] },
  { key: 'run_time', label: 'Días activo', opts: [{ v: '7', l: 'Más de 7 días' }, { v: '30', l: 'Más de 30 días' }, { v: '60', l: 'Más de 60 días' }, { v: '90', l: 'Más de 90 días' }, { v: '180', l: 'Más de 180 días' }] },
  { key: 'launched_days', label: 'Lanzado', opts: [{ v: '7', l: 'Últimos 7 días' }, { v: '14', l: 'Últimos 14 días' }, { v: '30', l: 'Últimos 30 días' }, { v: '90', l: 'Últimos 90 días' }] },
];
const SORTS: Opt[] = [{ v: '', l: 'Más relevantes' }, { v: 'days_active', l: 'Más días activo' }, { v: 'performance_score', l: 'Mejor rendimiento' }, { v: 'start_date', l: 'Más nuevos' }, { v: 'used_count', l: 'Más duplicados' }];
const IDEAS = ['colágeno', 'magnesio', 'creatina', 'café funcional', 'electrolitos', 'proteína', 'skincare', 'mascotas'];

const EMPTY: Filters = { sort: '' };

/** Biblioteca de anuncios: busca en GetHookd por la función del servidor (la clave nunca llega al navegador). */
export default function AdsLibraryPage({ embedded = false }: { embedded?: boolean }) {
  const [q, setQ] = useState('');
  const [style, setStyle] = useState('');
  const [f, setF] = useState<Filters>(EMPTY);
  const [open, setOpen] = useState(false);
  const [ads, setAds] = useState<LiveAd[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [daily, setDaily] = useState(15);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    supabase.functions.invoke('gethookd', { body: { peek: true } }).then(({ data }) => {
      if (typeof data?.remaining_today === 'number') { setLeft(data.remaining_today); setDaily(data.daily ?? 15); }
    });
  }, []);

  const payload = (): Filters => {
    const out: Filters = { ...f };
    const s = STYLES.find((x) => x.key === style);
    if (s) out[s.field] = s.field === 'is_drama' ? true : s.v;
    return out;
  };
  const active = SELECTS.filter((s) => f[s.key]).length + (style ? 1 : 0);

  const run = async (nextPage = 1, term = q) => {
    if (busy) return;
    if (!term.trim() && !active) { setNote('Escribí qué querés buscar o elegí algún filtro.'); return; }
    setBusy(true);
    setNote('');
    const { data, error } = await supabase.functions.invoke('gethookd', { body: { query: term.trim(), filters: payload(), page: nextPage } });
    setBusy(false);
    if (error || !data) {
      let msg = 'No se pudo buscar. Probá de nuevo.';
      try {
        const body = await (error as { context?: Response })?.context?.json();
        msg = body?.error ?? msg;
        if (typeof body?.remaining_today === 'number') setLeft(body.remaining_today);
      } catch { /* sin detalle */ }
      setNote(msg);
      return;
    }
    if (data.configured === false) { setNote('La conexión con GetHookd todavía no está activa.'); return; }
    const rows = data.ads as LiveAd[];
    setAds((prev) => (nextPage > 1 && prev ? [...prev, ...rows.filter((r) => !prev.some((p) => p.id && p.id === r.id))] : rows));
    setPage(nextPage);
    setMore(!!data.has_more);
    setDirty(false);
    if (typeof data.remaining_today === 'number') setLeft(data.remaining_today);
  };

  const setFilter = (key: string, v: string) => { setF((prev) => ({ ...prev, [key]: v })); setDirty(true); };
  const pickStyle = (key: string) => { setStyle((prev) => (prev === key ? '' : key)); setDirty(true); };
  const clear = () => { setF(EMPTY); setStyle(''); setDirty(true); };
  const out = left === 0;

  return (
    <div className={embedded ? '' : 'fade-in'}>
      <header className={`page__header page__header--center${embedded ? ' page__header--embedded' : ''}`}>
        <span className="badge badge--soon">En vivo · GetHookd</span>
        {embedded ? <h2 className="page__title page__title--sm">Anuncios que están escalando</h2> : <h1 className="page__title">Anuncios que están escalando</h1>}
        <p className="page__lead">Buscá por producto, nicho o marca y filtrá por estilo, ángulo, oferta y días activo: un anuncio que lleva meses prendido es uno que alguien sigue pagando porque le deja plata.</p>
      </header>

      <form className="ads__bar" onSubmit={(e) => { e.preventDefault(); run(1); }}>
        <label className="ads__search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input className="ads__input" value={q} onChange={(e) => { setQ(e.target.value); setDirty(true); }} placeholder="Colágeno, magnesio, una marca…" aria-label="Buscar anuncios" />
        </label>
        <button type="button" className={`btn btn--ghost ads__filters-btn${open ? ' is-open' : ''}`} aria-expanded={open} aria-controls="ads-filters" onClick={() => setOpen((o) => !o)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
          Filtros{active > 0 && <span className="ads__count-pill">{active}</span>}
        </button>
        <select className="field ads__select" value={String(f.sort ?? '')} onChange={(e) => setFilter('sort', e.target.value)} aria-label="Ordenar">
          {SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
        </select>
        <button type="submit" className="btn btn--primary ads__go" disabled={busy || out}>{busy && page === 1 ? 'Buscando…' : 'Buscar'}</button>
      </form>

      <div className="ads__chips" role="group" aria-label="Estilo">
        {QUICK_STYLES.map((k) => {
          const s = STYLES.find((x) => x.key === k)!;
          return <button key={k} type="button" className={`chip${style === k ? ' is-on' : ''}`} aria-pressed={style === k} onClick={() => pickStyle(k)}>{s.l}</button>;
        })}
      </div>

      {open && (
        <div id="ads-filters" className="ads__panel card">
          <label className="ads__field">
            <span>Estilo</span>
            <select className="field" value={style} onChange={(e) => { setStyle(e.target.value); setDirty(true); }}>
              <option value="">Todos</option>
              <optgroup label="Video">{STYLES.filter((s) => s.field !== 'static_format').map((s) => <option key={s.key} value={s.key}>{s.l}</option>)}</optgroup>
              <optgroup label="Estático">{STYLES.filter((s) => s.field === 'static_format').map((s) => <option key={s.key} value={s.key}>{s.l}</option>)}</optgroup>
            </select>
          </label>
          {SELECTS.map((s) => (
            <label key={s.key} className="ads__field">
              <span>{s.label}</span>
              <select className="field" value={String(f[s.key] ?? '')} onChange={(e) => setFilter(s.key, e.target.value)}>
                <option value="">Todos</option>
                {s.opts.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </label>
          ))}
          <div className="ads__panel-foot">
            <span className="muted">Las etiquetas de estilo, ángulo y oferta solo están en los anuncios que GetHookd ya analizó: con muchos filtros juntos puede haber pocos resultados.</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={clear} disabled={!active}>Limpiar filtros</button>
          </div>
        </div>
      )}

      <p className="ads__note">
        {note || (left == null ? `${daily} búsquedas por día, de 24 anuncios cada una.` : out ? 'Usaste las búsquedas de hoy. Mañana se renuevan.' : `Te ${left === 1 ? 'queda 1 búsqueda' : `quedan ${left} búsquedas`} hoy.`)}
        {dirty && ads && !busy && !out && <> · <button type="button" className="ads__link" onClick={() => run(1)}>Buscar con estos cambios</button></>}
      </p>

      {!ads ? (
        <div className="card ads__start">
          <p>Probá con un producto:</p>
          <div className="ads__ideas">
            {IDEAS.map((i) => <button key={i} type="button" className="chip" disabled={busy || out} onClick={() => { setQ(i); run(1, i); }}>{i}</button>)}
          </div>
          <p className="muted">Buscar en inglés trae muchos más resultados (collagen, magnesium, creatine). Para ver lo que corre en español, elegí el idioma en Filtros.</p>
        </div>
      ) : ads.length === 0 ? (
        <div className="card ads__empty">
          <p>No hay anuncios con esa búsqueda y esos filtros. Probá sacando algún filtro o buscando en inglés.</p>
          {active > 0 && <button type="button" className="btn btn--ghost" onClick={clear}>Limpiar filtros</button>}
        </div>
      ) : (<>
        <div className="ads__grid">
          {ads.map((ad, i) => (
            <article key={ad.id || i} className="card spot ad-card">
              <a className="ad-card__thumb" href={ad.share || ad.link || undefined} target="_blank" rel="noreferrer" aria-label={`Ver el anuncio de ${ad.brand}`} style={ad.thumb ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,.78)), url("${ad.thumb}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
                {ad.hook && <span className="ad-card__hook">{ad.hook}</span>}
                {ad.video && <span className="ad-card__play" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>}
                {ad.score && ad.score !== 'Not rated yet' && <span className="ad-card__score">{scoreLabel(ad.score)}</span>}
              </a>
              <div className="ad-card__body">
                <div className="ad-card__row">
                  <span className="ad-card__brand">{ad.brand}</span>
                  {ad.days != null && <span className="ad-card__days">{ad.days} días</span>}
                </div>
                <span className="ad-card__meta">{[ad.format, ad.market].filter(Boolean).join(' · ')}</span>
                <div className="ad-card__actions">
                  {ad.share && <a className="btn btn--ghost btn--sm" href={ad.share} target="_blank" rel="noreferrer">Anuncio</a>}
                  {ad.link && <a className="btn btn--ghost btn--sm" href={ad.link} target="_blank" rel="noreferrer">Página ↗</a>}
                </div>
              </div>
            </article>
          ))}
        </div>
        {more && (
          <div className="ads__more">
            <button type="button" className="btn btn--ghost" disabled={busy || out} onClick={() => run(page + 1)}>{busy ? 'Cargando…' : 'Cargar 24 más · usa 1 búsqueda'}</button>
          </div>
        )}
      </>)}
    </div>
  );
}

const SCORES: Record<string, string> = { winning: 'Ganador', optimized: 'Optimizado', growing: 'Creciendo', scaling: 'Escalando', testing: 'Testeo' };
function scoreLabel(t: string) {
  const k = t.toLowerCase();
  return Object.entries(SCORES).find(([en]) => k.includes(en))?.[1] ?? t;
}
