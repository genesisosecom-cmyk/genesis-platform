import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, unwrap } from '../../lib/supabase';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime, relativeTime } from '../../lib/format';
import { useAuth } from '../../auth/AuthContext';
import { Kpi, Pill, State } from '../ui';
import { useLaunchPicker } from '../leads/LeadsPage';

/**
 * Pre-venta por WhatsApp API: los leads que tocaron «Quiero un sistema» en el mensaje de las
 * 21:00 de la nutrición. Llegan solos por el webhook de GHL (ingest/preventa).
 */

type Estado = 'nuevo' | 'contactado' | 'agendado' | 'descartado';

interface PreventaRow {
  id: string;
  launch_id: string | null;
  ghl_contact_id: string | null;
  lead_id: string | null;
  lead_launch_id: string | null;
  nombre: string;
  telefono: string | null;
  email: string | null;
  dia: string;
  respuestas: string;
  veces: number;
  estado: Estado;
  notas: string;
  atendido_por: string | null;
  created_at: string;
  last_at: string;
}

const ESTADOS: { id: Estado; label: string; tone: 'accent' | 'muted' | 'ok' | 'warn' }[] = [
  { id: 'nuevo', label: 'Sin contactar', tone: 'accent' },
  { id: 'contactado', label: 'Contactado', tone: 'muted' },
  { id: 'agendado', label: 'Agendó llamada', tone: 'ok' },
  { id: 'descartado', label: 'Descartado', tone: 'warn' },
];

/** Las respuestas de la nutrición, en palabras (sale de los tags de GHL). */
const RESPUESTAS: Record<string, string> = {
  'cl15-esc-cero': 'Todavía no arrancó',
  'cl15-esc-testeo': 'Testeó sin resultado',
  'cl15-esc-vende': 'Ya vende',
  'cl15-crit-no': 'No sabe por qué no funcionaron sus productos',
  'cl15-crit-medio': 'Sabe más o menos por qué no funcionaron',
  'cl15-crit-sin-testear': 'Todavía no testeó',
  'cl15-mg-nada': 'Le queda casi nada por venta',
  'cl15-mg-medio': 'Sabe más o menos cuánto le queda',
  'cl15-mg-nose': 'No sabe cuánto le queda por venta',
  'cl15-mes-nose': 'No sabe cuánto vende el mes que viene',
  'cl15-mes-medio': 'Sabe más o menos cuánto vende el mes que viene',
  'cl15-mes-si': 'Sabe cuánto vende el mes que viene',
  'cl15-sus-no': 'Cree que en Argentina no se suscriben',
  'cl15-sus-puede': 'Cree que puede ser que se suscriban',
  'cl15-sus-si': 'Cree que sí se suscriben',
  'cl15-quiere-producto': 'Quiere su primer producto',
  'cl15-quiere-estable': 'Quiere vender estable',
  'cl15-quiere-escalar': 'Quiere escalar su marca',
};

const respuestas = (tags: string) =>
  tags
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .map((t) => RESPUESTAS[t])
    .filter(Boolean) as string[];

const waLink = (tel: string | null) => (tel ? `https://wa.me/${tel}` : null);
const ghlLink = (id: string | null) =>
  id ? `https://app.gohighlevel.com/v2/location/YtnTFZNymYphWgqoSQQG/contacts/detail/${id}` : null;

async function load(launchId: string) {
  return unwrap(
    await supabase.from('wa_preventa').select('*').eq('launch_id', launchId).order('created_at', { ascending: false }),
  ) as PreventaRow[];
}

export default function PreventaWaPage() {
  const { launches, launchId } = useLaunchPicker();
  return (
    <State loading={launches.loading} error={launches.error} empty={!launchId}>
      {launchId && <List key={launchId} launchId={launchId} />}
    </State>
  );
}

function List({ launchId }: { launchId: string }) {
  const { data, loading, error, reload } = useAsync(() => load(launchId), [launchId]);
  useLiveReload([{ table: 'wa_preventa', filter: `launch_id=eq.${launchId}` }], reload, { delayMs: 800 });
  const [filtro, setFiltro] = useState<Estado | 'todos'>('todos');
  const rows = data ?? [];
  const count = (e: Estado) => rows.filter((r) => r.estado === e).length;
  const shown = useMemo(() => (filtro === 'todos' ? rows : rows.filter((r) => r.estado === filtro)), [rows, filtro]);

  return (
    <>
      <p className="muted" style={{ marginTop: 0, marginBottom: 20, maxWidth: 760 }}>
        Leads que tocaron «Quiero un sistema» en el mensaje de las 21:00 del WhatsApp API. Llegan solos desde GHL:
        escribiles por WhatsApp, pasales el sistema que necesitan y llevalos a la llamada.
      </p>
      <div className="kpis kpis--4" style={{ marginBottom: 20 }}>
        <Kpi label="Pidieron un sistema" value={rows.length} />
        <Kpi label="Sin contactar" value={count('nuevo')} tone={count('nuevo') ? 'warn' : undefined} />
        <Kpi label="Contactados" value={count('contactado')} />
        <Kpi label="Agendaron llamada" value={count('agendado')} tone="ok" />
      </div>
      <div className="toolbar">
        <div className="chips">
          {([['todos', 'Todos'], ...ESTADOS.map((e) => [e.id, e.label])] as [Estado | 'todos', string][]).map(([id, label]) => (
            <button key={id} type="button" className={`chip${filtro === id ? ' is-active' : ''}`} onClick={() => setFiltro(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="toolbar__right"><button className="btn btn--ghost" onClick={reload}>Actualizar</button></div>
      </div>
      <State
        loading={loading}
        error={error}
        empty={!shown.length}
        emptyState={{
          title: rows.length ? 'No hay leads con este estado' : 'Todavía nadie pidió un sistema',
          text: rows.length ? undefined : 'El mensaje sale todas las noches a las 21:00, del miércoles 9 al lunes 14. Los que toquen el botón aparecen acá al instante.',
        }}
      >
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr><th>Lead</th><th>Contacto</th><th>Pidió</th><th>Lo que respondió en la semana</th><th>Estado</th><th>Notas</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => <Row key={r.id} row={r} onChanged={reload} />)}
            </tbody>
          </table>
        </div>
      </State>
    </>
  );
}

function Row({ row: r, onChanged }: { row: PreventaRow; onChanged: () => void }) {
  const { profile } = useAuth();
  const [notas, setNotas] = useState(r.notas);
  const [saving, setSaving] = useState(false);
  const resp = respuestas(r.respuestas);
  const estado = ESTADOS.find((e) => e.id === r.estado) ?? ESTADOS[0];

  const save = async (patch: Partial<PreventaRow>) => {
    setSaving(true);
    try {
      unwrap(await supabase.from('wa_preventa').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', r.id));
      onChanged();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr>
      <td>
        <div className="cell-main">{r.nombre || 'Sin nombre'}</div>
        <div className="cell-sub">
          {r.lead_launch_id ? <Link to={`/admin/leads/${r.lead_launch_id}`}>Ver ficha del lead</Link> : 'No está en la base de leads'}
          {ghlLink(r.ghl_contact_id) && <> · <a href={ghlLink(r.ghl_contact_id)!} target="_blank" rel="noreferrer">GHL</a></>}
        </div>
      </td>
      <td>
        {r.telefono ? <a href={waLink(r.telefono)!} target="_blank" rel="noreferrer">+{r.telefono}</a> : <span className="muted">Sin teléfono</span>}
        <div className="cell-sub">{r.email ?? 'Sin email'}</div>
      </td>
      <td>
        <div className="cell-main" title={fmtDateTime(r.created_at)}>{relativeTime(r.created_at)}</div>
        <div className="cell-sub">{r.dia ? `Noche del ${r.dia}` : ''}{r.veces > 1 ? ` · lo tocó ${r.veces} veces` : ''}</div>
      </td>
      <td style={{ maxWidth: 280 }}>
        {resp.length ? <div className="cell-sub" style={{ display: 'grid', gap: 2 }}>{resp.map((x) => <span key={x}>{x}</span>)}</div> : <span className="muted">Sin respuestas</span>}
      </td>
      <td>
        <div style={{ marginBottom: 6 }}><Pill tone={estado.tone}>{estado.label}</Pill></div>
        <select
          className="field field--select"
          value={r.estado}
          disabled={saving}
          onChange={(e) => save({ estado: e.target.value as Estado, atendido_por: r.atendido_por ?? (profile?.full_name || profile?.email) ?? null })}
          aria-label="Estado"
        >
          {ESTADOS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        {r.atendido_por && <div className="cell-sub">Lo tomó {r.atendido_por}</div>}
      </td>
      <td style={{ minWidth: 220 }}>
        <textarea
          className="field"
          rows={2}
          value={notas}
          placeholder="Qué sistema le pasaste, qué necesita…"
          onChange={(e) => setNotas(e.target.value)}
          onBlur={() => notas !== r.notas && save({ notas })}
        />
      </td>
    </tr>
  );
}
