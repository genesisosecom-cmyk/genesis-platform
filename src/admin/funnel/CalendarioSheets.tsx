import { useState, type FormEvent } from 'react';
import { Field, Modal } from '../ui';
import { cambiarQuien, diaCorto, QUIENES, saltarHueco, type Tarea } from '../../funnels/agenda';
import { stepLabel, type Step } from '../../funnels/pipeline';
import { setTrialTheme } from '../../funnels/trials';
import { Seg } from './PipelineView';
import { Fecha } from '@/admin/campos/Fecha';

/** La ficha de una tarea: cuándo, de quién, y el paso a la ficha de la pieza. */
export function TareaSheet({ tarea: t, onClose, onTildar, onMover, onOpenPiece, onCargar, onHacer }: {
  tarea: Tarea;
  onClose: () => void;
  onTildar: () => void;
  onMover: (fecha: string | null) => Promise<void>;
  onOpenPiece: () => void;
  onCargar: () => void;
  onHacer: (fn: () => Promise<unknown>, ok?: string) => Promise<void>;
}) {
  const [tema, setTema] = useState(t.etapa === 'tema' ? t.nota ?? '' : '');
  const conIdea = !t.piece && (t.grupo === 'youtube' || t.grupo === 'reel');
  const pipeline = t.etapa && t.etapa !== 'tema' && t.etapa !== 'subida' ? stepLabel(t.etapa as Step).toLowerCase() : null;
  return (
    <Modal title={t.nombre} onClose={onClose}>
      <div className="aform">
        <p className="afield--full ctarea__what">{t.titulo}<span className="muted">{t.salida === t.fecha ? 'Sale ese mismo día' : `Sale el ${diaCorto(t.salida)}`}{t.nota && t.etapa !== 'tema' ? ` · ${t.nota}` : ''}</span></p>
        {t.etapa === 'tema' && <Field label="El tema" full><input className="field" value={tema} onChange={(e) => setTema(e.target.value)} placeholder="De qué van los 3 trials de ese día" autoFocus /></Field>}
        <Field label="Qué día"><Fecha className="field" type="date" value={t.fecha} onChange={(e) => { if (e.target.value && e.target.value !== t.fecha) void onMover(e.target.value); }} /></Field>
        <div className="afield"><span className="afield__label">De quién es</span><Seg value={t.quien} options={QUIENES.map((q) => [q.key, q.label])} onChange={(q) => { if (q !== t.quien) void onHacer(() => cambiarQuien(t, q)); }} label="De quién es" /></div>
        {t.tarde && <p className="afield--full psheet__note text-warn">Queda después de la subida, que es el {diaCorto(t.salida)}.</p>}
        {t.movida && t.etapa !== 'subida' && <p className="afield--full psheet__note muted">Por el proceso iba el {diaCorto(t.fechaBase)}. <button type="button" className="link link--btn" onClick={() => void onMover(null)}>Volver a ese día</button></p>}
        {t.piece && t.etapa === 'subida' && <p className="afield--full psheet__note muted">Si cambiás este día, los demás pasos se corren con él.</p>}
        {t.piece && pipeline && !t.hecha && <p className="afield--full psheet__note muted">Al marcarla, en el pipeline pasa de {pipeline} al paso que sigue.</p>}
      </div>
      <footer className="ctarea__foot">
        {t.etapa === 'tema'
          ? <button type="button" className="btn btn--primary" disabled={!tema.trim() || tema.trim() === (t.nota ?? '')} onClick={() => { onClose(); void onHacer(() => setTrialTheme(t.hueco!, tema), 'Tema guardado.'); }}>Guardar el tema</button>
          : conIdea ? <button type="button" className="btn btn--primary" onClick={onCargar}>Cargar la idea</button>
            : <button type="button" className={`btn${t.hecha ? '' : ' btn--primary'}`} onClick={onTildar}>{t.hecha ? 'Marcar como pendiente' : 'Marcar como hecha'}</button>}
        {t.piece && <button type="button" className="btn btn--ghost" onClick={onOpenPiece}>Abrir la ficha</button>}
        {t.hueco && t.grupo !== 'trial_reel' && <button type="button" className="btn btn--ghost" onClick={() => { onClose(); void onHacer(() => saltarHueco(t.grupo, t.hueco!), 'Listo, ese día no va.'); }}>{t.grupo === 'historias' ? 'Ese día no hay' : t.grupo === 'youtube' ? 'Este video no va' : 'Este reel no va'}</button>}
      </footer>
    </Modal>
  );
}

/** Carga la pieza que pide el ritmo: queda en el pipeline y sus pasos ya tienen día. */
export function CargarIdea({ tarea: t, onClose, onGuardar }: { tarea: Tarea; onClose: () => void; onGuardar: (v: { titulo: string; sale: string; fuente: 'propia' | 'poppy' | null }) => Promise<void> }) {
  const historias = t.grupo === 'historias';
  const [v, setV] = useState({ titulo: '', sale: t.salida, fuente: 'propia' as 'propia' | 'poppy' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.titulo.trim()) return setError(historias ? 'Escribí qué se cuenta.' : 'Escribí la idea.');
    setBusy(true);
    setError(null);
    try { await onGuardar({ ...v, fuente: historias ? null : v.fuente }); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <Modal title={historias ? 'Qué se cuenta' : t.etapa === 'idea' ? 'La idea' : 'Primero, la idea'} onClose={onClose} locked={busy}>
      <form className="aform" onSubmit={submit}>
        <Field label={t.titulo} full><textarea className="field field--area rfield" rows={3} value={v.titulo} onChange={(e) => setV({ ...v, titulo: e.target.value })} placeholder={historias ? 'De qué van las historias de ese día' : 'De qué va, en una línea'} autoFocus /></Field>
        {!historias && (
          <div className="afield afield--full"><span className="afield__label">De dónde salió</span><Seg value={v.fuente} options={[['propia', 'Idea propia'], ['poppy', 'Poppy Genesis']]} onChange={(fuente) => setV({ ...v, fuente })} label="De dónde salió" /></div>
        )}
        <Field label="Qué día sale"><Fecha className="field" type="date" value={v.sale} onChange={(e) => e.target.value && setV({ ...v, sale: e.target.value })} /></Field>
        {error && <p className="login__error afield--full" role="alert">{error}</p>}
        <div className="aform__actions afield--full"><button className="btn btn--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
      </form>
    </Modal>
  );
}
