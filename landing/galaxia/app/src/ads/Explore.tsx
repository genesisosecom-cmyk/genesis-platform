import { useEffect, useRef, useState } from 'react';
import AdCard from './AdCard';
import { hookd, type Ad } from './api';
import { label, nf } from './labels';

type Opt = { v: string; l: string };
type Def = { key: string; label: string; single?: boolean; opts: Opt[] };
type F = Record<string, string[]>;

const o = (...vals: string[]): Opt[] => vals.map((v) => ({ v, l: label(v) }));
const STYLE_OPTS: Opt[] = [
  ...['ugc', 'demo', 'before_after', 'podcast', 'yapper', 'founder_ad', 'ai_avatar', 'animation', 'vsl', 'broll', 'skit', 'motion_graphics', 'scrolling_text', 'news_style'].map((v) => ({ v: `v:${v}`, l: label(v) })),
  { v: 'drama', l: 'AI drama' },
  ...['native', 'infographic_comparison', 'organic_photo', 'screenshot', 'social_proof_graphic', 'sale_graphic', 'product_shot', 'lifestyle', 'before_after', 'illustration', 'cartoon_meme'].map((v) => ({ v: `s:${v}`, l: v === 'before_after' ? 'Antes y después (estático)' : label(v) })),
];

const DEFS: Def[] = [
  { key: 'language', label: 'Idioma', opts: [['es', 'Español'], ['en', 'Inglés'], ['pt', 'Portugués'], ['fr', 'Francés'], ['de', 'Alemán'], ['it', 'Italiano'], ['nl', 'Neerlandés'], ['pl', 'Polaco'], ['sv', 'Sueco'], ['da', 'Danés'], ['fi', 'Finlandés'], ['ro', 'Rumano'], ['cs', 'Checo'], ['el', 'Griego'], ['hu', 'Húngaro'], ['tr', 'Turco'], ['ar', 'Árabe']].map(([v, l]) => ({ v, l })) },
  { key: 'geo', label: 'País', opts: [['US', 'Estados Unidos'], ['GB', 'Reino Unido'], ['ES', 'España'], ['PT', 'Portugal'], ['FR', 'Francia'], ['DE', 'Alemania'], ['IT', 'Italia'], ['NL', 'Países Bajos'], ['BE', 'Bélgica'], ['IE', 'Irlanda'], ['AT', 'Austria'], ['SE', 'Suecia'], ['DK', 'Dinamarca'], ['FI', 'Finlandia'], ['PL', 'Polonia'], ['RO', 'Rumania'], ['CZ', 'Chequia'], ['GR', 'Grecia'], ['HU', 'Hungría'], ['CA', 'Canadá'], ['AU', 'Australia']].map(([v, l]) => ({ v, l })) },
  { key: 'niche', label: 'Nicho', opts: [['30', 'Suplementos'], ['16', 'Salud y bienestar'], ['5', 'Belleza'], ['32', 'Skincare'], ['13', 'Alimentos y bebidas'], ['23', 'Mascotas'], ['20', 'Bebés y niños'], ['17', 'Hogar'], ['26', 'Deporte'], ['11', 'Moda'], ['1', 'Accesorios'], ['19', 'Joyas y relojes'], ['27', 'Tecnología'], ['22', 'Salud (médico)'], ['34', 'Cajas de suscripción']].map(([v, l]) => ({ v, l })) },
  { key: 'performance_scores', label: 'Rendimiento', opts: [['winning', '★★★★★ Ganador'], ['optimized', '★★★★ Optimizado'], ['growing', '★★★ Creciendo'], ['scaling', '★★ Escalando'], ['testing', '★ En testeo']].map(([v, l]) => ({ v, l })) },
  { key: 'style', label: 'Estilo', opts: STYLE_OPTS },
  { key: 'ad_format', label: 'Formato', opts: o('video', 'image', 'carousels', 'dcos', 'dpas') },
  { key: 'who_in_ad', label: 'Quién aparece', opts: o('customer_creator', 'expert', 'founder', 'ai_person', 'mascot', 'celebrity', 'employee', 'multiple_people', 'nobody') },
  { key: 'awareness', label: 'Conciencia', opts: o('unaware', 'problem_aware', 'solution_aware', 'product_aware', 'ready_to_buy') },
  { key: 'angle', label: 'Ángulo', opts: o('problem_solution', 'benefits', 'mechanism', 'dream_outcome', 'fear', 'social_proof', 'educational', 'old_way_vs_new_way', 'myth_busting', 'founder_story', 'david_vs_goliath', 'cost_of_waiting', 'urgency', 'offer', 'new_launch', 'seasonal') },
  { key: 'offer_type', label: 'Oferta', opts: o('percent_off', 'dollar_off', 'bogo_1_1', 'bogo_2_1', 'bogo_2_2', 'bogo_3_2', 'bundle', 'free_gift', 'free_shipping', 'guarantee', 'subscription', 'free_trial', 'payment_plans', 'limited_drop', 'quiz', 'none') },
  { key: 'page_type', label: 'Página de destino', opts: o('product_page', 'advertorial', 'listicle', 'quiz_page', 'vsl_page', 'collection_page', 'homepage', 'squeeze_page', 'blog_post', 'landing_page') },
  { key: 'video_lengths', label: 'Duración', opts: [['less_than_1_min', 'Menos de 1 min'], ['1_to_3_min', '1 a 3 min'], ['3_to_5_min', '3 a 5 min'], ['more_than_5_min', 'Más de 5 min']].map(([v, l]) => ({ v, l })) },
  { key: 'run_time', label: 'Días activo', single: true, opts: [['7', 'Más de 7 días'], ['30', 'Más de 30 días'], ['60', 'Más de 60 días'], ['90', 'Más de 90 días'], ['180', 'Más de 180 días']].map(([v, l]) => ({ v, l })) },
  { key: 'launched_days', label: 'Lanzado', single: true, opts: [['7', 'Últimos 7 días'], ['14', 'Últimos 14 días'], ['30', 'Últimos 30 días'], ['90', 'Últimos 90 días']].map(([v, l]) => ({ v, l })) },
];
const VISIBLE = 8;
const SORTS: Opt[] = [{ v: '', l: 'Más relevantes' }, { v: 'performance_score', l: 'Mejor rendimiento' }, { v: 'days_active', l: 'Más días activo' }, { v: 'used_count', l: 'Más duplicados' }, { v: 'start_date', l: 'Más nuevos' }];

type Preset = { l: string; f: F; sort?: string };
const PRESETS: Preset[] = [
  { l: 'Ganadores en español', f: { language: ['es'], performance_scores: ['optimized', 'winning'] } },
  { l: 'Ganadores del mes', f: { performance_scores: ['winning'], launched_days: ['30'] } },
  { l: 'Más duplicados', f: { performance_scores: ['optimized', 'winning'] }, sort: 'used_count' },
  { l: 'Lanzados esta semana', f: { launched_days: ['7'] }, sort: 'performance_score' },
  { l: 'VSL', f: { style: ['v:vsl'] } },
  { l: 'Native', f: { style: ['s:native'] } },
  { l: 'UGC', f: { style: ['v:ugc'] } },
  { l: 'AI drama', f: { style: ['drama'] } },
  { l: 'Advertoriales', f: { page_type: ['advertorial'] } },
  { l: 'Listicles', f: { page_type: ['listicle'] } },
  { l: 'Quiz funnels', f: { page_type: ['quiz_page'] } },
  { l: 'Suplementos', f: { niche: ['30'], performance_scores: ['optimized', 'winning'] } },
  { l: 'Belleza y skincare', f: { niche: ['5', '32'], performance_scores: ['optimized', 'winning'] } },
  { l: 'Mascotas', f: { niche: ['23'], performance_scores: ['optimized', 'winning'] } },
];

const optLabel = (key: string, v: string) => DEFS.find((d) => d.key === key)?.opts.find((x) => x.v === v)?.l.replace(/^★+ /, '') ?? v;

/** Pasa los filtros de la pantalla al formato de la función (el estilo se reparte en video, estático y drama). */
function toPayload(f: F, sort: string) {
  const out: Record<string, unknown> = { sort };
  for (const [k, vals] of Object.entries(f)) {
    if (!vals.length) continue;
    if (k === 'style') {
      const v = vals.filter((x) => x.startsWith('v:')).map((x) => x.slice(2));
      const s = vals.filter((x) => x.startsWith('s:')).map((x) => x.slice(2));
      if (v.length) out.video_format = v.join(',');
      if (s.length) out.static_format = s.join(',');
      if (vals.includes('drama')) out.is_drama = true;
    } else out[k] = DEFS.find((d) => d.key === k)?.single ? vals[0] : vals.join(',');
  }
  return out;
}

export default function Explore({ onBrand }: { onBrand: (id: number) => void }) {
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>(PRESETS[0].f);
  const [sort, setSort] = useState('');
  const [preset, setPreset] = useState(0);
  const [openKey, setOpenKey] = useState('');
  const [allFilters, setAllFilters] = useState(false);
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  const run = async (opts: { page?: number; q?: string; f?: F; sort?: string } = {}) => {
    const nextPage = opts.page ?? 1;
    setBusy(true);
    setError('');
    const { data, error: err, extra } = await hookd<{ ads: Ad[]; total: number | null; has_more: boolean; remaining_today: number }>({
      action: 'search', query: (opts.q ?? q).trim(), filters: toPayload(opts.f ?? f, opts.sort ?? sort), page: nextPage,
    });
    setBusy(false);
    if (err || !data) {
      setError(err ?? '');
      if (typeof extra?.remaining_today === 'number') setLeft(extra.remaining_today);
      return;
    }
    setAds((prev) => (nextPage > 1 && prev ? [...prev, ...data.ads.filter((r) => !prev.some((p) => p.id === r.id))] : data.ads));
    setTotal(data.total ?? null);
    setPage(nextPage);
    setMore(!!data.has_more);
    if (typeof data.remaining_today === 'number') setLeft(data.remaining_today);
  };

  // Arranca con el feed de ganadores en español (sale de la caché compartida casi siempre).
  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!openKey) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !bar.current?.contains(e.target as Node)) setOpenKey('');
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [openKey]);

  const toggle = (d: Def, v: string) => {
    setPreset(-1);
    setF((prev) => {
      const cur = prev[d.key] ?? [];
      const next = d.single ? (cur[0] === v ? [] : [v]) : cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
      return { ...prev, [d.key]: next };
    });
  };
  const applied = DEFS.flatMap((d) => (f[d.key] ?? []).map((v) => ({ key: d.key, v, l: optLabel(d.key, v), group: d.label })));
  const remove = (key: string, v: string) => {
    const next = { ...f, [key]: (f[key] ?? []).filter((x) => x !== v) };
    setF(next); setPreset(-1); run({ f: next });
  };
  const clearAll = () => { setF({}); setPreset(-1); if (q.trim()) run({ f: {} }); };
  const pickPreset = (i: number) => {
    const p = PRESETS[i];
    setPreset(i); setF(p.f); setQ(''); setSort(p.sort ?? ''); setOpenKey('');
    run({ f: p.f, q: '', sort: p.sort ?? '' });
  };

  return (
    <div className="ex">
      <div className="ex__presets" role="group" aria-label="Accesos rápidos">
        {PRESETS.map((p, i) => (
          <button key={p.l} type="button" className={`ex__preset${preset === i ? ' is-on' : ''}`} aria-pressed={preset === i} onClick={() => pickPreset(i)} disabled={busy}>{p.l}</button>
        ))}
      </div>

      <form className="ex__search" onSubmit={(e) => { e.preventDefault(); setOpenKey(''); run(); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscá un producto, un problema o una marca (por ejemplo: creatina, insomnio, caída del pelo)" aria-label="Buscar anuncios" />
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy && page === 1 ? 'Buscando…' : 'Buscar'}</button>
      </form>

      <div className="ex__filters" ref={bar}>
        {DEFS.filter((d, i) => allFilters || i < VISIBLE || (f[d.key] ?? []).length > 0).map((d) => {
          const n = (f[d.key] ?? []).length;
          const isOpen = openKey === d.key;
          return (
            <div key={d.key} className="ex__fwrap">
              <button type="button" className={`ex__pill${n ? ' has-value' : ''}${isOpen ? ' is-open' : ''}`} aria-expanded={isOpen} onClick={() => setOpenKey(isOpen ? '' : d.key)}>
                {d.label}{n > 0 && <span className="ex__pill-n">{n}</span>}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {isOpen && (
                <div className="ex__pop" role="dialog" aria-label={d.label}>
                  <div className="ex__pop-list">
                    {d.opts.map((x) => {
                      const on = (f[d.key] ?? []).includes(x.v);
                      return (
                        <label key={x.v} className={`ex__opt${on ? ' is-on' : ''}`}>
                          <input type={d.single ? 'radio' : 'checkbox'} name={d.key} checked={on} onChange={() => toggle(d, x.v)} onClick={() => d.single && on && toggle(d, x.v)} />
                          <span>{x.l}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="ex__pop-foot">
                    <button type="button" className="ex__link" onClick={() => setF((prev) => ({ ...prev, [d.key]: [] }))} disabled={!n}>Limpiar</button>
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => { setOpenKey(''); run(); }} disabled={busy}>Aplicar</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!allFilters && DEFS.length > VISIBLE && <button type="button" className="ex__morebtn" onClick={() => setAllFilters(true)}>Mostrar {DEFS.slice(VISIBLE).filter((d) => !(f[d.key] ?? []).length).length} filtros más</button>}
      </div>

      {applied.length > 0 && (
        <div className="ex__applied">
          <span className="muted">Filtros ({applied.length}):</span>
          {applied.map((a) => (
            <button key={a.key + a.v} type="button" className="ex__chip" onClick={() => remove(a.key, a.v)} disabled={busy} aria-label={`Sacar ${a.group}: ${a.l}`}>
              <span className="muted">{a.group}</span> {a.l} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button type="button" className="ex__link" onClick={clearAll}>Limpiar todo</button>
        </div>
      )}

      <div className="ex__toolbar">
        <span className="ex__total">{busy && page === 1 ? 'Buscando…' : total != null ? `${nf.format(total)} anuncios` : ads ? `${ads.length} anuncios` : ''}</span>
        <div className="ex__toolbar-right">
          {left != null && <span className="muted">{left} {left === 1 ? 'búsqueda' : 'búsquedas'} hoy</span>}
          <select className="field ex__sort" value={sort} onChange={(e) => { setSort(e.target.value); run({ sort: e.target.value }); }} aria-label="Ordenar">
            {SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
        </div>
      </div>

      {error && <p className="ex__error" role="alert">{error}</p>}

      {ads && ads.length === 0 && !busy ? (
        <div className="card ex__empty"><p>No hay anuncios con esa búsqueda y esos filtros. Probá sacando alguno o buscando en inglés.</p></div>
      ) : (
        <div className={`ex__grid${busy && page === 1 ? ' is-loading' : ''}`}>
          {(ads ?? []).map((ad, i) => <AdCard key={ad.id || i} ad={ad} onBrand={onBrand} />)}
          {!ads && busy && Array.from({ length: 10 }, (_, i) => <div key={i} className="adc adc--skeleton" aria-hidden="true" />)}
        </div>
      )}

      {more && ads && ads.length > 0 && (
        <div className="ex__more">
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => run({ page: page + 1 })}>{busy ? 'Cargando…' : 'Cargar más'}</button>
        </div>
      )}
    </div>
  );
}
