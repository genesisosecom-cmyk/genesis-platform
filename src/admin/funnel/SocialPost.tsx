import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { fmtDate, relativeTime } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Modal } from '../ui';
import type { ContentPiece } from '../../funnels/api';
import { fetchPostMedia, linkPost, postCode, postKind, postTitle, type PostMedia, type SocialAccount, type SocialPost } from '../../funnels/social';
import SocialComments from './SocialComments';
import { Cover } from './SocialPosts';
import YouTubePlayer from './YouTubePlayer';
import { ago, Avatar, clock, n0, netLabel, pct, secs, show, small } from './social-formato';
import { Avion, Corazon, Flecha, Globo, Marcador, Pulgar, Reproducir, SinSonido, Sonido } from './social-iconos';
import { Selector } from '@/admin/campos/Selector';

/** Una publicación abierta: como se ve en su red, con todos sus números y sus comentarios. */
export default function PostDetail({ post, account, pieces, onClose, onChanged, onOpenPiece }: { post: SocialPost; account: SocialAccount | null; pieces: ContentPiece[]; onClose: () => void; onChanged: () => void; onOpenPiece: (id: string) => void }) {
  const kind = postKind(post);
  const parts = {
    numbers: <section className="pdet__block"><h3 className="pdet__h">Métricas</h3><PostNumbers post={post} /></section>,
    comments: <SocialComments post={post} account={account} />,
    piece: <PieceLink post={post} pieces={pieces} onChanged={onChanged} onOpenPiece={onOpenPiece} />,
  };
  return (
    <Modal title={`${kind === 'Post' ? 'Publicación' : kind}${account ? ` de @${account.username}` : ''}`} onClose={onClose} wide>
      {post.platform === 'youtube' ? <Watch post={post} account={account} {...parts} /> : <Insta post={post} account={account} {...parts} />}
    </Modal>
  );
}

type Parts = { post: SocialPost; account: SocialAccount | null; numbers: ReactNode; comments: ReactNode; piece: ReactNode };

// ---------------------------------------------------------------- Instagram

function Insta({ post, account, numbers, comments, piece }: Parts) {
  const reel = postKind(post) === 'Reel';
  const media = useAsync(() => fetchPostMedia(post.id), [post.id]);
  const items = media.data ?? [];
  const video = items.find((m) => m.video);
  const name = account?.username ?? 'instagram';
  return (
    <div className={`pdet pdet--ig${reel ? ' pdet--reel' : ''}`}>
      <div className="pdet__stage">
        {reel
          ? <Reel post={post} media={video ?? null} loading={media.loading} />
          : items.length > 1 ? <Carousel items={items} /> : <div className="pcar__one">{items[0]?.imagen ? <img src={items[0].imagen} alt="" referrerPolicy="no-referrer" /> : <Cover post={post} contain />}</div>}
        {reel && (
          <div className="reel__over" aria-hidden="true">
            <div className="reel__side">
              <span><Corazon />{post.likes === null ? '' : small(post.likes)}</span>
              <span><Globo />{post.comments === null ? '' : small(post.comments)}</span>
              <span><Avion />{post.shares === null ? '' : small(post.shares)}</span>
              <span><Marcador />{post.saves === null ? '' : small(post.saves)}</span>
            </div>
            <div className="reel__who"><span>{account && <Avatar account={account} />}<strong>{name}</strong></span><p>{postTitle(post)}</p></div>
          </div>
        )}
      </div>
      <div className="pdet__side">
        <header className="pdet__who">
          {account && <Avatar account={account} />}
          <span><strong>{name}</strong><small>{post.published_at ? fmtDate(post.published_at) : 'Sin fecha'}</small></span>
          {post.url && <a className="btn btn--ghost" href={post.url} target="_blank" rel="noopener noreferrer">Ver en Instagram</a>}
        </header>
        {!reel && !media.loading && items.length < 2 && postKind(post) === 'Carrusel' && <p className="social__warn">Instagram no entregó el resto de las fotos. Se ven completas con el botón Ver en Instagram.</p>}
        {post.body && <Caption text={post.body} />}
        <div className="pdet__acts">
          <Act icon={<Corazon />} v={post.likes} label="me gusta" />
          <Act icon={<Globo />} v={post.comments} label="comentarios" />
          <Act icon={<Avion />} v={post.shares} label="compartidos" />
          <Act icon={<Marcador />} v={post.saves} label="guardados" />
        </div>
        {numbers}
        {comments}
        {piece}
      </div>
    </div>
  );
}

const Act = ({ icon, v, label }: { icon: ReactNode; v: number | null; label: string }) => <span aria-label={`${v === null ? 'Sin dato de' : n0(v)} ${label}`}>{icon}{v === null ? 'Sin dato' : small(v)}</span>;

/** El reel: se toca para reproducir y pausar, con la barra abajo y el sonido arriba. */
function Reel({ post, media, loading }: { post: SocialPost; media: PostMedia | null; loading: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(post.duration_s ?? 0);
  const [broken, setBroken] = useState(false);
  const code = postCode(post);
  const toggle = () => { const v = ref.current; if (!v) return; if (v.paused) void v.play().catch(() => setPlaying(false)); else v.pause(); };

  // Sin el archivo (música con derechos, o un link que no abre), queda el reproductor oficial de Instagram.
  if (!loading && (!media?.video || broken)) {
    return code
      ? <iframe className="reel__embed" src={`https://www.instagram.com/reel/${encodeURIComponent(code)}/embed/`} title={postTitle(post)} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      : <Cover post={post} />;
  }
  return (
    <div className={`reel${playing ? ' is-playing' : ''}`}>
      <Cover post={post} />
      {media?.video && (
        <video ref={ref} src={media.video} poster={media.imagen ?? undefined} playsInline loop muted={muted} preload="metadata"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setBroken(true)}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} />
      )}
      <button type="button" className="reel__tap" onClick={toggle} disabled={!media?.video} aria-label={playing ? 'Pausar' : 'Reproducir'}>{loading ? <i className="reel__wait" /> : !playing && <span><Reproducir /></span>}</button>
      {media?.video && <button type="button" className="reel__sound" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Activar el sonido' : 'Silenciar'}>{muted ? <SinSonido /> : <Sonido />}</button>}
      {media?.video && length > 0 && <input className="reel__bar" type="range" min={0} max={length} step={0.1} value={Math.min(at, length)} style={{ '--at': `${(at / length) * 100}%` } as React.CSSProperties} aria-label="Momento del video" aria-valuetext={`${clock(Math.floor(at))} de ${clock(Math.round(length))}`} onChange={(e) => { const t = Number(e.target.value); setAt(t); if (ref.current) ref.current.currentTime = t; }} />}
    </div>
  );
}

/** Las fotos y videos de un carrusel: se deslizan con el dedo, o con las flechas. */
function Carousel({ items }: { items: PostMedia[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const go = (n: number) => ref.current?.scrollTo({ left: n * ref.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return (
    <div className="pcar">
      <div ref={ref} className="pcar__track" tabIndex={0} role="group" aria-label={`Carrusel de ${items.length}`} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(at + (e.key === 'ArrowRight' ? 1 : -1)); } }}>
        {items.map((m, i) => <div key={i} className="pcar__item">{m.video ? <video src={m.video} poster={m.imagen ?? undefined} controls playsInline preload="none" /> : <img src={m.imagen!} alt={`Foto ${i + 1} de ${items.length}`} loading={i > 1 ? 'lazy' : undefined} referrerPolicy="no-referrer" />}</div>)}
      </div>
      <span className="pcar__count" aria-hidden="true">{at + 1}/{items.length}</span>
      {at > 0 && <button type="button" className="pcar__go pcar__go--prev" onClick={() => go(at - 1)} aria-label="Anterior"><Flecha /></button>}
      {at < items.length - 1 && <button type="button" className="pcar__go" onClick={() => go(at + 1)} aria-label="Siguiente"><Flecha /></button>}
      <span className="pcar__dots" aria-hidden="true">{items.map((_, i) => <i key={i} className={i === at ? 'is-on' : ''} />)}</span>
    </div>
  );
}

// ---------------------------------------------------------------- YouTube

function Watch({ post, account, numbers, comments, piece }: Parts) {
  const code = postCode(post);
  const title = postTitle(post);
  const description = post.body.slice(post.body.indexOf(title) + title.length).trim();
  const short = postKind(post) === 'Short';
  return (
    <div className={`pdet pdet--yt${short ? ' pdet--short' : ''}`}>
      <div className="pdet__main">
        <div className="pdet__player">{code ? <YouTubePlayer code={code} title={title} /> : <Cover post={post} />}</div>
        <h3 className="pdet__title">{title}</h3>
        <div className="pdet__row">
          <span className="pdet__who">{account && <Avatar account={account} />}<span><strong>{account?.display_name || account?.username || 'Canal'}</strong><small>{account?.followers != null ? `${small(account.followers)} suscriptores` : 'YouTube'}</small></span></span>
          <span className="pdet__chips"><span className="pdet__chip"><Pulgar />{post.likes === null ? 'Sin dato' : small(post.likes)}</span>{post.url && <a className="btn btn--ghost" href={post.url} target="_blank" rel="noopener noreferrer">Ver en YouTube</a>}</span>
        </div>
        <div className="pdet__desc"><strong>{post.views === null ? 'Vistas sin dato' : `${n0(post.views)} vistas`}{post.published_at && ` · ${ago(post.published_at, true)} · ${fmtDate(post.published_at)}`}</strong>{description && <Caption text={description} />}</div>
      </div>
      <div className="pdet__aside">{numbers}{piece}</div>
      <div className="pdet__talk">{comments}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Piezas comunes

/** El texto completo, cortado con «más» como en las redes. */
function Caption({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => { const e = ref.current; if (e && !open) setLong(e.scrollHeight > e.clientHeight + 2); }, [text, open]);
  return (
    <div className="pcap">
      <p ref={ref} id={id} className={open ? '' : 'is-cut'}>{text}</p>
      {(long || open) && <button type="button" className="pcap__more" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>{open ? 'Mostrar menos' : 'más'}</button>}
    </div>
  );
}

/** Todas las métricas de una publicación, con lo que la red no informa dicho como tal. */
export function PostNumbers({ post: p }: { post: SocialPost }) {
  const ig = p.platform === 'instagram';
  const video = !ig || postKind(p) === 'Reel';
  if (p.sync_status === 'pending' && p.views === null) return <p className="pdet__none">{netLabel(p.platform)} todavía no entregó las métricas de esta publicación.</p>;
  const rows: [string, ReactNode][] = [
    ['Vistas', show(p.views, n0)],
    ['Me gusta', show(p.likes, n0)],
    ['Comentarios', show(p.comments, n0)],
    ...(ig ? [['Alcance', show(p.reach, n0)], ['Compartidos', show(p.shares, n0)], ['Guardados', show(p.saves, n0)]] as [string, ReactNode][] : []),
    ['Interacción', show(p.engagement_rate, pct)],
    ...(ig && p.follows !== null ? [['Seguidores que trajo', n0(p.follows)]] as [string, ReactNode][] : []),
    ...(ig && video ? [['Tiempo promedio visto', show(p.avg_watch_ms, secs)], ['Tiempo total visto', show(p.total_watch_ms, watched)], ['Lo saltean', show(p.skip_rate, pct)]] as [string, ReactNode][] : []),
    ...(p.duration_s ? [['Duración', clock(p.duration_s)]] as [string, ReactNode][] : []),
  ];
  return (
    <>
      <dl className="pnums">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="muted psheet__note">{p.metrics_at ? `Dato de ${relativeTime(p.metrics_at).toLowerCase()}.` : 'Todavía sin métricas.'}{!ig && ' YouTube no informa alcance, guardados ni compartidos por video a Zernio.'}</p>
    </>
  );
}
const watched = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${n0(Math.round(m / 60))} h`; };

function PieceLink({ post, pieces, onChanged, onOpenPiece }: { post: SocialPost; pieces: ContentPiece[]; onChanged: () => void; onOpenPiece: (id: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const linked = pieces.find((p) => p.id === post.piece_id) ?? null;
  const formats = post.platform === 'youtube' ? ['youtube', 'flywheel', 'short'] : ['reel', 'trial_reel', 'historias', 'post'];
  const link = async (id: string | null) => { setError(null); try { await linkPost(post.id, id); onChanged(); } catch (e) { setError((e as Error).message); } };
  return (
    <section className="pdet__block">
      <h3 className="pdet__h">En el pipeline</h3>
      {linked
        ? <p className="pdet__piece">Es la pieza <button type="button" className="link link--btn" onClick={() => onOpenPiece(linked.id)}>{linked.title}</button> <button type="button" className="link link--btn" onClick={() => void link(null)}>Desunir</button></p>
        : (
          <label className="afield"><span className="afield__label">Unir con una pieza del pipeline</span>
            <Selector className="field field--select" value="" onChange={(e) => void link(e.target.value)}>
              <option value="">Elegir pieza</option>
              {pieces.filter((p) => p.status !== 'descartado' && formats.includes(p.format)).map((p) => <option key={p.id} value={p.id}>{p.title.slice(0, 80)}</option>)}
            </Selector>
          </label>
        )}
      {error && <p className="state--error" role="alert">{error}</p>}
    </section>
  );
}
