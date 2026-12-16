import { useMemo, useState } from 'react';
import { seeded } from '../brand/canvas';
import { supabase } from '../lib/supabase';

type LiveAd = { id: string; brand: string; hook: string; format: string; market: string; niche: string; days: number | null; thumb: string; video: string; link: string };

type Ad = { id: number; brand: string; niche: string; format: string; market: string; days: number; hook: string; ratio: '9:16' | '1:1' | '4:5' };

// Datos de ejemplo para la vista previa. Cuando se conecte la API, salen de la biblioteca real.
const SAMPLE: Ad[] = [
  { id: 1, brand: 'Marca A', niche: 'Colágeno', format: 'UGC', market: 'EE. UU.', days: 142, hook: 'Dejé de esconder las manos en las fotos', ratio: '9:16' },
  { id: 2, brand: 'Marca B', niche: 'Magnesio', format: 'Native', market: 'EE. UU.', days: 96, hook: 'Me despertaba a las 3 de la mañana todos los días', ratio: '4:5' },
  { id: 3, brand: 'Marca C', niche: 'Café funcional', format: 'Ugly ad', market: 'España', days: 61, hook: 'Lo que tomo en vez del segundo café', ratio: '9:16' },
  { id: 4, brand: 'Marca D', niche: 'Proteína', format: 'Estático', market: 'México', days: 38, hook: '30 g de proteína y sabe a postre', ratio: '1:1' },
  { id: 5, brand: 'Marca E', niche: 'Cuidado capilar', format: 'AI drama', market: 'EE. UU.', days: 74, hook: 'Mi hermana me preguntó si me había hecho algo', ratio: '9:16' },
  { id: 6, brand: 'Marca F', niche: 'Mascotas', format: 'Animado', market: 'EE. UU.', days: 120, hook: 'Tu perro no se rasca por aburrimiento', ratio: '9:16' },
  { id: 7, brand: 'Marca G', niche: 'Electrolitos', format: 'UGC', market: 'España', days: 33, hook: 'Si te duele la cabeza a las 4 de la tarde, leé esto', ratio: '9:16' },
  { id: 8, brand: 'Marca H', niche: 'Creatina', format: 'Native', market: 'México', days: 88, hook: 'Tengo 52 años y empecé con creatina', ratio: '4:5' },
  { id: 9, brand: 'Marca I', niche: 'Skincare', format: 'Ugly ad', market: 'EE. UU.', days: 205, hook: 'Mi dermatóloga me pidió el nombre', ratio: '4:5' },
  { id: 10, brand: 'Marca J', niche: 'Té', format: 'Estático', market: 'España', days: 47, hook: 'La hinchazón no es por lo que comés', ratio: '1:1' },
  { id: 11, brand: 'Marca K', niche: 'Vitaminas', format: 'Animado cantado', market: 'EE. UU.', days: 64, hook: 'Una gomita a la mañana y listo', ratio: '9:16' },
  { id: 12, brand: 'Marca L', niche: 'Colágeno', format: 'AI drama', market: 'México', days: 112, hook: 'Él no sabía que yo ya había cumplido 50', ratio: '9:16' },
];

const FORMATS = ['Todos', 'UGC', 'Native', 'Ugly ad', 'Estático', 'Animado', 'Animado cantado', 'AI drama'];
const MARKETS = ['Todos', 'EE. UU.', 'España', 'México'];
const MIN_DAYS = [0, 30, 60, 90];

function Thumb({ ad }: { ad: Ad }) {
  const rnd = seeded(`ad-${ad.id}`);
  const h1 = 14 + rnd() * 22, h2 = 8 + rnd() * 20;
  const video = !['Estático', 'Native', 'Ugly ad'].includes(ad.format);
  return (
    <div className="ad-card__thumb" style={{ background: `radial-gradient(circle at ${30 + rnd() * 40}% ${25 + rnd() * 30}%, hsl(${h1} 80% 42% / .55), transparent 60%), linear-gradient(160deg, hsl(${h2} 45% 14%), #0b0806)` }}>
      <span className="ad-card__hook">{ad.hook}</span>
      {video && (
        <span className="ad-card__play" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
        </span>
      )}
      <span className="ad-card__ratio">{ad.ratio}</span>
    </div>
  );
}

/** Vista previa de la biblioteca de anuncios (GetHookd adentro del campus). */
export default function AdsLibraryPage({ embedded = false }: { embedded?: boolean }) {
  const [q, setQ] = useState('');
  const [format, setFormat] = useState('Todos');
  const [market, setMarket] = useState('Todos');
  const [minDays, setMinDays] = useState(0);
  const [saved, setSaved] = useState<Set<number>>(new Set());
  // Búsqueda real en GetHookd (por la función del servidor). Sin clave configurada, quedan los ejemplos.
  const [live, setLive] = useState<LiveAd[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const search = async () => {
    const term = q.trim();
    if (!term || busy) return;
    setBusy(true);
    setNote('');
    const { data, error } = await supabase.functions.invoke('gethookd', { body: { query: term } });
    setBusy(false);
    if (error || !data) {
      let msg = 'No se pudo buscar. Probá de nuevo.';
      try { msg = (await (error as { context?: Response })?.context?.json())?.error ?? msg; } catch { /* sin detalle */ }
      setNote(msg);
      return;
    }
    if (data.configured === false) { setNote('La conexión con GetHookd todavía no está activa: estos son anuncios de ejemplo.'); return; }
    setLive(data.ads as LiveAd[]);
    setNote(typeof data.remaining_today === 'number' ? `Te quedan ${data.remaining_today} búsquedas hoy.` : '');
  };

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return SAMPLE.filter((a) => (format === 'Todos' || a.format === format) && (market === 'Todos' || a.market === market) && a.days >= minDays && (!s || `${a.brand} ${a.niche} ${a.hook}`.toLowerCase().includes(s))).sort((a, b) => b.days - a.days);
  }, [q, format, market, minDays]);

  const toggle = (id: number) => setSaved((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className={embedded ? '' : 'fade-in'}>
      <header className={`page__header page__header--center${embedded ? ' page__header--embedded' : ''}`}>
        <span className="badge badge--soon">{live ? 'En vivo · GetHookd' : 'Vista previa · datos de ejemplo'}</span>
        {embedded ? <h2 className="page__title page__title--sm">Anuncios que están escalando</h2> : <h1 className="page__title">Anuncios que están escalando</h1>}
        <p className="page__lead">Buscá por producto, nicho o marca y filtrá por días activo: un anuncio que lleva meses prendido es uno que alguien sigue pagando porque le deja plata.</p>
      </header>

      <div className="ads__bar">
        <label className="ads__search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input className="ads__input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Colágeno, magnesio, una marca… y Enter" aria-label="Buscar anuncios" />
          <button type="button" className="btn btn--ghost btn--sm ads__go" onClick={search} disabled={busy || !q.trim()}>{busy ? 'Buscando…' : 'Buscar'}</button>
        </label>
        <select className="field ads__select" value={market} onChange={(e) => setMarket(e.target.value)} aria-label="Mercado">
          {MARKETS.map((m) => <option key={m} value={m}>{m === 'Todos' ? 'Todos los mercados' : m}</option>)}
        </select>
        <select className="field ads__select" value={minDays} onChange={(e) => setMinDays(Number(e.target.value))} aria-label="Días activo">
          {MIN_DAYS.map((d) => <option key={d} value={d}>{d ? `Más de ${d} días activo` : 'Cualquier antigüedad'}</option>)}
        </select>
      </div>
      <div className="ads__chips" role="group" aria-label="Formato">
        {FORMATS.map((f) => (
          <button key={f} type="button" className={`chip${format === f ? ' is-on' : ''}`} aria-pressed={format === f} onClick={() => setFormat(f)}>{f}</button>
        ))}
      </div>

      {note && <p className="ads__note">{note}</p>}

      {live ? (
        live.length === 0 ? (
          <div className="card ads__empty"><p>GetHookd no encontró anuncios para “{q}”. Probá con otra palabra, mejor en inglés.</p></div>
        ) : (
          <div className="ads__grid">
            {live.filter((ad) => ad.days == null || ad.days >= minDays).map((ad, i) => (
              <article key={ad.id || i} className="card spot ad-card">
                <div className="ad-card__thumb" style={ad.thumb ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,.75)), url("${ad.thumb}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
                  {ad.hook && <span className="ad-card__hook">{ad.hook}</span>}
                  {ad.video && <span className="ad-card__play" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>}
                </div>
                <div className="ad-card__body">
                  <div className="ad-card__row">
                    <span className="ad-card__brand">{ad.brand}</span>
                    {ad.days != null && <span className="ad-card__days">{ad.days} días</span>}
                  </div>
                  <span className="ad-card__meta">{[ad.niche, ad.format, ad.market].filter(Boolean).join(' · ')}</span>
                  {ad.link && <a className="btn btn--ghost ad-card__save" href={ad.link} target="_blank" rel="noreferrer">Ver la página ↗</a>}
                </div>
              </article>
            ))}
          </div>
        )
      ) : (<>
      <p className="ads__count muted">{list.length} {list.length === 1 ? 'anuncio' : 'anuncios'} de ejemplo · ordenados por días activo</p>

      {list.length === 0 ? (
        <div className="card ads__empty">
          <p>No hay anuncios con esos filtros.</p>
          <button type="button" className="btn btn--ghost" onClick={() => { setQ(''); setFormat('Todos'); setMarket('Todos'); setMinDays(0); }}>Limpiar filtros</button>
        </div>
      ) : (
        <div className="ads__grid">
          {list.map((ad) => (
            <article key={ad.id} className="card spot ad-card">
              <Thumb ad={ad} />
              <div className="ad-card__body">
                <div className="ad-card__row">
                  <span className="ad-card__brand">{ad.brand}</span>
                  <span className="ad-card__days">{ad.days} días</span>
                </div>
                <span className="ad-card__meta">{ad.niche} · {ad.format} · {ad.market}</span>
                <button type="button" className={`btn btn--ghost ad-card__save${saved.has(ad.id) ? ' is-saved' : ''}`} aria-pressed={saved.has(ad.id)} onClick={() => toggle(ad.id)}>
                  {saved.has(ad.id) ? 'Guardado en tu board' : 'Guardar en tu board'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      </>)}
    </div>
  );
}
