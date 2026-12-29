import { useEffect, useRef, useState } from 'react';
import { fetchPostComments, type PostComment, type SocialAccount, type SocialPost } from '../../funnels/social';
import { ago, Avatar, netLabel, small } from './social-formato';
import { Corazon, Flecha, Pulgar } from './social-iconos';

/** Los comentarios de una publicación, leídos en vivo. Solo lectura: desde acá no se responde, oculta ni borra. */
export default function SocialComments({ post, account }: { post: SocialPost; account: SocialAccount | null }) {
  const [list, setList] = useState<PostComment[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const load = async (from: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const page = await fetchPostComments(post.id, from ? { cursor: from } : {});
      if (!alive.current) return;
      setList((l) => (from ? merge(l ?? [], page.comentarios) : page.comentarios));
      setCursor(page.cursor);
    } catch (e) { if (alive.current) setError((e as Error).message); } finally { if (alive.current) setBusy(false); }
  };
  useEffect(() => { alive.current = true; void load(null); return () => { alive.current = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [post.id]);

  const net = netLabel(post.platform);
  return (
    <section className={`pdet__block pcom pcom--${post.platform}`} aria-busy={busy}>
      <h3 className="pdet__h">{post.platform === 'youtube' && post.comments !== null ? `${small(post.comments)} ${post.comments === 1 ? 'comentario' : 'comentarios'}` : 'Comentarios'}{post.platform === 'instagram' && post.comments !== null && <small>{small(post.comments)}</small>}</h3>
      {!list && !error && <ul className="pcom__list" aria-label="Cargando comentarios">{[0, 1, 2].map((i) => <li key={i} className="pcom__ghost"><i /><span><i /><i /></span></li>)}</ul>}
      {list?.length === 0 && !error && <p className="pdet__none">{post.comments ? `${net} dice que hay ${small(post.comments)}, pero no los entregó. Pueden estar ocultos o borrados.` : 'Todavía no hay comentarios.'}</p>}
      {list && list.length > 0 && <ul className="pcom__list">{list.map((c) => <Comment key={c.id} c={c} post={post} account={account} />)}</ul>}
      {error && <p className="social__warn" role="alert">{error} <button type="button" className="link link--btn" onClick={() => void load(list ? cursor : null)}>Reintentar</button></p>}
      {cursor && !error && <button type="button" className="btn btn--ghost pcom__more" disabled={busy} onClick={() => void load(cursor)}>{busy ? 'Cargando…' : 'Ver más comentarios'}</button>}
    </section>
  );
}

const merge = (a: PostComment[], b: PostComment[]) => { const seen = new Set(a.map((c) => c.id)); return [...a, ...b.filter((c) => !seen.has(c.id))]; };

function Comment({ c, post, account, reply = false }: { c: PostComment; post: SocialPost; account: SocialAccount | null; reply?: boolean }) {
  const [open, setOpen] = useState(false);
  const [replies, setReplies] = useState(c.respuestas);
  const [rest, setRest] = useState<string | null | undefined>(c.hay_mas ? null : undefined);   // undefined: están todas
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yt = post.platform === 'youtube';
  const own = c.propio || (!!account && c.autor.toLowerCase() === account.username.toLowerCase());
  const more = async () => {
    setBusy(true);
    setError(null);
    try {
      const page = await fetchPostComments(post.id, { padre: c.id, cursor: rest });
      setReplies((l) => merge(l, page.comentarios));
      setRest(page.cursor ?? undefined);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const count = Math.max(c.total_respuestas ?? 0, replies.length);
  const author = c.autor || 'Usuario de ' + netLabel(post.platform);
  return (
    <li className={reply ? 'is-reply' : ''}>
      <Avatar account={{ username: author, picture_url: own ? account?.picture_url ?? c.foto : c.foto }} />
      <div className="pcom__body">
        {yt && <p className="pcom__top"><strong className={own ? 'is-own' : ''}>{c.autor ? `@${c.autor}` : author}</strong><small>{ago(c.fecha, true)}</small></p>}
        <p className="pcom__text">{!yt && <><strong>{author}</strong>{own && <em>Autor</em>} </>}{c.texto}</p>
        {c.imagen && <img className="pcom__img" src={c.imagen} alt="Imagen del comentario" loading="lazy" referrerPolicy="no-referrer" />}
        <p className="pcom__meta">
          {!yt && c.fecha && <span>{ago(c.fecha)}</span>}
          {c.me_gusta !== null && c.me_gusta > 0 && (yt ? <span><Pulgar />{small(c.me_gusta)}</span> : <span><Corazon />{small(c.me_gusta)}</span>)}
          {c.oculto && <span>Oculto</span>}
        </p>
        {count > 0 && <button type="button" className="pcom__replies" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Flecha />{open ? 'Ocultar respuestas' : `Ver ${small(count)} ${count === 1 ? 'respuesta' : 'respuestas'}`}</button>}
        {open && (
          <>
            <ul className="pcom__list">{replies.map((r) => <Comment key={r.id} c={r} post={post} account={account} reply />)}</ul>
            {/* YouTube no deja pedir el resto de las respuestas de un comentario. */}
            {rest !== undefined && (yt ? <p className="pdet__none">El resto de las respuestas se ve en YouTube.</p> : <button type="button" className="pcom__replies" disabled={busy} onClick={() => void more()}>{busy ? 'Cargando…' : 'Ver más respuestas'}</button>)}
            {error && <p className="social__warn" role="alert">{error}</p>}
          </>
        )}
      </div>
    </li>
  );
}
