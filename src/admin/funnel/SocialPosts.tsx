import { useEffect, useMemo, useRef, useState } from 'react';
import { Pill } from '../ui';
import type { ContentPiece } from '../../funnels/api';
import { interactions, postKind, postTitle, type SocialAccount, type SocialPost } from '../../funnels/social';
import { shortDate } from './PipelineView';
import { ago, Avatar, clock, inRange, n0, netLabel, rangeStart, show, small } from './social-formato';
import { Avion, Corazon, Cuadricula, Fotos, Globo, Marcador, Renglones, ReproducirLinea } from './social-iconos';
import { Selector } from '@/admin/campos/Selector';

type Sort = 'published' | 'views' | 'interactions' | 'comments' | 'saves' | 'shares';
const SORTS: [Sort, string][] = [['published', 'Más nuevas'], ['views', 'Más vistas'], ['interactions', 'Más interacciones'], ['comments', 'Más comentadas'], ['saves', 'Más guardadas'], ['shares', 'Más compartidas']];
const PAGE = 24;
const value = (p: SocialPost, s: Sort) => (s === 'published' ? Date.parse(p.published_at ?? '') || 0 : s === 'interactions' ? interactions(p) : p[s]);

/** Las publicaciones como se ven en su red, o en lista para comparar números. */
export default function Posts({ posts, accounts, days, pieces, onOpen }: { posts: SocialPost[]; accounts: SocialAccount[]; days: number; pieces: ContentPiece[]; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const [asList, setAsList] = useState(false);
  const [sort, setSort] = useState<Sort>('published');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const recent = useMemo(() => { const from = rangeStart(days); return posts.filter((p) => inRange(p, from, Infinity)); }, [posts, days]);
  const list = useMemo(() => {
    const text = q.trim().toLowerCase();
    // Sin dato va al final, no como si fuera un 0.
    return (all ? posts : recent).filter((p) => !text || p.body.toLowerCase().includes(text)).sort((a, b) => (value(b, sort) ?? -1) - (value(a, sort) ?? -1));
  }, [posts, recent, all, sort, q]);
  // Otro filtro es otra lista: se vuelve a empezar desde arriba.
  useEffect(() => setLimit(PAGE), [all, sort, q, days, accounts.length]);

  const both = new Set(accounts.map((a) => a.platform)).size > 1;
  const owner = (p: SocialPost) => accounts.find((a) => a.id === p.account_id) ?? null;
  const visible = list.slice(0, limit);
  return (
    <section>
      <div className="social__head">
        <h2 className="section-title">Publicaciones</h2>
        <div className="seg feed__scope" role="group" aria-label="Qué publicaciones">
          <button type="button" aria-pressed={!all} className={`seg__opt${all ? '' : ' is-on'}`} onClick={() => setAll(false)}>{days === 365 ? 'Último año' : `Últimos ${days} días`} <small>{recent.length}</small></button>
          <button type="button" aria-pressed={all} className={`seg__opt${all ? ' is-on' : ''}`} onClick={() => setAll(true)}>Todas <small>{posts.length}</small></button>
        </div>
        <input className="field field--search" type="search" placeholder="Buscar" aria-label="Buscar publicación" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="feed__tools">
          <Selector className="field field--select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Orden">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Selector>
          <div className="seg feed__view" role="group" aria-label="Cómo se ven">
            <button type="button" aria-pressed={!asList} aria-label="Como en la red" title="Como en la red" className={`seg__opt${asList ? '' : ' is-on'}`} onClick={() => setAsList(false)}><Cuadricula /></button>
            <button type="button" aria-pressed={asList} aria-label="En lista" title="En lista" className={`seg__opt${asList ? ' is-on' : ''}`} onClick={() => setAsList(true)}><Renglones /></button>
          </div>
        </div>
      </div>

      {!list.length && (
        <div className="feed__empty">
          <p>{q ? 'Ninguna publicación coincide.' : 'No se publicó nada en este período.'}</p>
          {!all && posts.length > 0 && <button type="button" className="btn" onClick={() => setAll(true)}>{q ? 'Buscar en todas' : 'Ver todas'}</button>}
        </div>
      )}
      {asList
        ? <Rows posts={visible} max={Math.max(1, ...list.map((p) => p.views ?? 0))} both={both} pieces={pieces} onOpen={onOpen} />
        : (
          <ul className={`feed${both ? ' feed--both' : accounts[0]?.platform === 'youtube' ? ' feed--yt' : ''}`}>
            {visible.map((p) => (
              <li key={p.id} className={p.platform === 'youtube' && postKind(p) === 'Video' ? 'feed__wide' : ''}>
                {p.platform === 'youtube' && postKind(p) === 'Video' ? <VideoCard post={p} account={owner(p)} sort={sort} onOpen={onOpen} /> : <Tile post={p} sort={sort} onOpen={onOpen} />}
              </li>
            ))}
          </ul>
        )}
      {list.length > limit && <More left={list.length - limit} onMore={() => setLimit((l) => l + PAGE)} />}
    </section>
  );
}

/** Suma la tanda siguiente al acercarse al final, como en las redes. El botón queda para el teclado. */
function More({ left, onMore }: { left: number; onMore: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    if (!ref.current || !('IntersectionObserver' in window)) return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && more.current(), { rootMargin: '500px' });
    o.observe(ref.current);
    return () => o.disconnect();
    // Al cambiar lo que falta se observa de nuevo: si el botón sigue a la vista, trae otra tanda.
  }, [left]);
  return <button ref={ref} type="button" className="btn btn--ghost posts__more" onClick={onMore}>Ver más ({left})</button>;
}

/** La portada. Si el link no abre, queda el texto de la publicación para que se sepa cuál es. */
export function Cover({ post, contain = false }: { post: SocialPost; contain?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (!post.thumbnail_url || broken) return <span className="cover cover--text"><span>{postTitle(post)}</span></span>;
  const img = (className: string) => <img className={className} src={post.thumbnail_url!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return <span className="cover">{contain && img('cover__back')}{img(contain ? 'cover__whole' : 'cover__img')}</span>;
}

const MARK = { published: ReproducirLinea, views: ReproducirLinea, interactions: Corazon, comments: Globo, saves: Marcador, shares: Avion } as const;
const NAME = { published: 'vistas', views: 'vistas', interactions: 'interacciones', comments: 'comentarios', saves: 'guardados', shares: 'compartidos' } as const;

/** Un reel, una foto o un carrusel, como en la grilla de un perfil de Instagram. También un Short. */
function Tile({ post: p, sort, onOpen }: { post: SocialPost; sort: Sort; onOpen: (id: string) => void }) {
  const kind = postKind(p);
  const Mark = MARK[sort];
  const v = sort === 'interactions' ? interactions(p) : p[sort === 'published' ? 'views' : sort];
  return (
    <button type="button" className="tile" onClick={() => onOpen(p.id)} aria-label={`${kind}${p.published_at ? ` del ${shortDate(p.published_at)}` : ''}: ${postTitle(p)}. ${v === null ? 'Sin métricas todavía' : `${n0(v)} ${NAME[sort]}`}`}>
      <Cover post={p} contain={kind === 'Carrusel' || kind === 'Post'} />
      {kind === 'Carrusel' && <Fotos className="tile__kind" />}
      <span className="tile__views"><Mark />{v === null ? 'Sin dato' : small(v)}</span>
      {(p.likes !== null || p.comments !== null) && <span className="tile__hover" aria-hidden="true"><span><Corazon />{p.likes === null ? '-' : small(p.likes)}</span><span><Globo />{p.comments === null ? '-' : small(p.comments)}</span></span>}
    </button>
  );
}

/** Un video, como en la página de un canal de YouTube. */
function VideoCard({ post: p, account, sort, onOpen }: { post: SocialPost; account: SocialAccount | null; sort: Sort; onOpen: (id: string) => void }) {
  const extra = sort === 'published' || sort === 'views' ? null : sort === 'interactions' ? interactions(p) : p[sort];
  return (
    <button type="button" className="vcard" onClick={() => onOpen(p.id)}>
      <span className="vcard__thumb"><Cover post={p} />{p.duration_s !== null && p.duration_s > 0 && <small>{clock(p.duration_s)}</small>}</span>
      {account && <Avatar account={account} className="vcard__avatar" />}
      <span className="vcard__main">
        <span className="vcard__title">{postTitle(p)}</span>
        <span className="vcard__meta">{account && <span>{account.display_name || account.username}</span>}<span>{p.views === null ? 'Vistas sin dato' : `${small(p.views)} vistas`}</span>{p.published_at && <span>{ago(p.published_at, true)}</span>}{extra !== null && <span>{small(extra)} {NAME[sort]}</span>}</span>
      </span>
    </button>
  );
}

/** La lista con los números en columnas, para comparar. */
function Rows({ posts, max, both, pieces, onOpen }: { posts: SocialPost[]; max: number; both: boolean; pieces: ContentPiece[]; onOpen: (id: string) => void }) {
  return (
    <ul className="posts">
      {posts.map((p) => (
        <li key={p.id}>
          <button type="button" className="post glass" onClick={() => onOpen(p.id)}>
            <span className={`post__thumb post__thumb--${p.platform}`}><Cover post={p} />{p.duration_s !== null && p.duration_s > 0 && <small>{clock(p.duration_s)}</small>}</span>
            <span className="post__main">
              <span className="post__meta">{both && `${netLabel(p.platform)} · `}{postKind(p)}{p.published_at && ` · ${shortDate(p.published_at)}`}{pieces.some((x) => x.id === p.piece_id) && <Pill tone="accent">En el pipeline</Pill>}</span>
              <span className="post__title">{postTitle(p)}</span>
              <span className="post__bar" aria-hidden="true"><i style={{ width: `${((p.views ?? 0) / max) * 100}%` }} /></span>
            </span>
            <span className="post__nums">
              {p.sync_status === 'pending' && p.views === null ? <span className="post__wait">Esperando métricas</span> : <>
                <span><b>{show(p.views)}</b>vistas</span>
                <span><b>{show(p.likes)}</b>me gusta</span>
                <span><b>{show(p.comments)}</b>coment.</span>
                {p.platform === 'instagram' && <span><b>{show(p.saves)}</b>guard.</span>}
                {p.platform === 'instagram' && <span className="post__wide"><b>{show(p.shares)}</b>compart.</span>}
              </>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
