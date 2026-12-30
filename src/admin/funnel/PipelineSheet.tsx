import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Check, Trash } from '../../components/Icons';
import { fmtDateTime } from '../../lib/format';
import { Field, Modal, Pill } from '../ui';
import { fetchProduction, FORMATS, labelOf, savePiece, saveProduction, type ContentPiece, type ContentProduction, type PieceInput } from '../../funnels/api';
import {
  deleteOption, emptyPipeline, isLong, movePiece, nextStep, PREP_BASE, savePipeline, saveOption, SLOTS, stepLabel, stepOf, stepsFor, TEST_RESULT, TEST_WHAT, thumbUrls, uploadThumb,
  type AbTest, type Option, type Pipeline, type PipelineData, type Slot, type Step,
} from '../../funnels/pipeline';
import { linkPost, postKind, postTitle, type SocialPost } from '../../funnels/social';
import { Seg, shortDate } from './PipelineView';
import { PostNumbers } from './SocialPost';
import { Selector } from '@/admin/campos/Selector';
import { Fecha } from '@/admin/campos/Fecha';

export const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
export const httpsOrNull = (v: string, driveOnly = false) => {
  const t = v.trim();
  if (!t) return null;
  if (driveOnly && !/^https:\/\/(drive|docs)\.google\.com\//.test(t)) throw new Error('El link tiene que ser de Google Drive.');
  if (!/^https:\/\//.test(t)) throw new Error('El link tiene que empezar con https://');
  return t;
};

/** Campo que se guarda solo al salir. Si la base no lo acepta, avisa y deja lo escrito. */
export function Auto({ label, value, onSave, type = 'text', rows, placeholder, max, full = true }: {
  label: ReactNode; value: string; onSave: (v: string) => Promise<void>; type?: 'text' | 'url' | 'date' | 'datetime-local'; rows?: number; placeholder?: string; max?: number; full?: boolean;
}) {
  const [v, setV] = useState(value);
  const [state, setState] = useState<'idle' | 'busy' | 'ok'>('idle');
  const [error, setError] = useState<string | null>(null);
  const saved = useRef(value);
  useEffect(() => { if (value !== saved.current) { saved.current = value; setV(value); } }, [value]);
  const save = async () => {
    if (v === saved.current) return;
    setState('busy');
    setError(null);
    try {
      await onSave(v);
      saved.current = v;
      setState('ok');
    } catch (e) {
      setError((e as Error).message);
      setState('idle');
    }
  };
  const common = { className: `field${rows ? ' field--area rfield' : ''}`, value: v, placeholder, maxLength: max, onBlur: () => void save(), onChange: (e: { target: { value: string } }) => { setV(e.target.value); setState('idle'); } };
  return (
    <Field full={full} label={<span className="psheet__label">{label}<small aria-live="polite">{state === 'busy' ? 'Guardando…' : state === 'ok' ? 'Guardado' : max ? `${v.length}/${max}` : ''}</small></span>}>
      {rows ? <textarea rows={rows} {...common} /> : type === 'date' || type === 'datetime-local' ? <Fecha type={type} className="field" value={v} onChange={common.onChange} onBlur={common.onBlur} /> : <input type={type} {...common} />}
      {error && <span className="psheet__error" role="alert">{error}</span>}
    </Field>
  );
}

/** La ficha de un video: un renglón por paso, con su fecha y lo que se carga en cada uno. */
export default function PipelineSheet({ piece, data, posts, onClose, onChanged, onFull, onDelete }: {
  piece: ContentPiece;
  data: PipelineData;
  posts: SocialPost[];
  onClose: () => void;
  onChanged: () => void;
  /** Abre la ficha con dolor, palabra, lecturas y resultados. */
  onFull: () => void;
  onDelete: () => void;
}) {
  const pipe = data.pipes.get(piece.id) ?? emptyPipeline(piece.id);
  const step = stepOf(piece, pipe) ?? 'idea';
  const steps = stepsFor(piece.format);
  const at = steps.findIndex((s) => s.key === step);
  const [open, setOpen] = useState<Step | null>(step);
  useEffect(() => setOpen(step), [step]);
  const prod = useAsync(() => fetchProduction(piece.id), [piece.id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const setPiece = async (v: Partial<PieceInput>) => { await savePiece(piece.id, v); onChanged(); };
  const setPipe = async (v: Parameters<typeof savePipeline>[1]) => { await savePipeline(piece.id, v); onChanged(); };
  const setProd = async (v: Partial<Pick<ContentProduction, 'concept' | 'drive_url'>>) => { await saveProduction(piece.id, v); prod.reload(); onChanged(); };
  const go = (s: Step) => void act(() => movePiece(piece.id, s));

  const lastEntry = (s: Step) => data.logs.filter((l) => l.piece_id === piece.id && l.step === s).at(-1)?.entered_at;
  const next = nextStep(piece.format, step);
  const prev = at > 0 ? steps[at - 1].key : null;
  const fromPoppy = pipe.idea_source ?? (prod.data && (prod.data.titles.length || prod.data.script.length) ? 'poppy' : null);

  const body: Record<Step, () => ReactNode> = {
    idea: () => (
      <div className="aform">
        <div className="afield afield--full">
          <span className="afield__label">De dónde salió</span>
          <Seg value={fromPoppy} options={[['propia', 'Idea propia'], ['poppy', 'Poppy Genesis']]} onChange={(idea_source) => void act(() => savePipeline(piece.id, { idea_source }))} label="De dónde salió" />
        </div>
        <Auto label="Concepto" rows={3} value={prod.data?.concept ?? ''} onSave={(concept) => setProd({ concept })} placeholder="Qué se va a contar y por qué le sirve a quien lo mira" />
      </div>
    ),
    packaging: () => <Packaging piece={piece} options={data.options.filter((o) => o.piece_id === piece.id)} prod={prod.data ?? null} onChanged={onChanged} />,
    preproduccion: () => (
      <div className="aform">
        <Prep items={pipe.prep} onSave={(prep) => act(() => savePipeline(piece.id, { prep }))} />
        <Auto label="Link del guion" type="url" value={pipe.script_url ?? ''} onSave={async (v) => setPipe({ script_url: httpsOrNull(v) })} placeholder="https://docs.google.com/…" />
        <Auto label="Día de grabación" type="date" value={pipe.record_on ?? ''} onSave={(v) => setPipe({ record_on: v || null })} />
        {!!prod.data?.script.length && <details className="afield--full"><summary>Guion de Poppy Genesis</summary>{prod.data.script.map((s, i) => <div key={i}><p><strong>{s.titulo}</strong> <span className="muted">{s.tiempo}</span></p><p className="psheet__script">{s.guion || s.bullets.join('\n')}</p></div>)}</details>}
      </div>
    ),
    grabacion: () => (
      <div className="aform">
        <Auto label="Día de grabación" type="date" value={pipe.record_on ?? ''} onSave={(v) => setPipe({ record_on: v || null })} />
        <Auto label="Link del crudo" type="url" value={pipe.raw_url ?? ''} onSave={async (v) => setPipe({ raw_url: httpsOrNull(v) })} placeholder="https://drive.google.com/…" />
        <OpenLink href={pipe.raw_url} label="Abrir el crudo" />
      </div>
    ),
    edicion: () => (
      <div className="aform">
        <Auto label="Quién edita" full={false} value={pipe.editor} onSave={(editor) => setPipe({ editor: editor.trim() })} />
        <Auto label="Para cuándo" full={false} type="date" value={pipe.edit_due ?? ''} onSave={(v) => setPipe({ edit_due: v || null })} />
        <Auto label="Video editado en Drive" type="url" value={prod.data?.drive_url ?? ''} onSave={async (v) => setProd({ drive_url: httpsOrNull(v, true) })} placeholder="https://drive.google.com/…" />
        <OpenLink href={prod.data?.drive_url} label="Abrir el editado" />
        {step === 'edicion' && (
          <label className="check afield--full"><input type="checkbox" checked={piece.status === 'editado'} disabled={busy} onChange={(e) => void act(() => savePiece(piece.id, { status: e.target.checked ? 'editado' : 'grabado' }))} /> La edición está lista</label>
        )}
      </div>
    ),
    programado: () => (
      <div className="aform">
        <p className="muted afield--full psheet__note">{piece.publish_at ? `Sale el ${fmtDateTime(piece.publish_at)}.` : 'Todavía no tiene fecha. Se carga arriba, en "Cuándo sale".'}</p>
        {prod.data?.publication?.redes?.map((r, i) => <p key={i} className={`afield--full psheet__note${r.error ? ' text-warn' : ' muted'}`}>{r.red}{r.cuenta ? ` (${r.cuenta})` : ''}: {r.estado}{r.error ? `. ${r.error}` : ''}</p>)}
      </div>
    ),
    subido: () => <Published piece={piece} pipe={pipe} posts={posts} options={data.options.filter((o) => o.piece_id === piece.id)} onPiece={setPiece} onPipe={setPipe} onChanged={onChanged} />,
  };

  return (
    <Modal title={labelOf(FORMATS, piece.format)} onClose={onClose} wide>
      <div className="psheet">
        <div className="aform">
          <Auto label="Idea o título de trabajo" rows={2} value={piece.title} onSave={async (v) => { if (!v.trim()) throw new Error('No puede quedar vacío.'); await setPiece({ title: v.trim() }); }} />
          <Auto label="Cuándo sale" full={false} type="datetime-local" value={toLocal(piece.publish_at)} onSave={(v) => setPiece({ publish_at: v ? new Date(v).toISOString() : null })} />
          <Auto label="Responsable" full={false} value={piece.responsible_name} onSave={(v) => setPiece({ responsible_name: v.trim() })} />
        </div>

        <ol className="psteps">
          {steps.map((s, i) => {
            const state = i < at ? 'done' : i === at ? 'now' : 'next';
            const entered = lastEntry(s.key);
            const date = entered ? shortDate(entered) : null;
            const isOpen = open === s.key;
            return (
              <li key={s.key} className={`pstep pstep--${state}`}>
                <button type="button" className="pstep__head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.key)}>
                  <span className="pstep__dot" aria-hidden="true">{state === 'done' ? <Check width={13} height={13} /> : i + 1}</span>
                  <span className="pstep__name">{s.label}</span>
                  <span className="pstep__when">{state === 'next' ? '' : date ? `desde el ${date}` : state === 'now' ? 'Ahora' : 'Sin fecha'}</span>
                </button>
                {isOpen && <div className="pstep__body">{prod.loading ? <p className="muted">Cargando…</p> : body[s.key]()}</div>}
              </li>
            );
          })}
        </ol>
        {(error || prod.error) && <p className="state--error" role="alert">{error ?? prod.error}</p>}
      </div>
      <footer className="psheet__foot">
        {next && <button type="button" className="btn btn--primary psheet__go" disabled={busy} onClick={() => go(next)}>{busy ? 'Guardando…' : `Pasar a ${stepLabel(next).toLowerCase()}`}</button>}
        {prev && <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => go(prev)}>Volver un paso</button>}
        <button type="button" className="btn btn--danger psheet__del" disabled={busy} onClick={onDelete} aria-label="Eliminar" title="Eliminar"><Trash width={16} height={16} /><span>Eliminar</span></button>
        <button type="button" className="link link--btn psheet__full" onClick={onFull}>Dolor, palabra y lecturas</button>
      </footer>
    </Modal>
  );
}

const OpenLink = ({ href, label }: { href: string | null | undefined; label: string }) => (href ? <a className="link afield--full" href={href} target="_blank" rel="noopener noreferrer">{label}</a> : null);

// ---------------------------------------------------------------- Títulos y miniaturas

function Packaging({ piece, options, prod, onChanged }: { piece: ContentPiece; options: Option[]; prod: ContentProduction | null; onChanged: () => void }) {
  const get = (kind: Option['kind'], slot: Slot) => options.find((o) => o.kind === kind && o.slot === slot);
  const paths = options.map((o) => o.image_path).filter((p): p is string => !!p);
  const urls = useAsync(() => thumbUrls(paths), [paths.join('|')]);
  const [busy, setBusy] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const free = (kind: Option['kind']) => SLOTS.find((s) => { const o = get(kind, s); return !o || (!o.body.trim() && !o.image_path); });

  const setTitle = (slot: Slot) => async (v: string) => {
    const o = get('titulo', slot);
    if (!v.trim()) { if (o) await deleteOption(o); } else await saveOption(piece.id, 'titulo', slot, { body: v.trim() });
    onChanged();
  };
  const run = async (slot: Slot | null, fn: () => Promise<unknown>) => {
    setBusy(slot);
    setError(null);
    try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const used = (kind: Option['kind'], text: string) => options.some((o) => o.kind === kind && o.body.trim() === text.trim());

  return (
    <div className="pack">
      <p className="muted psheet__note">Hasta 3 de cada uno. YouTube los hace competir y se queda con el que más tiempo de reproducción logra.</p>
      <div className="pack__titles">
        {SLOTS.map((s) => <Auto key={s} label={`Título ${s}`} max={100} rows={2} value={get('titulo', s)?.body ?? ''} onSave={setTitle(s)} />)}
      </div>
      {!!prod?.titles.length && (
        <details className="pack__poppy"><summary>Títulos de Poppy Genesis ({prod.titles.length})</summary>
          <ul>{prod.titles.map((t, i) => (
            <li key={i}><span>{t.texto}</span>{used('titulo', t.texto) ? <Pill tone="ok">Elegido</Pill> : <button type="button" className="btn btn--ghost btn--sm" disabled={!free('titulo')} onClick={() => void run(null, () => saveOption(piece.id, 'titulo', free('titulo')!, { body: t.texto.slice(0, 100) }))}>Usar</button>}</li>
          ))}</ul>
        </details>
      )}
      <div className="pack__thumbs">
        {SLOTS.map((s) => {
          const o = get('miniatura', s);
          const src = o?.image_path ? urls.data?.[o.image_path] : undefined;
          return (
            <div key={s} className="pthumb">
              <label className={`pthumb__box${o?.image_path ? ' has-img' : ''}`}>
                {src ? <img src={src} alt={`Miniatura ${s}`} /> : <span>{busy === s ? 'Subiendo…' : o?.image_path ? 'Cargando…' : `Subir miniatura ${s}`}</span>}
                <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy !== null} aria-label={`${o?.image_path ? 'Cambiar' : 'Subir'} miniatura ${s}`}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(s, () => uploadThumb(piece.id, s, f, o?.image_path ?? null)); }} />
                <b aria-hidden="true">{s}</b>
              </label>
              {o?.body && <p className="pthumb__idea">{o.body}</p>}
              {o && <button type="button" className="link link--btn pthumb__del" onClick={() => void run(s, () => deleteOption(o))}>Quitar</button>}
            </div>
          );
        })}
      </div>
      {!!prod?.thumbnails.length && (
        <details className="pack__poppy"><summary>Ideas de miniatura de Poppy Genesis ({prod.thumbnails.length})</summary>
          <ul>{prod.thumbnails.map((t, i) => (
            <li key={i}><span>{t.idea}</span>{used('miniatura', t.idea) ? <Pill tone="ok">Elegida</Pill> : <button type="button" className="btn btn--ghost btn--sm" disabled={!free('miniatura')} onClick={() => void run(null, () => saveOption(piece.id, 'miniatura', free('miniatura')!, { body: t.idea }))}>Usar</button>}</li>
          ))}</ul>
        </details>
      )}
      {(error || urls.error) && <p className="state--error" role="alert">{error ?? urls.error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Preproducción

function Prep({ items, onSave }: { items: Pipeline['prep']; onSave: (v: Pipeline['prep']) => Promise<void> }) {
  const [text, setText] = useState('');
  const add = () => { if (text.trim()) { void onSave([...items, { texto: text.trim(), listo: false }]); setText(''); } };
  return (
    <div className="afield afield--full">
      <span className="afield__label">Lo que hace falta para grabar</span>
      {!items.length && <button type="button" className="btn btn--ghost prep__base" onClick={() => void onSave(PREP_BASE.map((texto) => ({ texto, listo: false })))}>Empezar con la lista de siempre</button>}
      <ul className="prep">
        {items.map((it, i) => (
          <li key={`${i}-${it.texto}`}>
            <label className="check"><input type="checkbox" checked={it.listo} onChange={() => void onSave(items.map((x, j) => (j === i ? { ...x, listo: !x.listo } : x)))} /> <span className={it.listo ? 'is-done' : undefined}>{it.texto}</span></label>
            <button type="button" className="icon-btn" aria-label={`Quitar: ${it.texto}`} onClick={() => void onSave(items.filter((_, j) => j !== i))}>✕</button>
          </li>
        ))}
      </ul>
      <div className="prep__add">
        <input className="field" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Agregar algo" aria-label="Agregar algo que hace falta" />
        <button type="button" className="btn" disabled={!text.trim()} onClick={add}>Agregar</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Subido

function Published({ piece, pipe, posts, options, onPiece, onPipe, onChanged }: {
  piece: ContentPiece; pipe: Pipeline; posts: SocialPost[]; options: Option[];
  onPiece: (v: Partial<PieceInput>) => Promise<void>; onPipe: (v: { test: AbTest | null }) => Promise<void>; onChanged: () => void;
}) {
  const post = posts.find((p) => p.piece_id === piece.id) ?? null;
  const net = isLong(piece.format) || piece.format === 'short' ? 'youtube' : 'instagram';
  const candidates = posts.filter((p) => p.platform === net && !p.piece_id).slice(0, 40);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); } };
  const choose = (id: string) => {
    const p = posts.find((x) => x.id === id);
    if (p) void run(async () => { await linkPost(p.id, piece.id); if (!piece.url && p.url) await savePiece(piece.id, { url: p.url }); });
  };
  return (
    <div className="aform">
      {post ? (
        <div className="afield--full">
          <p className="psheet__note"><strong>{postTitle(post)}</strong> <span className="muted">{postKind(post)}{post.published_at ? ` · ${shortDate(post.published_at)}` : ''}</span></p>
          <PostNumbers post={post} />
          <p className="psheet__note">{post.url && <a className="link" href={post.url} target="_blank" rel="noopener noreferrer">Ver publicación</a>}{post.url && ' · '}<button type="button" className="link link--btn" onClick={() => void run(() => linkPost(post.id, null))}>No es esta</button></p>
        </div>
      ) : (
        <>
          <Auto label="Link de la publicación" type="url" value={piece.url ?? ''} onSave={async (v) => onPiece({ url: httpsOrNull(v) })} placeholder={net === 'youtube' ? 'https://youtu.be/…' : 'https://www.instagram.com/reel/…'} />
          {candidates.length > 0 && (
            <Field label="O elegila de lo ya publicado" full>
              <Selector className="field field--select" value="" onChange={(e) => choose(e.target.value)}>
                <option value="">Elegir publicación</option>
                {candidates.map((p) => <option key={p.id} value={p.id}>{p.published_at ? `${shortDate(p.published_at)} · ` : ''}{postTitle(p).slice(0, 70)}</option>)}
              </Selector>
            </Field>
          )}
          <p className="muted psheet__note afield--full">Con el link, sus métricas aparecen acá solas en la próxima actualización.</p>
        </>
      )}
      {error && <p className="state--error afield--full" role="alert">{error}</p>}
      {isLong(piece.format) && <Test test={pipe.test} options={options} onSave={(test) => onPipe({ test })} />}
    </div>
  );
}

/** El resultado de la competencia. YouTube lo muestra solo en Studio, así que se copia a mano. */
function Test({ test, options, onSave }: { test: AbTest | null; options: Option[]; onSave: (t: AbTest | null) => Promise<void> }) {
  const [t, setT] = useState<AbTest | null>(test);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setT(test), [test]);
  const paths = options.map((o) => o.image_path).filter((p): p is string => !!p);
  const urls = useAsync(() => thumbUrls(paths), [paths.join('|')]);
  const save = async (v: AbTest | null) => { setT(v); setError(null); try { await onSave(v); } catch (e) { setError((e as Error).message); setT(test); } };
  if (!t) {
    return (
      <div className="afield--full ptest ptest--empty">
        <strong>Competencia de títulos y miniaturas</strong>
        <button type="button" className="btn" onClick={() => void save({ que: 'ambos', desde: null, resultado: 'en_curso', ganadora: null, pct: {} })}>Registrar la competencia</button>
        {error && <p className="state--error" role="alert">{error}</p>}
      </div>
    );
  }
  const slots = SLOTS.filter((s) => options.some((o) => o.slot === s && (t.que === 'ambos' || o.kind === (t.que === 'titulos' ? 'titulo' : 'miniatura'))));
  const top = Math.max(1, ...slots.map((s) => t.pct[s] ?? 0));
  return (
    <div className="afield--full ptest">
      <strong>Competencia de títulos y miniaturas</strong>
      <p className="muted psheet__note">El resultado se ve en YouTube Studio, en la pestaña Alcance del video. Ni YouTube ni Zernio lo pasan solos: copialo acá.</p>
      <div className="aform">
        <Field label="Qué compite"><Selector className="field field--select" value={t.que} onChange={(e) => void save({ ...t, que: e.target.value as AbTest['que'] })}>{TEST_WHAT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Selector></Field>
        <Field label="Resultado"><Selector className="field field--select" value={t.resultado} onChange={(e) => void save({ ...t, resultado: e.target.value as AbTest['resultado'], ganadora: e.target.value === 'ganador' ? t.ganadora : null })}>{TEST_RESULT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Selector></Field>
      </div>
      {!slots.length && <p className="muted psheet__note">Cargá primero los títulos o las miniaturas en su paso.</p>}
      <ul className="ptest__list">
        {slots.map((s) => {
          const title = options.find((o) => o.kind === 'titulo' && o.slot === s)?.body;
          const path = options.find((o) => o.kind === 'miniatura' && o.slot === s)?.image_path;
          const won = t.resultado === 'ganador' && t.ganadora === s;
          return (
            <li key={s} className={won ? 'is-won' : undefined}>
              {t.que !== 'titulos' && (path && urls.data?.[path] ? <img src={urls.data[path]} alt={`Miniatura ${s}`} /> : <span className="ptest__ph" aria-hidden="true">{s}</span>)}
              <div className="ptest__main">
                <span className="ptest__name"><b>{s}</b> {t.que !== 'miniaturas' && title}</span>
                <span className="ptest__bar" aria-hidden="true"><i style={{ width: `${((t.pct[s] ?? 0) / top) * 100}%` }} /></span>
              </div>
              <Pct value={t.pct[s] ?? null} label={`% de tiempo de reproducción de la opción ${s}`} onSave={(v) => void save({ ...t, pct: { ...t.pct, [s]: v ?? undefined } })} />
              {t.resultado === 'ganador' && <button type="button" className={`btn btn--sm${won ? ' btn--done' : ' btn--ghost'}`} aria-pressed={won} onClick={() => void save({ ...t, ganadora: s })}>{won ? 'Ganó' : 'Ganadora'}</button>}
            </li>
          );
        })}
      </ul>
      {error && <p className="state--error" role="alert">{error}</p>}
    </div>
  );
}

function Pct({ value, label, onSave }: { value: number | null; label: string; onSave: (v: number | null) => void }) {
  const [v, setV] = useState(value === null ? '' : String(value));
  useEffect(() => setV(value === null ? '' : String(value)), [value]);
  const commit = () => { const n = v.trim() === '' ? null : Math.min(100, Math.max(0, Number(v))); if (n !== value && (n === null || Number.isFinite(n))) onSave(n); };
  return <span className="ptest__pct"><input className="field" type="number" inputMode="decimal" min="0" max="100" step="0.1" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} aria-label={label} />%</span>;
}
