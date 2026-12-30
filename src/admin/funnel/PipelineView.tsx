import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { Trash } from '../../components/Icons';
import { Field, Modal, Pill } from '../ui';
import { FORMATS, isoDay, labelOf, type ContentPiece } from '../../funnels/api';
import { createPiece, isLong, movePiece, nextStep, STEPS, stepLabel, stepOf, stepsFor, type Pipeline, type PipelineData, type Step } from '../../funnels/pipeline';
import type { SocialPost } from '../../funnels/social';
import { isReplica, trialState, when, type TrialData } from '../../funnels/trials';
import TrialBar from './TrialBar';
import { Selector } from '@/admin/campos/Selector';
import { Fecha } from '@/admin/campos/Fecha';

/** Grupos de formatos que se miran juntos. */
const GROUPS: [string, string, string[] | null][] = [
  ['youtube', 'YouTube', ['youtube', 'flywheel']],
  ['trials', 'Trial reels', ['trial_reel']],
  ['reels', 'Reels', ['reel']],
  ['historias', 'Historias', ['historias']],
  ['clips', 'TikTok y clips', ['tiktok', 'short']],
  ['todos', 'Todos', null],
];
const PAGE = 8;
/** El grupo que quedó elegido la última vez, solo en este navegador. */
const GROUP_KEY = 'pipeline-grupo';
const lastGroup = () => { try { const g = localStorage.getItem(GROUP_KEY); return GROUPS.some(([k]) => k === g) ? g! : 'youtube'; } catch { return 'youtube'; } };
const compact = (n: number) => n.toLocaleString('es-AR', { notation: 'compact', maximumFractionDigits: 1 });
export const shortDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });

interface Row { piece: ContentPiece; pipe: Pipeline | null; step: Step }

/**
 * El recorrido de cada video, de la idea a subido. En el celular se elige el paso y se ve su lista;
 * en la compu, una columna por paso (las tarjetas también se arrastran).
 */
export default function PipelineView({ pieces, data, trials, posts, onOpen, onMoved, onDelete }: {
  pieces: ContentPiece[];
  data: PipelineData;
  trials: TrialData;
  posts: SocialPost[];
  onOpen: (id: string) => void;
  onMoved: () => void;
  onDelete: (id: string) => void;
}) {
  const [group, setGroup] = useState(lastGroup);
  const formats = GROUPS.find(([k]) => k === group)![2];
  const rows = useMemo(() => {
    const today = isoDay(new Date());
    const day = (p: ContentPiece) => (p.publish_at ? isoDay(new Date(p.publish_at)) : null);
    // Primero lo que viene, después lo que no tiene fecha y al final lo que ya se pasó (lo más nuevo arriba).
    const rank = (p: ContentPiece) => { const d = day(p); return d === null ? 1 : d >= today ? 0 : 2; };
    return pieces
      .filter((p) => !formats || formats.includes(p.format))
      .map((piece) => ({ piece, pipe: data.pipes.get(piece.id) ?? null, step: stepOf(piece, data.pipes.get(piece.id)) }))
      .filter((r): r is Row => r.step !== null)
      .sort((a, b) => rank(a.piece) - rank(b.piece) || (rank(a.piece) === 2 ? -1 : 1) * (day(a.piece) ?? '').localeCompare(day(b.piece) ?? ''));
  }, [pieces, data, formats]);

  const steps = formats && !formats.some(isLong) ? stepsFor(formats[0]) : STEPS;
  const count = (s: Step) => rows.filter((r) => r.step === s).length;
  const [picked, setPicked] = useState<Step | null>(null);
  // En el celular arranca en el primer paso que tiene algo.
  const active = (picked && steps.some((s) => s.key === picked) ? picked : steps.find((s) => count(s.key))?.key) ?? 'idea';

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<Step | null>(null);
  const move = async (row: Row, step: Step) => {
    if (row.step === step) return;
    // Programar y subir piden datos (fecha, link): se completan en la ficha.
    if ((step === 'programado' && !row.piece.publish_at) || step === 'subido') return onOpen(row.piece.id);
    if (step === 'packaging' && !isLong(row.piece.format)) return setError('El paso de títulos y miniaturas es solo para videos largos de YouTube.');
    setBusy(row.piece.id);
    setError(null);
    try {
      await movePiece(row.piece.id, step);
      onMoved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const drop = (step: Step) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const row = rows.find((r) => r.piece.id === e.dataTransfer.getData('text/plain'));
    if (row) void move(row, step);
  };

  return (
    <>
      <div className="chips pipe__groups" role="group" aria-label="Formato">
        {GROUPS.map(([k, l]) => <button key={k} type="button" aria-pressed={group === k} className={`chip${group === k ? ' is-active' : ''}`} onClick={() => { setGroup(k); try { localStorage.setItem(GROUP_KEY, k); } catch { /* sin guardar */ } }}>{l}</button>)}
      </div>
      {group === 'trials' && <TrialBar pieces={pieces} data={trials} onOpen={onOpen} onChanged={onMoved} />}
      {error && <p className="state--error" role="alert">{error}</p>}
      <div className="pipe__steps" role="tablist" aria-label="Paso">
        {steps.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={active === s.key} className={`pipe__step${active === s.key ? ' is-on' : ''}`} onClick={() => setPicked(s.key)}>
            <strong>{count(s.key)}</strong>{s.label}
          </button>
        ))}
      </div>
      <div className="pipe" style={{ '--pipe-cols': steps.length } as React.CSSProperties}>
        {steps.map((s) => (
          <section key={s.key} className={`pipe__col${active === s.key ? ' is-active' : ''}${over === s.key ? ' is-over' : ''}`} aria-label={s.label}
            onDragOver={(e) => { e.preventDefault(); if (over !== s.key) setOver(s.key); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={drop(s.key)}>
            <h2 className="pipe__title">{s.label}<span>{count(s.key)}</span></h2>
            <Column rows={rows.filter((r) => r.step === s.key)} data={data} trials={trials} posts={posts} busy={busy} onOpen={onOpen} onNext={move} onDelete={onDelete} />
          </section>
        ))}
      </div>
    </>
  );
}

function Column({ rows, data, trials, posts, busy, onOpen, onNext, onDelete }: { rows: Row[]; data: PipelineData; trials: TrialData; posts: SocialPost[]; busy: string | null; onOpen: (id: string) => void; onNext: (r: Row, s: Step) => void; onDelete: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="pipe__empty">Nada en este paso.</p>;
  return (
    <>
      {(all ? rows : rows.slice(0, PAGE)).map((r) => <Card key={r.piece.id} row={r} data={data} trials={trials} post={posts.find((p) => p.piece_id === r.piece.id) ?? null} busy={busy === r.piece.id} onOpen={() => onOpen(r.piece.id)} onNext={(s) => onNext(r, s)} onDelete={() => onDelete(r.piece.id)} />)}
      {rows.length > PAGE && <button type="button" className="btn btn--ghost btn--sm pipe__more" onClick={() => setAll((a) => !a)}>{all ? 'Ver menos' : `Ver las ${rows.length}`}</button>}
    </>
  );
}

/** Lo que falta o lo que viene en el paso en que está. */
function progress({ piece, pipe, step }: Row, data: PipelineData, post: SocialPost | null): { text: string; done?: boolean } | null {
  const n = (kind: 'titulo' | 'miniatura') => data.options.filter((o) => o.piece_id === piece.id && o.kind === kind && (kind === 'titulo' ? o.body.trim() : o.image_path)).length;
  if (step === 'packaging') {
    const t = n('titulo');
    const m = n('miniatura');
    return { text: `${t} ${t === 1 ? 'título' : 'títulos'} · ${m} ${m === 1 ? 'miniatura' : 'miniaturas'}`, done: t > 0 && m > 0 };
  }
  if (step === 'preproduccion') {
    const list = pipe?.prep ?? [];
    const ok = list.filter((i) => i.listo).length;
    return list.length ? { text: `${ok} de ${list.length} listo`, done: ok === list.length } : { text: 'Sin lista todavía' };
  }
  if (step === 'grabacion') return pipe?.record_on ? { text: `Se graba el ${shortDate(pipe.record_on)}` } : { text: 'Sin día de grabación' };
  if (step === 'edicion') {
    if (piece.status === 'editado') return { text: 'Edición lista', done: true };
    const who = pipe?.editor ? `Edita ${pipe.editor}` : 'Sin editor';
    return { text: pipe?.edit_due ? `${who} · para el ${shortDate(pipe.edit_due)}` : who };
  }
  if (step === 'subido') {
    if (pipe?.test?.resultado === 'en_curso') return { text: 'Compitiendo en YouTube' };
    if (pipe?.test?.resultado === 'ganador' && pipe.test.ganadora) return { text: `Ganó la opción ${pipe.test.ganadora}`, done: true };
    if (post?.views != null) return { text: `${compact(post.views)} vistas`, done: true };
  }
  return null;
}

function Card({ row, data, trials, post, busy, onOpen, onNext, onDelete }: { row: Row; data: PipelineData; trials: TrialData; post: SocialPost | null; busy: boolean; onOpen: () => void; onNext: (s: Step) => void; onDelete: () => void }) {
  const { piece, step } = row;
  const trial = trials.trials.get(piece.id);
  const ts = trial && trialState(piece, trial, trials.config);
  // Un trial reel sube desde su ficha: ahí se confirma.
  const next = ts && (step === 'programado' || ts.kind === 'subiendo' || ts.kind === 'revisar') ? null : nextStep(piece.format, step);
  const info = progress(row, data, post);
  const late = step !== 'subido' && piece.publish_at !== null && isoDay(new Date(piece.publish_at)) < isoDay(new Date());
  const pub = data.production.get(piece.id)?.publication;
  return (
    <article className="pcard" draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', piece.id); e.dataTransfer.effectAllowed = 'move'; }}>
      <button type="button" className="pcard__open" onClick={onOpen}>
        <span className="pcard__meta">
          {trial && isReplica(trial) ? 'Réplica' : labelOf(FORMATS, piece.format)}
          {trial && piece.publish_at ? <span>{when(piece.publish_at)}</span> : piece.publish_at && <span className={late ? 'pcard__late' : undefined}>{step === 'subido' ? 'Salió' : late ? 'Era para' : 'Sale'} el {shortDate(piece.publish_at)}</span>}
        </span>
        <span className="pcard__title">{piece.title}</span>
        {ts && <><Pill tone={ts.tone}>{ts.label}</Pill>{ts.kind !== 'cola' && ts.kind !== 'subida' && <span className="pcard__info">{ts.detail}</span>}</>}
        {info && (!ts || step === 'subido') && <span className={`pcard__info${info.done ? ' is-done' : ''}`}>{info.text}</span>}
        {pub && ['fallo', 'parcial'].includes(pub.estado) && <Pill tone="bad">No se pudo publicar</Pill>}
      </button>
      {/* Lo ya subido se elimina desde su ficha. */}
      {ts && step === 'programado' && ts.kind !== 'subiendo' && ts.kind !== 'revisar' && (
        <div className="pcard__foot">
          <button type="button" className="pcard__next" onClick={onOpen}>Ver y subir<span aria-hidden="true">→</span></button>
          <button type="button" className="pcard__del" disabled={busy} onClick={onDelete} aria-label={`Eliminar: ${piece.title}`} title="Eliminar"><Trash width={16} height={16} /></button>
        </div>
      )}
      {next && (
        <div className="pcard__foot">
          <button type="button" className="pcard__next" disabled={busy} onClick={() => onNext(next)}>{busy ? 'Moviendo…' : `Pasar a ${stepLabel(next).toLowerCase()}`}<span aria-hidden="true">→</span></button>
          <button type="button" className="pcard__del" disabled={busy} onClick={onDelete} aria-label={`Eliminar: ${piece.title}`} title="Eliminar"><Trash width={16} height={16} /></button>
        </div>
      )}
    </article>
  );
}

/** Alta corta: la idea, de dónde salió y para cuándo. Lo demás se completa en cada paso. */
export function NewVideo({ funnelId, onClose, onCreated }: { funnelId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const [v, setV] = useState({ title: '', format: 'youtube', date: '', source: 'propia' as 'propia' | 'poppy' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.title.trim()) return setError('Escribí la idea.');
    setBusy(true);
    try {
      onCreated(await createPiece({ funnel_id: funnelId, title: v.title.trim(), format: v.format, publish_at: v.date ? new Date(`${v.date}T12:00:00`).toISOString() : null, idea_source: v.source }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Nueva idea" onClose={onClose}>
      <form className="aform" onSubmit={submit}>
        <Field label="La idea" full><textarea className="field field--area rfield" rows={3} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="De qué va el video, en una línea" autoFocus /></Field>
        <div className="afield afield--full">
          <span className="afield__label">De dónde salió</span>
          <Seg value={v.source} options={[['propia', 'Idea propia'], ['poppy', 'Poppy Genesis']]} onChange={(source) => setV({ ...v, source })} label="De dónde salió" />
        </div>
        <Field label="Formato"><Selector className="field field--select" value={v.format} onChange={(e) => setV({ ...v, format: e.target.value })}>{FORMATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Selector></Field>
        <Field label="Cuándo sale (si ya lo sabés)"><Fecha className="field" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        {error && <p className="login__error afield--full" role="alert">{error}</p>}
        <div className="aform__actions afield--full"><button className="btn btn--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar idea'}</button></div>
      </form>
    </Modal>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T | null; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg pipe__seg" role="group" aria-label={label}>
      {options.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} className={`seg__opt${value === k ? ' is-on' : ''}`} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}
