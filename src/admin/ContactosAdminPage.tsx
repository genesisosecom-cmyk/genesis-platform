import { useMemo, useState, type FormEvent } from 'react';
import { useAsync } from '../lib/useAsync';
import { supabase, unwrap } from '../lib/supabase';
import { Field, Kpi, Modal, Pill, State } from './ui';
import { Selector } from '@/admin/campos/Selector';

// Contactos que brinda Genesis en el Test Builder: el equipo carga los datos de cada uno y ve
// quién reclamó qué contacto y cuándo. Tablas genesis_contactos y genesis_contactos_reclamos
// (migración 20261220220000_contactos_genesis; solo el equipo las lee directo).

type Contacto = {
  id: string; nombre: string; descripcion: string; orden: number; activo: boolean;
  contacto_nombre: string; telefono: string; email: string; direccion: string; notas: string; updated_at: string;
};
type Reclamo = {
  id: number; created_at: string; contacto_id: string; user_id: string;
  profiles: { full_name: string | null; email: string | null } | null;
};

const fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const tieneDatos = (c: Contacto) => Boolean(c.telefono || c.email || c.direccion);
const PERIODOS = [{ d: 7, label: '7 días' }, { d: 30, label: '30 días' }, { d: 0, label: 'Todo' }];

async function cargar() {
  const contactos = (unwrap(await supabase.from('genesis_contactos').select('*').order('orden')) ?? []) as Contacto[];
  const reclamos = (unwrap(await supabase.from('genesis_contactos_reclamos')
    .select('id, created_at, contacto_id, user_id, profiles(full_name, email)')
    .order('created_at', { ascending: false }).limit(2000)) ?? []) as unknown as Reclamo[];
  return { contactos, reclamos };
}

export default function ContactosAdminPage() {
  const { data, loading, error, reload } = useAsync(cargar, []);
  const [editar, setEditar] = useState<Contacto | null>(null);
  const [filtro, setFiltro] = useState('');
  const [buscar, setBuscar] = useState('');
  const [dias, setDias] = useState(30);
  const contactos = data?.contactos ?? [];
  const nombre = (id: string) => contactos.find((c) => c.id === id)?.nombre ?? id;

  const reclamos = useMemo(() => {
    const desde = dias ? Date.now() - dias * 86_400_000 : 0;
    const q = buscar.trim().toLowerCase();
    return (data?.reclamos ?? []).filter((r) =>
      (!filtro || r.contacto_id === filtro)
      && new Date(r.created_at).getTime() >= desde
      && (!q || `${r.profiles?.full_name ?? ''} ${r.profiles?.email ?? ''}`.toLowerCase().includes(q)));
  }, [data, filtro, buscar, dias]);
  const porContacto = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of data?.reclamos ?? []) m[r.contacto_id] = (m[r.contacto_id] ?? 0) + 1;
    return m;
  }, [data]);
  const alumnos = new Set((data?.reclamos ?? []).map((r) => r.user_id)).size;
  const faltan = contactos.filter((c) => c.activo && !tieneDatos(c));

  return (
    <>
      <div className="toolbar">
        <p className="muted">Los contactos que ven los alumnos en el Test Builder. Ven los datos recién al tocar Reclamar, y cada pedido queda acá con el alumno, el contacto y la fecha. Un contacto sin teléfono, mail ni dirección le aparece al alumno como "Muy pronto".</p>
      </div>
      <State loading={loading} error={error} empty={false}>
        <div className="kpis kpis--4">
          <Kpi label="Reclamos" value={(data?.reclamos.length ?? 0).toLocaleString('es-AR')} hint="Desde que se activó" />
          <Kpi label="Alumnos que pidieron" value={alumnos.toLocaleString('es-AR')} />
          <Kpi label="Contactos con datos" value={`${contactos.filter(tieneDatos).length} de ${contactos.length}`} tone={faltan.length ? 'warn' : 'ok'} hint={faltan.length ? `Faltan: ${faltan.map((c) => c.nombre).join(', ')}` : 'Todos cargados'} />
          <Kpi label="El más pedido" value={Object.keys(porContacto).length ? nombre(Object.entries(porContacto).sort((a, b) => b[1] - a[1])[0][0]) : '—'} />
        </div>

        <h3 className="section-title">Contactos</h3>
        <div className="glass table-wrap">
          <table className="table">
            <thead><tr><th>Contacto</th><th>Datos</th><th>Reclamos</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {contactos.map((c) => (
                <tr key={c.id}>
                  <td><div className="cell-main">{c.nombre}</div><div className="cell-sub">{c.descripcion}</div></td>
                  <td>
                    {tieneDatos(c) ? (
                      <>
                        <div className="cell-main">{c.contacto_nombre || '—'}</div>
                        <div className="cell-sub">{[c.telefono, c.email, c.direccion].filter(Boolean).join(' · ')}</div>
                      </>
                    ) : <span className="muted">Sin cargar</span>}
                  </td>
                  <td>{porContacto[c.id] ?? 0}</td>
                  <td>{!c.activo ? <Pill tone="muted">Oculto</Pill> : tieneDatos(c) ? <Pill tone="ok">Visible</Pill> : <Pill tone="warn">Muy pronto</Pill>}</td>
                  <td><button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditar(c)}>Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="toolbar" style={{ marginTop: 24 }}>
          <h3 className="section-title" style={{ margin: 0 }}>Quién pidió qué</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="field" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar alumno" aria-label="Buscar alumno" style={{ width: 200 }} />
            <Selector className="field" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Contacto" style={{ width: 'auto' }}>
              <option value="">Todos los contactos</option>
              {contactos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Selector>
            <div className="seg">
              {PERIODOS.map((p) => (
                <button key={p.d} type="button" aria-pressed={dias === p.d} className={`seg__opt${dias === p.d ? ' is-on' : ''}`} onClick={() => setDias(p.d)}>{p.label}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="glass table-wrap">
          <table className="table">
            <thead><tr><th>Alumno</th><th>Contacto</th><th>Fecha y hora</th></tr></thead>
            <tbody>
              {reclamos.length ? reclamos.map((r) => (
                <tr key={r.id}>
                  <td><div className="cell-main">{r.profiles?.full_name || '—'}</div><div className="cell-sub">{r.profiles?.email || ''}</div></td>
                  <td>{nombre(r.contacto_id)}</td>
                  <td>{fecha(r.created_at)}</td>
                </tr>
              )) : (
                <tr><td colSpan={3} className="muted">Nadie pidió contactos con este filtro.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </State>
      {editar && <EditarContacto c={editar} onClose={() => setEditar(null)} onSaved={() => { setEditar(null); reload(); }} />}
    </>
  );
}

function EditarContacto({ c, onClose, onSaved }: { c: Contacto; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({
    nombre: c.nombre, descripcion: c.descripcion, contacto_nombre: c.contacto_nombre, telefono: c.telefono,
    email: c.email, direccion: c.direccion, notas: c.notas, activo: c.activo,
  });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    setError('');
    const uid = (await supabase.auth.getSession()).data.session?.user.id ?? null;
    const limpio = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : x]));
    const { error: err } = await supabase.from('genesis_contactos').update({ ...limpio, updated_at: new Date().toISOString(), updated_by: uid }).eq('id', c.id);
    setGuardando(false);
    if (err) return setError(err.message);
    onSaved();
  };

  return (
    <Modal title={`Editar contacto · ${c.nombre}`} onClose={onClose}>
      <form className="aform" onSubmit={submit}>
        <Field label="Nombre en la lista"><input className="field" value={v.nombre} onChange={set('nombre')} required maxLength={60} /></Field>
        <Field label="Quién atiende"><input className="field" value={v.contacto_nombre} onChange={set('contacto_nombre')} maxLength={80} placeholder="Nombre de la persona o empresa" /></Field>
        <Field label="Para qué sirve (lo ve el alumno antes de reclamar)" full><input className="field" value={v.descripcion} onChange={set('descripcion')} maxLength={140} /></Field>
        <Field label="Teléfono o WhatsApp"><input className="field" value={v.telefono} onChange={set('telefono')} maxLength={40} placeholder="+54 9 11 …" /></Field>
        <Field label="Mail"><input className="field" type="email" value={v.email} onChange={set('email')} maxLength={120} /></Field>
        <Field label="Dirección" full><input className="field" value={v.direccion} onChange={set('direccion')} maxLength={200} /></Field>
        <Field label="Notas para el alumno" full><textarea className="field" rows={3} value={v.notas} onChange={set('notas')} maxLength={600} placeholder="Por ejemplo: decile que venís de Genesis" /></Field>
        <label className="afield afield--full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={v.activo} onChange={(e) => setV((x) => ({ ...x, activo: e.target.checked }))} />
          <span>Mostrar este contacto a los alumnos</span>
        </label>
        {error && <p className="login__error afield--full">{error}</p>}
        <div className="aform__actions afield--full">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn--primary" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Modal>
  );
}
