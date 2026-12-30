import { useEffect, useState, type ReactNode } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Check, Copy, Trash } from '../../components/Icons';
import { Field, Modal, Pill } from '../ui';
import { savePiece, type ContentPiece, type PieceInput } from '../../funnels/api';
import { movePiece } from '../../funnels/pipeline';
import type { SocialPost } from '../../funnels/social';
import { FOLLOW, blocked, emptyTrial, isReplica, replicasOf, resolveTrial, retryReply, saveTrial, scheduleTrial, trialState, trialUrls, uploadNow, uploadTrialVideo, when, type Trial, type TrialData, type TrialTexts } from '../../funnels/trials';
import { Auto, httpsOrNull, toLocal } from './PipelineSheet';
import { Seg } from './PipelineView';
import { PostNumbers } from './SocialPost';
import { Fecha } from '@/admin/campos/Fecha';

/** La ficha de un trial reel: el video como se va a ver, todo lo que lleva y la subida a Instagram. */
export default function TrialSheet({ piece, pieces, data, post, onOpen, onClose, onChanged, onFull, onDelete }: {
  piece: ContentPiece;
  pieces: ContentPiece[];
  onOpen: (id: string) => void;
  data: TrialData;
  post: SocialPost | null;
  onClose: () => void;
  onChanged: () => void;
  onFull: () => void;
  onDelete: () => void;
}) {
  const t = data.trials.get(piece.id) ?? emptyTrial(piece.id);
  const s = trialState(piece, t, data.config);
  const sent = ['subiendo', 'subida', 'revisar'].includes(t.subida) || s.kind === 'subida';
  const paths = [t.video_path, t.portada_path].filter((p): p is string => !!p);
  const urls = useAsync(() => trialUrls(paths), [paths.join('|')]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); onChanged(); }
  };
  const setPiece = async (v: Partial<PieceInput>) => { await savePiece(piece.id, v); onChanged(); };
  const set = async (v: Parameters<typeof saveTrial>[1]) => { await saveTrial(piece.id, v); onChanged(); };
  // Mientras sube, la ficha se refresca sola.
  useEffect(() => {
    if (t.subida !== 'subiendo') return;
    const id = window.setInterval(onChanged, 15_000);
    return () => window.clearInterval(id);
  }, [t.subida]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal title="Trial reel" onClose={onClose} wide locked={busy === 'subir'}>
      <div className="tsheet">
        <div className="tsheet__side">
          <Player trial={t} src={t.video_path ? urls.data?.[t.video_path] : undefined} poster={t.portada_path ? urls.data?.[t.portada_path] : undefined} />
          {!sent && (
            <label className="btn btn--ghost tsheet__file">
              {busy === 'video' ? 'Subiendo el video…' : t.video_path ? 'Cambiar el video' : 'Elegir el video'}
              <input type="file" accept="video/mp4" disabled={busy !== null} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act('video', () => uploadTrialVideo(piece.id, f)); }} />
            </label>
          )}
          {t.video_info.duracion_s && <p className="muted psheet__note tsheet__info">{Math.floor(t.video_info.duracion_s / 60)}:{String(Math.round(t.video_info.duracion_s % 60)).padStart(2, '0')}{t.video_info.bytes ? ` · ${Math.round(t.video_info.bytes / 1048576)} MB` : ''}</p>}
        </div>

        <div className="tsheet__main">
          <Salida piece={piece} t={t} s={s} busy={busy} act={act} hours={isReplica(t) ? data.config.horas_replicas : data.config.horas} />
          {error && <p className="state--error" role="alert">{error}</p>}

          <Family t={t} pieces={pieces} data={data} onOpen={onOpen} />

          {post && <Block title="Métricas"><PostNumbers post={post} /></Block>}

          <Block title="Publicación">
            <div className="aform">
              <Auto label="Nombre en el pipeline" value={piece.title} onSave={async (v) => { if (!v.trim()) throw new Error('No puede quedar vacío.'); await setPiece({ title: v.trim() }); }} />
              {sent ? <div className="afield--full"><span className="afield__label">Descripción</span><p className="tsheet__text">{t.descripcion}</p></div>
                : <Auto label="Descripción" rows={5} max={2200} value={t.descripcion} onSave={(v) => set({ descripcion: v.trim() })} placeholder={'Comentame "PALABRA" y te mando…'} />}
            </div>
          </Block>

          <Block title="Respuesta al comentario" pill={<ReplyPill t={t} />}>
            <Reply piece={piece} t={t} set={set} setPiece={setPiece} act={act} busy={busy} />
          </Block>

          <Block title="Criterio" pill={t.criterio ? <Pill tone={t.criterio.paso ? 'ok' : 'warn'}>{t.criterio.paso ? 'Pasó' : 'No pasó'}</Pill> : <Pill tone="muted">Sin revisar</Pill>}>
            {t.criterio ? (
              <>
                {t.criterio.resumen && <p className="tsheet__sum">{t.criterio.resumen}</p>}
                <ul className="tcheck">{(t.criterio.puntos ?? []).map((p, i) => (
                  <li key={i} className={p.paso ? 'is-ok' : 'is-no'}><i aria-hidden="true">{p.paso ? <Check width={13} height={13} /> : '✕'}</i><span><span className="sr-only">{p.paso ? 'Pasó: ' : 'No pasó: '}</span>{p.punto}{p.nota && <small>{p.nota}</small>}</span></li>
                ))}</ul>
              </>
            ) : <p className="muted psheet__note">Lo revisa el proceso de cada mañana. Sin eso no sale solo, pero lo podés programar vos.</p>}
          </Block>

          {t.guion && <details className="tsheet__guion"><summary>Guion</summary><p className="psheet__script">{t.guion}</p></details>}
        </div>
      </div>
      <footer className="psheet__foot">
        <button type="button" className="btn btn--danger psheet__del" disabled={busy !== null || t.subida === 'subiendo'} onClick={onDelete} aria-label="Eliminar" title="Eliminar"><Trash width={16} height={16} /><span>Eliminar</span></button>
        <button type="button" className="link link--btn psheet__full" onClick={onFull}>Dolor, subavatar y lecturas</button>
      </footer>
    </Modal>
  );
}

const Block = ({ title, pill, children }: { title: string; pill?: ReactNode; children: ReactNode }) => (
  <section className="tblock"><header><h3>{title}</h3>{pill}</header>{children}</section>
);

/** De qué ganador es réplica, o qué réplicas se hicieron de este. */
function Family({ t, pieces, data, onOpen }: { t: Trial; pieces: ContentPiece[]; data: TrialData; onOpen: (id: string) => void }) {
  const title = (id: string | null) => pieces.find((p) => p.id === id)?.title;
  const kids = replicasOf(t.piece_id, data).filter((k) => title(k.piece_id));
  if (isReplica(t)) {
    const from = title(t.replica_de);
    return (
      <Block title="Réplica de un ganador" pill={t.angulo ? <Pill tone="accent">{t.angulo}</Pill> : undefined}>
        {from ? <button type="button" className="tfam" onClick={() => onOpen(t.replica_de!)}><span><small>El original</small>{from}</span><i aria-hidden="true">→</i></button>
          : <p className="muted psheet__note">El original ya no está en el pipeline.</p>}
      </Block>
    );
  }
  if (!kids.length) return null;
  return (
    <Block title="Ganó y se replicó" pill={<Pill tone="ok">{kids.length === 1 ? '1 réplica' : `${kids.length} réplicas`}</Pill>}>
      <div className="tfam__list">{kids.map((k) => <button key={k.piece_id} type="button" className="tfam" onClick={() => onOpen(k.piece_id)}><span>{k.angulo && <small>{k.angulo}</small>}{title(k.piece_id)}</span><i aria-hidden="true">→</i></button>)}</div>
    </Block>
  );
}

/** El video, con la descripción encima como la muestra Instagram. */
function Player({ trial, src, poster }: { trial: Trial; src?: string; poster?: string }) {
  return (
    <div className="tphone">
      {src ? <video src={src} poster={poster} controls playsInline preload="metadata" /> : <span className="tphone__empty">{trial.video_path ? 'Cargando el video…' : 'Sin video todavía'}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- Salida

function Salida({ piece, t, s, busy, act, hours }: { piece: ContentPiece; t: Trial; s: ReturnType<typeof trialState>; busy: string | null; act: (what: string, fn: () => Promise<unknown>) => Promise<void>; hours: string[] }) {
  /** La hora cargada si todavía sirve; si no, la próxima de las de siempre. */
  const suggest = () => {
    if (piece.publish_at && Date.parse(piece.publish_at) > Date.now()) return toLocal(piece.publish_at);
    const d = new Date();
    for (let n = 0; n < 2; n++) for (const h of [...hours].sort()) {
      const x = new Date(d); x.setDate(d.getDate() + n); x.setHours(Number(h.slice(0, 2)), Number(h.slice(3, 5)), 0, 0);
      if (x.getTime() > Date.now() + 10 * 60_000) return toLocal(x.toISOString());
    }
    return toLocal(new Date(Date.now() + 3_600_000).toISOString());
  };
  const [at, setAt] = useState(suggest);
  useEffect(() => setAt(suggest()), [piece.publish_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const [asking, setAsking] = useState(false);
  const [url, setUrl] = useState('');
  const why = blocked(t);
  const queued = s.kind === 'cola';
  const iso = at ? new Date(at).toISOString() : null;
  const editable = t.subida === 'pendiente' || t.subida === 'fallo';
  const changed = !queued || (iso !== null && piece.publish_at !== null && Math.abs(Date.parse(iso) - Date.parse(piece.publish_at)) > 59_000);

  return (
    <section className={`tout tout--${s.kind}`}>
      <div className="tout__state" aria-live="polite"><Pill tone={s.tone}>{s.label}</Pill><p>{s.detail}</p></div>

      {s.kind === 'subida' && piece.url && <a className="btn tout__go" href={piece.url} target="_blank" rel="noopener noreferrer">Ver en Instagram</a>}

      {s.kind === 'revisar' && (
        <div className="tout__fix">
          <Field label="Si salió, pegá su link" full><input className="field" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.instagram.com/reel/…" /></Field>
          <button type="button" className="btn btn--primary" disabled={busy !== null || !/^https:\/\//.test(url)} onClick={() => void act('resolver', () => resolveTrial(piece.id, true, url))}>Sí, salió</button>
          <button type="button" className="btn btn--ghost" disabled={busy !== null} onClick={() => void act('resolver', () => resolveTrial(piece.id, false))}>No salió</button>
        </div>
      )}

      {editable && s.kind !== 'subida' && !asking && (
        <>
          <div className="tout__plan">
            <Fecha className="field" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Cuándo sale" />
            <button type="button" className="btn btn--primary" disabled={busy !== null || !!why || !iso || !changed} onClick={() => void act('programar', () => scheduleTrial(piece.id, iso))}>
              {busy === 'programar' ? 'Guardando…' : queued ? 'Cambiar la hora' : 'Programar'}
            </button>
          </div>
          <div className="tout__more">
            <button type="button" className="btn btn--ghost" disabled={busy !== null || !!why} onClick={() => setAsking(true)}>Subir ahora</button>
            {piece.status === 'programado' && <button type="button" className="btn btn--ghost" disabled={busy !== null} onClick={() => void act('sacar', () => movePiece(piece.id, 'edicion'))}>Que no salga</button>}
          </div>
          {why ? <p className="muted psheet__note">{why}</p>
            : iso && changed && <p className="muted psheet__note">Va a salir {when(iso)} como trial reel{t.criterio?.paso === false ? ', aunque no pasó el criterio' : ''}.</p>}
        </>
      )}

      {asking && (
        <div className="tout__ask" role="alertdialog" aria-label="Confirmar la subida">
          <p>Se publica ahora en Instagram como trial reel: lo ve gente que no sigue la cuenta. {t.respuesta === 'manychat' && t.respuesta_estado === 'falta' ? 'La respuesta de ManyChat todavía no está lista.' : ''}</p>
          <div className="tout__more">
            <button type="button" className="btn btn--primary" disabled={busy !== null} onClick={() => void act('subir', async () => { const r = await uploadNow(piece.id); setAsking(false); if (r.subida === 'fallo') throw new Error(r.error ?? 'No se subió.'); })}>{busy === 'subir' ? 'Subiendo…' : 'Sí, subir ahora'}</button>
            <button type="button" className="btn btn--ghost" disabled={busy !== null} onClick={() => setAsking(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Respuesta y lead magnet

function ReplyPill({ t }: { t: Trial }) {
  if (t.respuesta === 'ninguna') return <Pill tone="muted">Sin respuesta</Pill>;
  if (t.respuesta_estado === 'activa') return <Pill tone="ok">Activa</Pill>;
  if (t.respuesta_estado === 'fallo') return <Pill tone="bad">No se activó</Pill>;
  if (t.respuesta === 'zernio') return <Pill tone="accent">Se activa al subir</Pill>;
  return t.respuesta_estado === 'lista' ? <Pill tone="accent">Lista</Pill> : <Pill tone="warn">Falta armarla</Pill>;
}

const HINT = {
  zernio: 'La arma Zernio sola, atada a este reel, apenas sale.',
  manychat: 'Se arma antes en ManyChat y se prende apenas sale, para que escuche solo este reel. Sin marcarla como armada, el reel no sale solo.',
  ninguna: 'Nadie contesta los comentarios de este reel.',
};

function Reply({ piece, t, set, setPiece, act, busy }: { piece: ContentPiece; t: Trial; set: (v: Parameters<typeof saveTrial>[1]) => Promise<void>; setPiece: (v: Partial<PieceInput>) => Promise<void>; act: (what: string, fn: () => Promise<unknown>) => Promise<void>; busy: string | null }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const live = t.respuesta === 'zernio' && t.respuesta_estado === 'activa';
  const text = (k: keyof TrialTexts) => async (v: string) => set({ textos: { [k]: v.trim() } });
  const word = piece.keyword || 'PALABRA';
  const asks = !!t.textos.seguir?.trim();
  const next = t.respuesta === 'zernio' ? 'Cuando contesta' : 'Cuando toca el botón';
  return (
    <div className="aform">
      <Auto label="Palabra" full={false} value={piece.keyword ?? ''} onSave={(v) => setPiece({ keyword: v.trim().toUpperCase() || null })} placeholder="CREATIVOS" />
      <div className="afield">
        <span className="afield__label">Quién contesta</span>
        <Seg value={t.respuesta} options={[['zernio', 'Zernio'], ['manychat', 'ManyChat'], ['ninguna', 'Nadie']]} onChange={(respuesta) => { if (!live && respuesta !== t.respuesta) void act('respuesta', () => saveTrial(piece.id, { respuesta, respuesta_estado: respuesta === 'zernio' ? 'lista' : 'falta', ...(respuesta !== 'ninguna' && t.textos.seguir === undefined ? { textos: FOLLOW } : {}) })); }} label="Quién contesta" />
      </div>
      <p className="muted psheet__note afield--full">{HINT[t.respuesta]}</p>
      {t.respuesta_error && <p className="state--error afield--full" role="alert">{t.respuesta_error} {t.respuesta === 'zernio' && t.subida === 'subida' && <button type="button" className="link link--btn" disabled={busy !== null} onClick={() => void act('respuesta', () => retryReply(piece.id))}>Probar de nuevo</button>}</p>}
      {t.respuesta === 'manychat' && t.respuesta_estado !== 'activa' && (
        <label className="check afield--full"><input type="checkbox" checked={t.respuesta_estado === 'lista'} disabled={busy !== null} onChange={(e) => void act('respuesta', () => saveTrial(piece.id, { respuesta_estado: e.target.checked ? 'lista' : 'falta' }))} /> Ya está armada en ManyChat</label>
      )}

      {t.respuesta !== 'ninguna' && (
        <>
          <label className="check afield--full"><input type="checkbox" checked={asks} disabled={busy !== null || live} onChange={(e) => void act('respuesta', () => saveTrial(piece.id, { textos: e.target.checked ? FOLLOW : { seguir: '' } }))} /> Pedir que siga la cuenta antes de mandar el link</label>
          <Auto label="Lead magnet" value={t.lead_nombre} onSave={(v) => set({ lead_nombre: v.trim() })} placeholder="Playbook de…" />
          <div className="afield--full tlead">
            <Auto label="Link que reciben" type="url" value={t.lead_url ?? ''} onSave={async (v) => set({ lead_url: httpsOrNull(v) })} placeholder="https://" />
            {t.lead_url && (
              <div className="tlead__go">
                <a className="btn btn--ghost btn--sm" href={t.lead_url} target="_blank" rel="noopener noreferrer">Abrir</a>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void navigator.clipboard.writeText(t.lead_url!).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }).catch(() => undefined)}><Copy width={14} height={14} />{copied ? 'Copiado' : 'Copiar'}</button>
              </div>
            )}
          </div>
          <div className="afield--full tchat" aria-label="Cómo lo recibe">
            <p className="tchat__in">{word}</p>
            {t.textos.publica && <p className="tchat__pub"><small>En el comentario</small>{t.textos.publica}</p>}
            <p className="tchat__out">{t.textos.privado || <em>Falta el primer privado</em>}{t.respuesta === 'manychat' && t.textos.boton && <b>{t.textos.boton}</b>}</p>
            {asks && (
              <>
                <p className="tchat__when">{next}, si no sigue la cuenta</p>
                <p className="tchat__out">{t.textos.seguir}<b>Ver el perfil</b><b>{t.textos.boton_sigo || FOLLOW.boton_sigo}</b></p>
                <p className="tchat__when">Si toca y todavía no sigue</p>
                <p className="tchat__out">{t.textos.no_sigue || t.textos.seguir}<b>Ver el perfil</b><b>{t.textos.boton_sigo || FOLLOW.boton_sigo}</b></p>
              </>
            )}
            <p className="tchat__when">{asks ? 'Cuando ya sigue la cuenta' : next}</p>
            <p className="tchat__out">{t.textos.mensaje || <em>Falta el mensaje con el link</em>}<b>{t.textos.boton_link || 'Abrir'}</b></p>
            {t.textos.seguimiento && <><p className="tchat__when">A la media hora</p><p className="tchat__out">{t.textos.seguimiento}</p></>}
          </div>
          {!live && <button type="button" className="btn btn--ghost btn--sm tchat__edit" aria-expanded={editing} onClick={() => setEditing((x) => !x)}>{editing ? 'Listo' : 'Editar los mensajes'}</button>}
          {editing && !live && (
            <>
              <Auto label="Respuesta en el comentario" value={t.textos.publica ?? ''} onSave={text('publica')} />
              <Auto label={t.respuesta === 'zernio' ? 'Primer privado (solo texto, tiene que pedir que contesten)' : 'Primer privado'} rows={2} value={t.textos.privado ?? ''} onSave={text('privado')} />
              {t.respuesta === 'manychat' && <Auto label="Botón del primer privado" max={20} full={false} value={t.textos.boton ?? ''} onSave={text('boton')} />}
              {asks && (
                <>
                  <Auto label="Si no sigue la cuenta" rows={3} value={t.textos.seguir ?? ''} onSave={text('seguir')} />
                  <Auto label="Botón para avisar que ya sigue" max={20} full={false} value={t.textos.boton_sigo ?? ''} onSave={text('boton_sigo')} />
                  <Auto label="Si toca y todavía no sigue" rows={2} value={t.textos.no_sigue ?? ''} onSave={text('no_sigue')} />
                </>
              )}
              <Auto label="Mensaje con el link" rows={3} value={t.textos.mensaje ?? ''} onSave={text('mensaje')} />
              <Auto label="Botón del link" max={20} full={false} value={t.textos.boton_link ?? ''} onSave={text('boton_link')} />
              <Auto label="A la media hora" rows={2} value={t.textos.seguimiento ?? ''} onSave={text('seguimiento')} />
              {t.respuesta === 'manychat' && <p className="muted psheet__note afield--full">Acá quedan anotados. En ManyChat se cambian aparte.</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
