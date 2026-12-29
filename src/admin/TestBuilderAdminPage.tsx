import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAsync } from '../lib/useAsync';
import { adminApprove, adminCallSettings, adminListCalls, adminListTests, adminRegenerarAprendizajes, adminRevoke, adminSetCall, adminSetCallAuto, adminSetCallRule, adminSetCost, adminSyncCalls, kbStats, kbUpload, parseKbFile, type AdminTestRow, type CallRow } from '../testbuilder/api';
import Markdown from '../testbuilder/Markdown';
import { Field, Modal, Pill, State } from './ui';
import '../testbuilder/testbuilder.css';
import { Selector } from '@/admin/campos/Selector';

const STATUS: Record<string, string> = { sin_empezar: 'Sin empezar', trabajando: 'Trabajando', esperando: 'Esperando', listo: 'Listo' };
/** "7.000", "7000", "12.5", "7.000,50" y "12,5" → número. Con coma, los puntos son de miles; sin coma, un punto con 3 cifras atrás también. */
function parseAmount(v: string) {
  const t = v.trim().replace(/[^\d.,]/g, '');
  if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  return Number(t);
}
const money = (n: number, cur: string) => `${cur === 'USD' ? 'USD' : '$'} ${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

/**
 * Test Builder para el equipo Genesis: ver los tests de los alumnos y, si hace falta, dejar un visto bueno
 * o cargar un costo por unidad. Nada de esto es requisito: el alumno avanza solo.
 */
export default function TestBuilderAdminPage() {
  const { data, loading, error, reload } = useAsync(adminListTests, []);
  const [cost, setCost] = useState<AdminTestRow | null>(null);
  const [view, setView] = useState<AdminTestRow | null>(null);
  const [msg, setMsg] = useState('');
  const rows = data ?? [];
  const step = (r: AdminTestRow, id: string) => r.steps.find((s) => s.step === id);
  const approved = (r: AdminTestRow) => r.approvals.some((a) => a.step === 'validador');

  const revoke = async (r: AdminTestRow) => {
    if (!window.confirm(`¿Sacar el visto bueno de "${r.name}"? El alumno sigue avanzando igual.`)) return;
    try { await adminRevoke(r.id, 'validador'); setMsg(''); reload(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <>
      <BrainLoader />
      <CallsLoader />
      <div className="toolbar">
        <p className="muted">Los tests de los alumnos. Cada alumno avanza solo: el Validador cierra su paso con su veredicto y el alumno carga el costo en Cotización. Si querés, acá podés dejar un visto bueno o cargar un costo, pero no frena a nadie.</p>
      </div>
      {msg && <p className="login__error">{msg}</p>}
      <State loading={loading} error={error} empty={!rows.length} emptyState={{ title: 'Todavía no hay tests', text: 'Cuando un alumno arranque un test en el Test Builder, aparece acá.' }}>
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr><th>Test</th><th>Alumno</th><th>Validación</th><th>Cotización</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const v = step(r, 'validador');
                const veredicto = (v?.output?.datos as { veredicto?: string } | undefined)?.veredicto;
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="cell-main">{r.name}</div>
                      <div className="cell-sub">{r.product || 'Sin producto todavía'}</div>
                    </td>
                    <td>
                      <div className="cell-main">{r.owner?.full_name || '—'}</div>
                      <div className="cell-sub">{r.owner?.email || ''}</div>
                    </td>
                    <td>
                      {approved(r) ? <Pill tone="ok">Visto bueno</Pill> : v ? <Pill tone={v.status === 'esperando' ? 'warn' : 'muted'}>{STATUS[v.status]}</Pill> : <Pill tone="muted">Sin empezar</Pill>}
                      {veredicto && <div className="cell-sub">{veredicto}</div>}
                    </td>
                    <td>
                      {r.cost ? (
                        <>
                          <div className="cell-main">{money(Number(r.cost.unit_cost), r.cost.currency)}</div>
                          <div className="cell-sub">{r.cost.units_note || 'por unidad'}</div>
                        </>
                      ) : <span className="muted">Sin cargar</span>}
                    </td>
                    <td className="cell-actions">
                      {v?.output?.entrega ? <button className="btn btn--ghost btn--sm" onClick={() => setView(r)}>Ver validación</button> : null}
                      {approved(r) ? (
                        <button className="btn btn--ghost btn--sm" onClick={() => revoke(r)}>Sacar visto bueno</button>
                      ) : v ? (
                        <button className="btn btn--ghost btn--sm" onClick={() => setView(r)}>Dar visto bueno</button>
                      ) : null}
                      <button className="btn btn--ghost btn--sm" onClick={() => setCost(r)}>{r.cost ? 'Editar costo' : 'Cargar costo'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </State>

      {cost && <CostModal row={cost} onClose={() => setCost(null)} onSaved={() => { setCost(null); reload(); }} />}
      {view && <ValidationModal row={view} approved={approved(view)} onClose={() => setView(null)} onSaved={() => { setView(null); reload(); }} />}
    </>
  );
}

function CostModal({ row, onClose, onSaved }: { row: AdminTestRow; onClose: () => void; onSaved: () => void }) {
  const [unit, setUnit] = useState(row.cost ? String(row.cost.unit_cost) : '');
  const [currency, setCurrency] = useState<'ARS' | 'USD'>(row.cost?.currency ?? 'ARS');
  const [unitsNote, setUnitsNote] = useState(row.cost?.units_note ?? '');
  const [notes, setNotes] = useState(row.costNotes);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = parseAmount(unit);
    if (!Number.isFinite(n) || n <= 0) return setError('Poné el costo por unidad, mayor que cero.');
    setSaving(true);
    try {
      await adminSetCost(row.id, { unit_cost: n, currency, units_note: unitsNote.trim(), notes: notes.trim() });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <Modal title={`Cotización · ${row.name}`} onClose={onClose}>
      <form className="aform" onSubmit={submit}>
        <p className="muted afield--full">El alumno ve el costo por unidad y la Oferta lo usa para calcular el CPA de equilibrio. El proveedor y las notas internas no se le muestran.</p>
        <Field label="Costo por unidad, con IVA">
          <input className="field" inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="7000" autoFocus />
        </Field>
        <Field label="Moneda">
          <Selector className="field" value={currency} onChange={(e) => setCurrency(e.target.value as 'ARS' | 'USD')}>
            <option value="ARS">Pesos</option>
            <option value="USD">Dólares</option>
          </Selector>
        </Field>
        <Field label="Qué incluye la unidad (lo ve el alumno)" full>
          <input className="field" value={unitsNote} onChange={(e) => setUnitsNote(e.target.value)} placeholder="Frasco de 60 cápsulas, con etiqueta" maxLength={200} />
        </Field>
        <Field label="Notas internas" full>
          <textarea className="field" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Laboratorio, mínimo de producción, plazos" maxLength={2000} />
        </Field>
        {error && <p className="login__error afield--full">{error}</p>}
        <div className="aform__actions afield--full">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar costo'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ValidationModal({ row, approved, onClose, onSaved }: { row: AdminTestRow; approved: boolean; onClose: () => void; onSaved: () => void }) {
  const v = row.steps.find((s) => s.step === 'validador');
  const entrega = typeof v?.output?.entrega === 'string' ? (v.output.entrega as string) : '';
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const approve = async () => {
    setSaving(true);
    try {
      await adminApprove(row.id, 'validador', note.trim());
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <Modal title={`Validación · ${row.name}`} onClose={onClose} wide>
      <div className="aform">
        {entrega ? <div className="md tbp__doc afield--full" style={{ maxHeight: '55vh', overflowY: 'auto' }}><Markdown text={entrega} /></div> : <p className="muted afield--full">El Validador todavía no guardó el documento.</p>}
        {!approved && (
          <>
            <Field label="Nota para el alumno (opcional)" full>
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: GO, arrancá por el pack de 3" maxLength={500} />
            </Field>
            {error && <p className="login__error afield--full">{error}</p>}
            <div className="aform__actions afield--full">
              <button type="button" className="btn btn--ghost" onClick={onClose}>Cerrar</button>
              <button type="button" className="btn btn--primary" onClick={approve} disabled={saving}>{saving ? 'Guardando…' : 'Dar visto bueno'}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** El cerebro de Genesis que leen los agentes: cuántas fichas hay y cómo se actualiza. */
function BrainLoader() {
  const { data, error, reload } = useAsync(kbStats, []);
  const [state, setState] = useState<{ busy: boolean; msg: string; done: number; total: number }>({ busy: false, msg: '', done: 0, total: 0 });
  const input = useRef<HTMLInputElement>(null);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const docs = parseKbFile(await file.text());
      if (!window.confirm(`Vas a cargar ${docs.length} documentos del cerebro. Los que ya no estén en el archivo se borran de la base. ¿Sigo?`)) return;
      setState({ busy: true, msg: '', done: 0, total: docs.length });
      const r = await kbUpload(docs, (done) => setState((s) => ({ ...s, done })));
      setState({ busy: false, msg: `Listo: ${r.uploaded} documentos cargados${r.removed ? ` y ${r.removed} borrados` : ''}.`, done: 0, total: 0 });
      reload();
    } catch (err) {
      setState({ busy: false, msg: err instanceof Error ? err.message : String(err), done: 0, total: 0 });
    }
  };

  return (
    <div className="glass tba-brain">
      <div>
        <strong>Cerebro de Genesis</strong>
        <p className="muted">
          {error ? `No pude leer la base: ${error}` : data ? `${data.count} documentos${data.updated_at ? ` · actualizado el ${new Date(data.updated_at).toLocaleDateString('es-AR')}` : ''}. Es lo que leen Genesis AI y los agentes. Con la sincronización del repo activada se actualiza solo; este botón es el respaldo.` : 'Cargando…'}
        </p>
        {state.busy && <p className="muted">Cargando {state.done} de {state.total}…</p>}
        {state.msg && <p className="muted" role="status">{state.msg}</p>}
      </div>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={pick} />
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => input.current?.click()} disabled={state.busy}>{data?.count ? 'Actualizar el cerebro' : 'Cargar el cerebro'}</button>
    </div>
  );
}

/**
 * Las llamadas grupales de Manu con los alumnos (Fathom) que entran al cerebro.
 * Entran solas las que tienen cierto texto en el título, o las que el equipo marca una por una.
 * Cada hora se pasan solas; el botón las pasa ya.
 */
function CallsLoader() {
  const calls = useAsync(adminListCalls, []);
  const settings = useAsync(adminCallSettings, []);
  const [open, setOpen] = useState(false);
  const [rule, setRule] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const rows = calls.data ?? [];
  const cfg = settings.data;
  const ruleText = rule ?? cfg?.call_title_contains ?? '';
  const matchesTitle = (c: CallRow) => !!cfg?.call_title_contains.trim() && (c.title ?? '').toLowerCase().includes(cfg.call_title_contains.trim().toLowerCase());
  const matchesRule = (c: CallRow) => matchesTitle(c) || c.auto;
  const hasAuto = cfg?.auto_group !== undefined;
  const chosen = (c: CallRow) => c.included ?? matchesRule(c);
  const inBrain = rows.filter((c) => c.in_brain).length;

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setMsg('');
    try { await fn(); if (done) setMsg(done); calls.reload(); settings.reload(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const sync = () => act(async () => { const n = await adminSyncCalls(); setMsg(`Listo: ${n} llamadas en el cerebro.`); });
  const criterios = () => act(async () => { const r = await adminRegenerarAprendizajes(); setMsg(`Listo: ${r.criterios} criterios en ${r.temas} temas${r.descartados ? ` (${r.descartados} descartados por nombrar a alguien)` : ''}.`); });
  const saveRule = (e: FormEvent) => { e.preventDefault(); act(() => adminSetCallRule(ruleText), 'Regla guardada. Tocá Pasar ahora o esperá a la próxima hora.').then(() => setRule(null)); };

  return (
    <div className="glass tba-brain tba-calls">
      <div className="tba-calls__head">
        <div>
          <strong>Llamadas grupales en el cerebro</strong>
          <p className="muted">
            {calls.error || settings.error ? `No pude leer las llamadas: ${calls.error || settings.error}` : cfg
              ? `${inBrain} llamadas en el cerebro${cfg.last_calls_sync_at ? ` · última pasada el ${new Date(cfg.last_calls_sync_at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}. Se pasan solas cada hora y las ve solo el equipo. A los alumnos les llegan como criterios del método, sin nombres, marcas ni fechas (se rehacen los sábados).`
              : 'Cargando…'}
          </p>
          {msg && <p className="muted" role="status">{msg}</p>}
        </div>
        <div className="tba-calls__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen((o) => !o)}>{open ? 'Cerrar' : 'Elegir llamadas'}</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={sync} disabled={busy}>Pasar ahora</button>
          <button type="button" className="btn btn--ghost btn--sm" onClick={criterios} disabled={busy} title="Rehace con Claude los criterios que leen los alumnos (1 o 2 minutos)">Rehacer criterios</button>
        </div>
      </div>
      {open && (
        <div className="tba-calls__body">
          {hasAuto && (
            <label className="tba-calls__auto">
              <input type="checkbox" checked={!!cfg?.auto_group} disabled={busy} onChange={(e) => act(() => adminSetCallAuto(e.target.checked), 'Regla guardada. Tocá Pasar ahora o esperá a la próxima hora.')} />
              <span>
                Entran solas las llamadas grupales: de {cfg?.auto_min_minutes ?? 20} minutos o más en las que hablan {cfg?.auto_min_students ?? 2} o más alumnos del campus, o {cfg?.auto_min_speakers ?? 4} o más personas.
                <span className="cell-sub"> Sirve aunque la llamada tenga el título de Fathom por defecto.</span>
              </span>
            </label>
          )}
          <form className="tba-calls__rule" onSubmit={saveRule}>
            <Field label="Entran solas las llamadas cuyo título contiene">
              <input value={ruleText} maxLength={80} placeholder="Ej.: Llamada grupal (vacío = ninguna sola)" onChange={(e) => setRule(e.target.value)} />
            </Field>
            <button type="submit" className="btn btn--ghost btn--sm" disabled={busy || rule === null}>Guardar regla</button>
          </form>
          <State loading={calls.loading} error={calls.error} empty={!rows.length} emptyState={{ title: 'No hay llamadas', text: 'Cuando Fathom grabe llamadas, aparecen acá.' }}>
            <ul className="tba-calls__list">
              {rows.map((c) => (
                <li key={c.id} className={chosen(c) ? 'is-on' : ''}>
                  <label>
                    <input
                      type="checkbox"
                      checked={chosen(c)}
                      disabled={busy}
                      onChange={(e) => act(() => adminSetCall(c.id, e.target.checked === matchesRule(c) ? null : e.target.checked))}
                    />
                    <span>
                      <span className="cell-main">{c.title || 'Sin título'}</span>
                      <span className="cell-sub">
                        {c.at ? new Date(c.at).toLocaleDateString('es-AR') : 'Sin fecha'}{c.minutes != null ? ` · ${c.minutes} min` : ''}{c.recorded_by ? ` · grabó ${c.recorded_by}` : ''}
                        {c.speakers != null ? ` · hablan ${c.speakers}${c.students ? ` (${c.students} alumnos)` : ''}` : ''}
                        {c.included === null && matchesTitle(c) ? ' · entra por el título' : c.included === null && c.auto ? ' · entra por los participantes' : ''}{c.in_brain ? ' · en el cerebro' : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </State>
          <p className="muted tba-calls__note">Revisá lo que entra solo y destildá lo que no sea una grupal con alumnos: las privadas o de negocio no tienen que entrar. Los cambios llegan al cerebro con Pasar ahora o en la próxima hora.</p>
        </div>
      )}
    </div>
  );
}
