import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import AdCard from './AdCard';
import { hookd, type Ad, type BrandReport, type Funnel, type Group } from './api';
import { label, nf, shortDate } from './labels';

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const pathOf = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname === '/' ? '' : x.pathname); } catch { return u; } };
const pct = (n: number) => `${n.toLocaleString('es-AR', { maximumFractionDigits: n < 10 ? 2 : 1 })} %`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Direcciones que no son una tienda: se nombran por el servicio. */
const SERVICIOS: [RegExp, string][] = [[/(^|\.)(facebook|fb)\.(com|me)$/, 'Página de Facebook'], [/(^|\.)instagram\.com$/, 'Perfil de Instagram'], [/^m\.me$/, 'Chat de Messenger'], [/(^|\.)(wa\.me|whatsapp\.com)$/, 'Chat de WhatsApp']];
const FIJAS: Record<string, string> = { cart: 'Carrito', checkout: 'Checkout', checkouts: 'Checkout', thank_you: 'Página de gracias', 'thank-you': 'Página de gracias' };
/** Un código sin sentido para quien lee: un UUID, un número largo o letras y números muy mezclados ("set30piezas" no cuenta). */
const esCodigo = (s: string) => /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(s) || /^\d{5,}$/.test(s) || (/^[a-z0-9]{8,}$/i.test(s) && (s.match(/\d(?=[a-z])|[a-z](?=\d)/gi) ?? []).length >= 3);

/** Un nombre legible para una página a partir de su dirección: "/products/set-30-piezas" → "Set 30 piezas". */
export const pageName = (u: string) => {
  try {
    const url = new URL(u);
    const servicio = SERVICIOS.find(([re]) => re.test(url.hostname));
    if (servicio) return servicio[1];
    const segs = url.pathname.split('/').filter(Boolean);
    if (!segs.length) return 'Página de inicio';
    const fijo = FIJAS[segs[segs.length - 1].toLowerCase()] || FIJAS[segs[0].toLowerCase()];
    if (fijo) return fijo;
    const crudo = decode(segs[segs.length - 1]).replace(/\.(html?|php|aspx?)$/i, '');
    if (esCodigo(crudo)) return `Página ${crudo.slice(0, 8)}`;
    const s = crudo.replace(/[-_+]+/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Página de inicio';
  } catch { return u; }
};

export const Ico = ({ d, s = 20, w = 1.7 }: { d: string; s?: number; w?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const Ext = () => <Ico d="M7 17 17 7M8 7h9v9" s={12} w={2.2} />;
const Play = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>;
export const D = {
  tienda: 'M4 9l1.5-5h13L20 9M4 9h16M4 9v11h16V9M9 20v-6h6v6',
  anuncio: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  pagina: 'M4 5h16v14H4zM4 9h16',
  carrito: 'M3 4h2l2.4 11h11l2-8H6.2M9 20.500h.01M18 20.500h.01',
};
const D_COMO = {
  formato: 'M4 5h11v14H4zM15 10l5-3v10l-5-3',
  persona: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8M4 21c1-5 4-7 8-7s7 2 8 7',
  hook: 'M4 10v4h4l7 5V5l-7 5zM18.500 9a4 4 0 0 1 0 6',
  angulo: 'M9 18h6M10 21h4M12 3a6 6 0 0 1 4 10.500c-1 .9-1 1.500-1 2.500H9c0-1 0-1.600-1-2.500A6 6 0 0 1 12 3',
  oferta: 'M2 6h12v10H2zM14 10h4l3 3v3h-7M6.500 19a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3M17 19a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3',
  rendimiento: 'M6 21V4M6 4h12l-3 4 3 4H6',
};

/** "none" quiere decir cosas distintas según qué se cuenta. */
const valor = (by: string, v: string) => (v === 'none' && by !== 'offer_type' ? 'Ninguno' : label(v));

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
                <span className="bs__bar-label">{valor(g.by, i.value)}</span>
                <span className="bs__bar-track"><span style={{ width: `${(i.count / max) * 100}%` }} /></span>
                <span className="bs__bar-n">{nf.format(i.count)}</span>
              </div>
            ))}
          </div>
        );
      })}
      {groups[0]?.basis === 'analyzed_ads' && groups[0].sample != null && <p className="bs__note">Sobre {nf.format(groups[0].sample)} {groups[0].sample === 1 ? 'anuncio analizado' : 'anuncios analizados'}</p>}
    </div>
  );
}

/** "Cómo arma sus anuncios": lo que más usa en cada parte, en una línea. Las barras completas quedan a un toque. */
function Como({ o }: { o: BrandReport['overview'] }) {
  const [abierto, setAbierto] = useState(false);
  const tiersTotal = o.tiers.reduce((s, t) => s + t.count, 0);
  const nodos: { t: string; v: string; n: string; d: string }[] = [];
  const sumar = (t: string, g: Group | undefined, d: string) => {
    const top = g?.items[0];
    if (!g || !top) return;
    const de = g.sample ?? o.matching;
    nodos.push({ t, v: valor(g.by, top.value), n: de != null ? `${nf.format(top.count)} de ${nf.format(de)}` : nf.format(top.count), d });
  };
  sumar('Formato', o.formats.find((g) => g.by === 'display_formats') ?? o.formats[0], D_COMO.formato);
  sumar('Quién aparece', o.personas.find((g) => g.by === 'who_in_ad'), D_COMO.persona);
  sumar('Hook', o.hooks.find((g) => g.by === 'written_hook') ?? o.hooks[0], D_COMO.hook);
  sumar('Ángulo', o.angles[0], D_COMO.angulo);
  sumar('Oferta', o.offers[0], D_COMO.oferta);
  if (tiersTotal > 0) {
    const g = o.tiers.find((t) => t.value === 'winning')?.count ?? 0;
    nodos.push({ t: 'Rendimiento', v: g ? `${nf.format(g)} ${g === 1 ? 'ganador' : 'ganadores'}` : 'Sin ganadores', n: `de ${nf.format(tiersTotal)}`, d: D_COMO.rendimiento });
  }
  if (!nodos.length) return null;
  return (
    <section className="mp__como">
      <header>
        <div>
          <h3>Cómo arma sus anuncios</h3>
          <p>{o.analyzed ? 'Lo que más usa en cada parte, contado por separado.' : 'GetHookd todavía no analizó los anuncios de esta marca. Los ángulos, las ofertas y los hooks se suman cuando los analice.'}</p>
        </div>
        <button type="button" className="btn btn--ghost btn--sm" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>{abierto ? 'Ocultar el detalle' : 'Ver el detalle'}</button>
      </header>
      <ol className="mp__cadena" style={{ '--n': nodos.length } as CSSProperties}>
        {nodos.map((x) => <li key={x.t}><span className="nodo"><Ico d={x.d} /></span><small>{x.t}</small><b>{x.v}</b><small>{x.n}</small></li>)}
      </ol>
      {abierto && (
        <div className="bs__grid mp__detalle">
          {tiersTotal > 0 && <Bars title="Rendimiento de sus anuncios" groups={[{ by: 'tier', sample: null, basis: '', items: o.tiers }]} />}
          <Bars title="Formatos" groups={o.formats} />
          <Bars title="Ofertas" groups={o.offers} />
          <Bars title="Ángulos" groups={o.angles} />
          <Bars title="Hooks" groups={o.hooks} />
          <Bars title="Quién aparece y a quién le habla" groups={o.personas} />
        </div>
      )}
    </section>
  );
}

/** GetHookd casi nunca trae la captura de la página: en su lugar va el dibujo de ese tipo de página, sin textos ni precios. */
function Dibujo({ tipo }: { tipo: string }) {
  const l = (x: number, y: number, w: number, h = 7, c = 'l') => <rect key={`${x}-${y}`} className={c} x={x} y={y} width={w} height={h} rx={h / 2} />;
  let c: ReactNode;
  if (['listicle', 'advertorial', 'blog_post'].includes(tipo)) c = <>{l(24, 20, 210, 11, 'f')}{l(24, 38, 140, 11, 'f')}{[0, 1, 2].map((i) => <g key={i}><rect className="c" x="24" y={66 + i * 42} width="52" height="32" rx="6" />{l(92, 71 + i * 42, 150)}{l(92, 86 + i * 42, 186)}</g>)}</>;
  else if (['quiz_page', 'squeeze_page'].includes(tipo)) c = <>{l(60, 20, 200, 5)}{l(60, 20, 60, 5, 'a')}{l(80, 42, 160, 11, 'f')}{[0, 1, 2, 3].map((i) => <g key={i}><rect className={i === 1 ? 'c on' : 'c'} x={i % 2 ? 166 : 46} y={i > 1 ? 130 : 74} width="108" height="46" rx="10" />{l((i % 2 ? 166 : 46) + 22, (i > 1 ? 130 : 74) + 20, 64)}</g>)}</>;
  else if (['homepage', 'collection_page'].includes(tipo)) c = <><rect className="c" x="24" y="18" width="272" height="66" rx="10" />{l(44, 38, 120, 11, 'f')}{l(44, 58, 72, 9, 'a')}{[0, 1, 2].map((i) => <g key={i}><rect className="c" x={24 + i * 94} y="98" width="84" height="60" rx="8" />{l(24 + i * 94, 168, 64)}</g>)}</>;
  else c = <><rect className="c" x="24" y="20" width="124" height="158" rx="10" /><path className="g" d="M66 118l20-24 16 18 9-10 17 22zM72 82a7 7 0 1 0 .1 0" />{l(168, 24, 126, 11, 'f')}{l(168, 42, 84, 11, 'f')}{l(168, 74, 124)}{l(168, 90, 110)}{l(168, 106, 92)}<rect className="b" x="168" y="138" width="126" height="32" rx="9" /></>;
  return <svg className="mp__dibujo" viewBox="0 0 320 198" aria-hidden="true">{c}</svg>;
}

/** Miniatura del anuncio. Algunas vencen o no se dejan mostrar desde otro sitio: ahí queda el fondo liso. */
function Mini({ ad }: { ad: Ad }) {
  const [falla, setFalla] = useState(false);
  return (
    <span className="mp__mini">
      {ad.thumb && !falla ? <img src={ad.thumb} alt="" referrerPolicy="no-referrer" onError={() => setFalla(true)} /> : <Ico d={D.anuncio} s={20} w={1.4} />}
      {ad.video && <span className="mp__play"><Play /></span>}
    </span>
  );
}

function Anuncio({ ad, primero }: { ad: Ad; primero: boolean }) {
  const formato = `${ad.format || (ad.video ? 'Video' : 'Anuncio')}${ad.length != null ? ` ${mmss(ad.length)}` : ''}`;
  const dias = ad.days != null ? `${nf.format(ad.days)}\u00a0${ad.days === 1 ? 'día' : 'días'}` : '';
  const texto = ad.title || ad.body.slice(0, 90) || 'Anuncio sin título';
  const href = ad.share || ad.meta;
  const dentro = (
    <>
      <Mini ad={ad} />
      <span className="mp__txt">
        <b>{texto}</b>
        <small>{primero && <span className="fmt"><em>El que mejor rinde</em> · </span>}<span className="fmt">{formato}{dias && ' · '}</span>{dias}</small>
      </span>
    </>
  );
  return href
    ? <a className="mp__ad" href={href} target="_blank" rel="noreferrer" title={texto} aria-label={`Abrir el anuncio: ${texto}. ${formato}${dias ? `, ${dias} activo` : ''}`}>{dentro}</a>
    : <div className="mp__ad" title={texto}>{dentro}</div>;
}

type Carga = { ads?: Ad[]; error?: string; busy?: boolean };

/** El recorrido del funnel elegido: sus anuncios, la página a la que mandan y qué promete. */
function Flujo({ f, carga, abierto, onMas, onReintentar }: { f: Funnel; carga: Carga; abierto: boolean; onMas: () => void; onReintentar: () => void }) {
  const [sinCaptura, setSinCaptura] = useState(false);
  const lista = f.top.length ? f.top : carga.ads ?? [];
  const ver = lista.slice(0, 3);
  const hay = Math.max(f.ads ?? 0, lista.length);
  const mas = hay - ver.length;
  const lead = lista[0];
  const tipo = f.type ? label(f.type) : 'Página de destino';
  const promesa = lead ? lead.title || lead.body.slice(0, 140) : '';
  return (
    <div className="mp__flujo" id="mp-flujo">
      <section className="mp__ads" aria-label="Los anuncios">
        <h4 className="mp__paso"><span>1</span>Los anuncios</h4>
        <div className="mp__lista">
          {ver.map((a, i) => <Anuncio key={a.id} ad={a} primero={i === 0 && hay > 1} />)}
          {ver.length > 0 && mas > 0 && (
            <button type="button" className="mp__mas" aria-expanded={abierto} onClick={onMas}>
              <b>+{nf.format(mas)}</b><span>{mas === 1 ? 'anuncio más' : 'anuncios más'}</span><Ico d="m6 9 6 6 6-6" s={14} w={2.2} />
            </button>
          )}
          {!ver.length && (carga.error
            ? <div className="mp__nota" role="alert"><p>{carga.error}</p><button type="button" className="btn btn--ghost btn--sm" onClick={onReintentar}>Probar de nuevo</button></div>
            : carga.ads
              ? <div className="mp__nota"><p>GetHookd no trae anuncios activos de esta página ahora.</p></div>
              : <div className="mp__nota is-cargando" aria-busy="true"><span className="bs__spinner" aria-hidden="true" /><p>Buscando los anuncios de este funnel…</p></div>)}
        </div>
      </section>

      <section className="mp__hub" aria-label="La página a la que mandan">
        <h4 className="mp__paso"><span>2</span>A dónde manda</h4>
        <div className="mp__aro">
          <svg aria-hidden="true"><rect className="aro" width="100%" height="100%" rx="24" /></svg>
          <a className="mp__pag" href={f.url} target="_blank" rel="noreferrer" title={f.url} aria-label={`Abrir la página: ${pageName(f.url)}`}>
            <span className="mp__barra" aria-hidden="true"><i /><i /><i /><span>{hostOf(f.url)}</span></span>
            {f.preview && !sinCaptura
              ? <img src={f.preview} alt="" referrerPolicy="no-referrer" onError={() => setSinCaptura(true)} />
              : <Dibujo tipo={f.type} />}
          </a>
        </div>
        <div className="mp__pie">
          <b title={f.url}>{pageName(f.url)}</b>
          <small>{tipo}{f.firstSeen && ` · desde ${shortDate(f.firstSeen)}`}</small>
          <a href={f.url} target="_blank" rel="noreferrer" title={f.url}><span>{pathOf(f.url)}</span><Ext /></a>
        </div>
      </section>

      <section className="mp__fin" aria-label={f.next ? 'Qué pasa después' : 'Qué promete'}>
        <h4 className="mp__paso"><span>3</span>{f.next ? 'Qué pasa después' : 'Qué promete'}</h4>
        {f.next && (
          <div className="mp__sigue">
            <span><Ico d={/\/(cart|checkouts?)\b/i.test(f.next) ? D.carrito : D.pagina} s={22} /></span>
            <div><b>{pageName(f.next)}</b><a href={f.next} target="_blank" rel="noreferrer" title={f.next}><span>{pathOf(f.next)}</span><Ext /></a></div>
          </div>
        )}
        {promesa ? (
          <figure className="mp__prom">
            <figcaption>{f.next ? 'Qué promete el mejor anuncio' : hay > 1 ? 'En el anuncio que mejor rinde' : 'En su único anuncio'}</figcaption>
            <blockquote>{promesa}</blockquote>
            {lead.title && lead.body && lead.body !== lead.title && <p>{lead.body}</p>}
          </figure>
        ) : <p className="mp__sintexto">{carga.error ? 'Se completa cuando carguen los anuncios.' : lista.length || carga.ads ? 'GetHookd no trae el texto de estos anuncios.' : 'Buscando el texto del anuncio…'}</p>}
        {lead?.cta && <div className="mp__cta">Botón del anuncio <span>{lead.cta}</span></div>}
        {!f.next && <a className="mp__ver" href={f.url} target="_blank" rel="noreferrer">Abrir la página para ver qué sigue <Ext /></a>}
      </section>
    </div>
  );
}

type Lineas = { gris: string[]; on: { d: string; punta?: boolean; espera?: number; corta?: boolean }[]; ptos: [number, number][] };
const POR_FILA = 5;
const ANGOSTO = 760;

/** Las líneas se calculan con la posición real de cada tarjeta. Angosto: bajan por un riel a la izquierda. */
function medir(m: HTMLElement, sel: number): Lineas | null {
  const uno = (s: string) => m.querySelector(s);
  const R = m.getBoundingClientRect();
  const c = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left - R.left, y: r.top - R.top, r: r.right - R.left, b: r.bottom - R.top, cx: (r.left + r.right) / 2 - R.left, cy: (r.top + r.bottom) / 2 - R.top }; };
  const [eMarca, ePaso, eHub, eFin, ePie] = ['.mp__marca', '.mp__ads .mp__paso span', '.mp__aro', '.mp__fin', '.mp__pie'].map(uno);
  if (!eMarca || !ePaso || !eHub || !eFin || !ePie || !m.clientWidth) return null;
  const marca = c(eMarca), paso = c(ePaso), hub = c(eHub), fin = c(eFin), pie = c(ePie);
  const fns = [...m.querySelectorAll('.mp__fn')].map(c);
  const ads = [...m.querySelectorAll('.mp__ad, .mp__mas, .mp__nota')].map(c);
  const f = fns[sel];
  if (!f) return null;
  const n = (v: number) => v.toFixed(1);
  const V = (a: number, b: number, x: number, y: number) => { const k = (y - b) * 0.55; return `M${n(a)} ${n(b)}C${n(a)} ${n(b + k)} ${n(x)} ${n(y - k)} ${n(x)} ${n(y)}`; };
  const H = (a: number, b: number, x: number, y: number) => { const k = (x - a) * 0.5; return `M${n(a)} ${n(b)}C${n(a + k)} ${n(b)} ${n(x - k)} ${n(y)} ${n(x)} ${n(y)}`; };
  const L: Lineas = { gris: [], on: [], ptos: [] };
  const abre = (i: number) => (i - (ads.length - 1) / 2) * 9;
  if (m.clientWidth < ANGOSTO) {
    const x = 16, q = 14;
    fns.forEach((k, i) => { const d = `M${x} ${n(marca.b)}V${n(k.cy - q)}Q${x} ${n(k.cy)} ${x + q} ${n(k.cy)}H${n(k.x - 3)}`; if (i === sel) L.on.push({ d, punta: true }); else L.gris.push(d); });
    L.on.push({ d: `M${x} ${n(f.cy - q)}V${n(paso.y - 5)}`, punta: true, espera: 1 });
    const ty = hub.y - 13;
    ads.forEach((a, i) => L.on.push({ d: V(a.cx, a.b, hub.cx + abre(i), ty - 9), espera: i * 0.7 }));
    L.on.push({ d: `M${n(hub.cx)} ${n(ty - 9)}V${n(ty - 3)}`, punta: true, corta: true });
    L.on.push({ d: `M${n(hub.cx)} ${n(pie.b + 8)}V${n(fin.y - 5)}`, punta: true });
  } else {
    L.ptos.push([marca.cx, marca.b], [f.cx, f.b]);
    fns.forEach((k, i) => { const d = V(marca.cx, marca.b, k.cx, k.y - 4); if (i === sel) L.on.push({ d, punta: true }); else L.gris.push(d); });
    L.on.push({ d: V(f.cx, f.b, paso.cx, paso.y - 5), punta: true, espera: 1 });
    const px = hub.x - 13;
    ads.forEach((a, i) => { L.on.push({ d: H(a.r, a.cy, px - 12, hub.cy + abre(i)), espera: i * 0.7 }); L.ptos.push([a.r, a.cy]); });
    L.on.push({ d: `M${n(px - 12)} ${n(hub.cy)}H${n(px - 4)}`, punta: true, corta: true });
    L.on.push({ d: H(hub.r + 13, hub.cy, fin.x - 5, hub.cy), punta: true, espera: 0.4 });
    L.ptos.push([hub.r + 13, hub.cy]);
  }
  return L;
}

/** El mapa de una marca: de la marca a sus funnels, y del funnel elegido a sus anuncios, la página y lo que promete. */
export default function BrandMap({ r, logo, left, daily, onOtra }: { r: BrandReport; logo: ReactNode; left: number | null; daily: number; onOtra: () => void }) {
  const mapa = useRef<HTMLDivElement>(null);
  const todos = useRef<HTMLDivElement>(null);
  const [desde, setDesde] = useState(0);
  const [sel, setSel] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const [cargas, setCargas] = useState<Record<string, Carga>>({});
  const [lineas, setLineas] = useState<Lineas | null>(null);

  const total = r.brand.totalFunnels ?? r.funnels.length;
  const fila = r.funnels.slice(desde, desde + POR_FILA);
  const resto = r.funnels.length - POR_FILA;
  const f: Funnel | undefined = fila[sel];
  const maxAds = Math.max(1, ...r.funnels.map((x) => x.ads ?? 0));
  const carga = (f && cargas[f.url]) || {};

  const traer = useCallback(async (url: string) => {
    setCargas((c) => ({ ...c, [url]: { busy: true } }));
    const { data, error } = await hookd<{ ads: Ad[] }>({ action: 'funnel_ads', brand_id: r.brand.id, url });
    setCargas((c) => ({ ...c, [url]: data ? { ads: data.ads } : { error: error || 'No se pudieron traer los anuncios. Probá de nuevo.' } }));
  }, [r.brand.id]);

  // El reporte trae los anuncios de los primeros funnels. Los de los demás se piden al elegirlos.
  const falta = f && !f.top.length && !cargas[f.url] ? f.url : '';
  useEffect(() => { if (falta) void traer(falta); }, [falta, traer]);

  const elegir = (i: number) => { setSel(i); setAbierto(false); };
  const verMas = () => {
    if (!f) return;
    if (!abierto && !carga.ads && !carga.busy) void traer(f.url);
    setAbierto(!abierto);
  };
  useEffect(() => { if (abierto) todos.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }); }, [abierto, carga.ads]);

  const dibujar = useCallback(() => { if (mapa.current) setLineas(medir(mapa.current, sel)); }, [sel]);
  useLayoutEffect(dibujar, [dibujar, desde, cargas, r]);
  useEffect(() => {
    if (!mapa.current) return;
    const ojo = new ResizeObserver(dibujar);
    ojo.observe(mapa.current);
    void document.fonts?.ready.then(dibujar);
    return () => ojo.disconnect();
  }, [dibujar]);

  const dominio = r.brand.domain.trim();
  const nombre = r.brand.name.trim() || dominio || 'Marca sin nombre';
  const n = fila.length;
  const cuantos = desde ? (n === 1 ? 'El funnel que sigue' : `Los ${n} funnels que siguen`)
    : n === 1 ? (total > 1 ? 'Su funnel con más anuncios' : 'Tiene un solo funnel activo')
      : `Sus ${n} funnels ${total > n ? 'con más anuncios' : 'activos'}`;
  const nums = [[r.brand.active, 'anuncios activos'], [r.brand.withLanding, 'con página'], [total, total === 1 ? 'funnel' : 'funnels']] as const;

  return (
    <div className="mp" ref={mapa}>
      <svg className="mp__lines" aria-hidden="true">
        <defs><marker id="mp-punta" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M2 1.500 9.500 6 2 10.500" fill="none" stroke="#ff8a45" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></marker></defs>
        {lineas?.gris.map((d, i) => <path key={`g${i}`} className="ln" d={d} />)}
        {lineas?.on.map((l, i) => (
          <g key={`o${i}`}>
            <path className="ln is-on" d={l.d} markerEnd={l.punta ? 'url(#mp-punta)' : undefined} />
            {!l.corta && <><path className="ln--dash" d={l.d} /><path className="ln--luz" pathLength={200} d={l.d} style={l.espera ? { animationDelay: `-${l.espera}s` } : undefined} /></>}
          </g>
        ))}
        {lineas?.ptos.map(([x, y], i) => <circle key={`p${i}`} className="pto" cx={x} cy={y} r="4" />)}
      </svg>

      <div className="mp__top">
        <div className="mp__guia">
          <h3>El mapa de la marca</h3>
          {f && <p>{cuantos}. {r.funnels.length > 1 ? 'Tocá uno y seguí la línea para ver a dónde lleva.' : 'Seguí la línea para ver a dónde lleva.'}</p>}
        </div>
        <div className="mp__marca">
          <div className="mp__id">
            <span className="mp__logo">{logo}</span>
            <div><strong title={nombre}>{nombre}</strong>{dominio && <a href={`https://${dominio}`} target="_blank" rel="noreferrer"><span>{dominio}</span> <Ext /></a>}</div>
          </div>
          <dl className="mp__nums">{nums.map(([v, t]) => v != null && <div key={t}><dd>{nf.format(v)}</dd><dt>{t}</dt></div>)}</dl>
        </div>
        <div className="mp__der">
          <button type="button" className="btn btn--ghost btn--sm" onClick={onOtra}>Buscar otra marca</button>
          {left != null && <small>{left} de {daily} reportes disponibles hoy</small>}
        </div>
      </div>

      {f ? (
        <>
          <p className="mp__sub">{cuantos}.{r.funnels.length > 1 && ' Tocá uno.'}</p>
          <ol className="mp__funnels" style={{ '--n': n } as CSSProperties} data-pocos={n < POR_FILA || undefined} aria-label={cuantos}>
            {fila.map((x, i) => {
              const host = hostOf(x.url);
              return (
                <li key={x.url}>
                  <button type="button" className="mp__fn" aria-pressed={i === sel} aria-controls="mp-flujo" title={x.url} onClick={() => elegir(i)}>
                    <small>{x.type ? label(x.type) : host || 'Página de destino'}</small>
                    <b>{pageName(x.url)}</b>
                    <span className="mp__peso">{x.ads != null ? <><strong>{nf.format(x.ads)}</strong><span>{x.ads === 1 ? 'anuncio' : 'anuncios'}</span></> : <span>Sin dato de anuncios</span>}</span>
                    <span className="mp__pista" aria-hidden="true"><span style={{ width: `${Math.max(3, ((x.ads ?? 0) / maxAds) * 100)}%` }} /></span>
                    {x.change7d != null
                      ? <i className={x.change7d > 0 ? 'sube' : x.change7d < 0 ? 'baja' : ''}>{x.change7d > 0 ? '▲' : x.change7d < 0 ? '▼' : '='} {pct(Math.abs(x.change7d))} en 7 días</i>
                      : <i>{x.share != null && `${pct(x.share)} de la marca`}</i>}
                  </button>
                </li>
              );
            })}
          </ol>
          {resto > 0 && (
            <button type="button" className="mp__otros" onClick={() => { setDesde(desde ? 0 : POR_FILA); elegir(0); }}>
              {desde ? `Volver a los ${POR_FILA} primeros` : resto === 1 ? 'Ver 1 funnel más' : `Ver ${resto} funnels más`}
            </button>
          )}

          <Flujo key={f.url} f={f} carga={carga} abierto={abierto} onMas={verMas} onReintentar={() => void traer(f.url)} />

          {abierto && (
            <div className="mp__todos" ref={todos}>
              {carga.error ? <div className="mp__nota" role="alert"><p>{carga.error}</p><button type="button" className="btn btn--ghost btn--sm" onClick={() => void traer(f.url)}>Probar de nuevo</button></div>
                : !carga.ads ? <div className="mp__nota is-cargando" aria-busy="true"><span className="bs__spinner" aria-hidden="true" /><p>Buscando los anuncios de este funnel…</p></div>
                  : (
                    <>
                      <h4>{f.ads != null && f.ads > carga.ads.length ? `Los ${carga.ads.length} que mejor rinden, de ${nf.format(f.ads)}` : 'Los anuncios de este funnel'}{f.share != null && <small> · el funnel es el {pct(f.share)} de la marca</small>}</h4>
                      {carga.ads.length ? <div className="ex__grid">{carga.ads.map((a) => <AdCard key={a.id} ad={a} />)}</div> : <p className="muted">GetHookd no trae anuncios activos de esta página ahora.</p>}
                    </>
                  )}
            </div>
          )}
        </>
      ) : <div className="card ex__empty mp__sinfunnels"><p>Esta marca no tiene anuncios activos con página de destino.</p></div>}

      <Como o={r.overview} />
    </div>
  );
}
