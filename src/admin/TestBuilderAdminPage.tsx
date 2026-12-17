import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAsync } from '../lib/useAsync';
import { adminApprove, adminListTests, adminRevoke, adminSetCost, kbStats, kbUpload, parseKbFile, type AdminTestRow } from '../testbuilder/api';
import Markdown from '../testbuilder/Markdown';
import { Field, Modal, Pill, State } from './ui';
import '../testbuilder/testbuilder.css';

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
 * Test Builder para el equipo Genesis: el visto bueno de las validaciones (el GO de Manu y José)
 * y la cotización del producto (el costo por unidad que después usa la Oferta).
 */
export default function TestBuilderAdminPage() {
  const { data, loading, error, reload } = useAsync(adminListTests, []);
  const [cost, setCost] = useState<AdminTestRow | null>(null);
  const [view, setView] = useState<AdminTestRow | null>(null);
  const [msg, setMsg] = useState('');
  const rows = data ?? [];
  const step = (r: AdminTestRow, id: string) => r.steps.find((s) => s.step === id);
  const approved = (r: AdminTestRow) => r.approvals.some((a) => a.step === 'validador');
  const pendingGo = rows.filter((r) => step(r, 'validador')?.status === 'esperando' && !approved(r)).length;
  const pendingCost = rows.filter((r) => approved(r) && !r.cost).length;

  const revoke = async (r: AdminTestRow) => {
    if (!window.confirm(`¿Sacar el visto bueno de "${r.name}"? El Validador vuelve a quedar esperando.`)) return;
    try { await adminRevoke(r.id, 'validador'); setMsg(''); reload(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <>
      <BrainLoader />
      <div className="toolbar">
        <p className="muted">Los tests de los alumnos. Acá das el visto bueno de cada validación y cargás el costo por unidad cuando llega la cotización. {pendingGo > 0 && <strong>{pendingGo} esperan visto bueno.</strong>} {pendingCost > 0 && <strong>{pendingCost} esperan cotización.</strong>}</p>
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
          <select className="field" value={currency} onChange={(e) => setCurrency(e.target.value as 'ARS' | 'USD')}>
            <option value="ARS">Pesos</option>
            <option value="USD">Dólares</option>
          </select>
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
          {error ? `No pude leer la base: ${error}` : data ? `${data.count} documentos${data.updated_at ? ` · actualizado el ${new Date(data.updated_at).toLocaleDateString('es-AR')}` : ''}. Es lo que leen Genesis AI y los agentes.` : 'Cargando…'}
        </p>
        {state.busy && <p className="muted">Cargando {state.done} de {state.total}…</p>}
        {state.msg && <p className="muted" role="status">{state.msg}</p>}
      </div>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={pick} />
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => input.current?.click()} disabled={state.busy}>{data?.count ? 'Actualizar el cerebro' : 'Cargar el cerebro'}</button>
    </div>
  );
}
