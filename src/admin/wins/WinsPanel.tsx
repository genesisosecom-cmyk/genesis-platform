// Ficha del cliente: sus wins y casos de éxito, con capturas, y el permiso para usarlos en marketing.
import { useEffect, useState, type FormEvent } from 'react';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDate, fmtMoney, todayISO } from '../../lib/format';
import type { Client } from '../../lib/types';
import { Field, Modal, Pill } from '../ui';
import {
  WIN_KIND_LABEL,
  WIN_SOURCE_LABEL,
  WIN_STAGE_LABEL,
  deleteWin,
  deleteWinImage,
  fetchWins,
  saveWin,
  setClientMarketing,
  signedUrls,
  stageOf,
  uploadWinImages,
  type ClientWin,
  type WinInput,
  type WinKind,
  type WinSource,
} from './api';
import { Selector } from '@/admin/campos/Selector';
import { Fecha } from '@/admin/campos/Fecha';

export const stageTone = (stage: ReturnType<typeof stageOf>) => (stage === 'caso_exito' ? 'ok' : stage === 'win' ? 'accent' : 'muted');

export default function WinsPanel({ client, onClientChanged }: { client: Client; onClientChanged: () => void }) {
  const { data: wins = [], error, reload } = useAsync(() => fetchWins(client.id), [client.id]);
  useLiveReload(['client_wins'], reload, { delayMs: 800 });
  const [editing, setEditing] = useState<ClientWin | 'new' | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const stage = stageOf(wins);

  const paths = wins.flatMap((w) => w.images.map((i) => i.path));
  const key = paths.join('|');
  useEffect(() => {
    let alive = true;
    signedUrls(paths).then((u) => alive && setUrls(u)).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const toggle = async (k: 'marketing_consent' | 'testimonial_recorded') => {
    setBusy(true);
    try {
      await setClientMarketing(client.id, { [k]: !client[k] });
      onClientChanged();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (w: ClientWin) => {
    if (!window.confirm(`¿Eliminar «${w.title}» y sus ${w.images.length} captura(s)?`)) return;
    try {
      await deleteWin(w);
      reload();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className="glass panel wins">
      <div className="panel__head">
        <h3 className="panel__title">Wins y casos de éxito</h3>
        <button className="btn btn--primary btn--sm" onClick={() => setEditing('new')}>+ Cargar win</button>
      </div>
      <div className="detail-meta">
        <span>Etapa:</span>
        <Pill tone={stageTone(stage)}>{WIN_STAGE_LABEL[stage]}</Pill>
        <label className="check"><input type="checkbox" checked={client.marketing_consent} disabled={busy} onChange={() => toggle('marketing_consent')} /> Acepta que usemos su caso</label>
        <label className="check"><input type="checkbox" checked={client.testimonial_recorded} disabled={busy} onChange={() => toggle('testimonial_recorded')} /> Testimonio grabado</label>
      </div>
      {error && <p className="state--error">{error}</p>}
      {!wins.length && !error && <p className="muted">Todavía no tiene wins cargados. Cuando consiga su primer resultado, cargalo acá con la captura.</p>}
      <ul className="wins__list">
        {wins.map((w) => (
          <li key={w.id} className="wins__item">
            <div className="wins__head">
              <Pill tone={w.kind === 'caso_exito' ? 'ok' : 'accent'}>{WIN_KIND_LABEL[w.kind]}</Pill>
              <strong>{w.title}</strong>
              {w.amount != null && <span>{fmtMoney(Number(w.amount), w.currency)}</span>}
              <span className="muted">{fmtDate(w.achieved_on)}{w.source ? ` · ${WIN_SOURCE_LABEL[w.source]}` : ''}{w.created_by_name ? ` · cargó ${w.created_by_name}` : ''}</span>
              <span className="wins__actions">
                <button className="btn btn--ghost btn--sm" onClick={() => setEditing(w)}>Editar</button>
                <button className="btn btn--ghost btn--sm" onClick={() => remove(w)} aria-label={`Eliminar ${w.title}`}>✕</button>
              </span>
            </div>
            {w.description && <p className="wins__desc">{w.description}</p>}
            {w.images.length > 0 && (
              <div className="wins__thumbs">
                {w.images.map((img) => (
                  <a key={img.id} href={urls[img.path]} target="_blank" rel="noreferrer" className="wins__thumb" title="Abrir captura">
                    {urls[img.path] ? <img src={urls[img.path]} alt={`Captura de ${w.title}`} loading="lazy" /> : <span className="muted">…</span>}
                  </a>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <WinModal
          clientId={client.id}
          win={editing === 'new' ? null : editing}
          urls={urls}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </section>
  );
}

const EMPTY: WinInput = { kind: 'win', title: '', description: '', achieved_on: todayISO(), amount: null, currency: 'USD', source: null };

function WinModal({ clientId, win, urls, onClose, onSaved }: { clientId: string; win: ClientWin | null; urls: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<WinInput>(win ? { kind: win.kind, title: win.title, description: win.description ?? '', achieved_on: win.achieved_on, amount: win.amount, currency: win.currency, source: win.source } : EMPTY);
  const [files, setFiles] = useState<File[]>([]);
  const [images, setImages] = useState(win?.images ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof WinInput>(k: K, val: WinInput[K]) => setV((x) => ({ ...x, [k]: val }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!v.title.trim()) return setError('Poné un título corto, por ejemplo «Primera venta» o «USD 10.000 en el mes».');
    setSaving(true);
    setError(null);
    try {
      const id = await saveWin(clientId, v, win?.id);
      if (files.length) await uploadWinImages(clientId, id, files);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const removeImage = async (id: string) => {
    const img = images.find((i) => i.id === id);
    if (!img || !window.confirm('¿Eliminar esta captura?')) return;
    try {
      await deleteWinImage(img);
      setImages((xs) => xs.filter((i) => i.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Modal title={win ? 'Editar win' : 'Cargar win'} onClose={onClose} wide>
      <form className="aform" onSubmit={submit}>
        <div className="afield afield--full">
          <span className="afield__label">Tipo</span>
          <div className="chips">
            {(['win', 'caso_exito'] as WinKind[]).map((k) => (
              <button type="button" key={k} className={`chip${v.kind === k ? ' is-active' : ''}`} onClick={() => set('kind', k)}>{WIN_KIND_LABEL[k]}</button>
            ))}
          </div>
          <span className="muted">{v.kind === 'win' ? 'Un primer resultado concreto: primera venta, producto validado, primer mes con ganancia.' : 'Un resultado grande que sirve como testimonio.'}</span>
        </div>
        <Field label="Título" full><input className="field" value={v.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej: Primera venta · USD 12.000 facturados en noviembre" autoFocus /></Field>
        <Field label="Fecha"><Fecha className="field" type="date" value={v.achieved_on} onChange={(e) => set('achieved_on', e.target.value)} /></Field>
        <Field label="De dónde salió">
          <Selector className="field field--select" value={v.source ?? ''} onChange={(e) => set('source', (e.target.value || null) as WinSource | null)}>
            <option value="">Sin especificar</option>
            {Object.entries(WIN_SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Selector>
        </Field>
        <Field label="Monto facturado (opcional)"><input className="field" type="number" min="0" step="0.01" value={v.amount ?? ''} onChange={(e) => set('amount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
        <Field label="Moneda"><input className="field" value={v.currency} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase())} /></Field>
        <Field label="Qué pasó" full><textarea className="field field--area" rows={3} value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="Contexto para marketing: de dónde venía, qué hizo, qué logró, con sus palabras si las tenés." /></Field>

        {images.length > 0 && (
          <div className="afield afield--full">
            <span className="afield__label">Capturas cargadas</span>
            <div className="wins__thumbs">
              {images.map((img) => (
                <span key={img.id} className="wins__thumb">
                  {urls[img.path] ? <img src={urls[img.path]} alt="Captura" /> : <span className="muted">…</span>}
                  <button type="button" className="wins__thumb-x" onClick={() => removeImage(img.id)} aria-label="Eliminar captura">✕</button>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="afield afield--full">
          <span className="afield__label">Agregar capturas (Discord, Escalafy, WhatsApp…)</span>
          <input className="field" type="file" accept="image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          {files.length > 0 && <span className="muted">{files.length} archivo{files.length === 1 ? '' : 's'} para subir</span>}
        </div>

        {error && <p className="login__error afield--full">{error}</p>}
        <div className="aform__actions afield--full">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn--primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
