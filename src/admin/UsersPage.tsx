import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAsync } from '../lib/useAsync';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { fetchAllProgress, fetchClients, fetchForms, fetchModuleAccess, fetchProfiles, fetchResponses, setModuleAccess } from './api';
import { summarizeProgress } from '../progress/ProgressContext';
import { Field, Modal, Pill, State } from './ui';
import ProgressBar from '../components/ProgressBar';
import { fmtDate, fmtDateTime, relativeTime } from '../lib/format';
import type { Profile } from '../lib/types';
import type { Module } from '../data/content';
import { adminUsers, type TempCredentials } from '../lib/adminUsers';
import { useContent } from '../content/ContentContext';
import ModuleAccessPicker, { FULL_ACCESS, confirmEmptyAccess, type ModuleAccessValue } from './ModuleAccessPicker';
import { fetchOnboardings, onboardingState, type OnboardingRow } from '../onboarding/api';
import { LinkClientModal } from './onboarding/AccessModals';
import type { Client } from '../lib/types';

const load = () => Promise.all([fetchProfiles(), fetchAllProgress(), fetchResponses(), fetchClients(), fetchForms(), fetchOnboardings(), fetchModuleAccess()]);

export default function UsersPage() {
  const { modules } = useContent();
  const { data, loading, error, reload } = useAsync(load, []);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  // ?u=<id> abre directo la cuenta (lo usa la ficha de Personas).
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get('u'));

  const [profiles = [], progress = [], responses = [], clients = [], forms = [], onboardings = [], access = []] = data ?? [];
  const q = query.trim().toLowerCase();
  const rows = profiles
    .filter((p) => !q || `${p.full_name} ${p.email}`.toLowerCase().includes(q))
    .map((p) => {
      const allowed = access.filter((a) => a.user_id === p.id).map((a) => a.module_id);
      return {
      profile: p,
      allowed,
      // El avance se mide sobre los módulos que puede ver.
      summary: summarizeProgress(progress.filter((r) => r.user_id === p.id), visibleModules(p, allowed, modules)),
      responses: responses.filter((r) => r.user_id === p.id || r.respondent_email.toLowerCase() === p.email.toLowerCase()),
      client: clients.find((c) => c.profile_id === p.id),
      onboarding: onboardings.find((o) => o.user_id === p.id),
      };
    });
  const current = rows.find((r) => r.profile.id === selected);

  return (
    <>
      <div className="toolbar">
        <input className="field field--search" type="search" placeholder="Buscar usuario…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn btn--primary" onClick={() => setCreating(true)}>+ Nuevo usuario</button>
      </div>

      <State loading={loading} error={error} empty={!profiles.length} emptyState={{ title: 'Todavía no hay usuarios', text: 'Creá alumnos y admins con una contraseña temporal para que entren al campus.', action: { label: 'Nuevo usuario', onClick: () => setCreating(true) } }}>
        <div className="glass table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Avance</th>
                <th>Lecciones</th>
                <th>Onboarding</th>
                <th>Formularios</th>
                <th>Última actividad</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ profile: p, allowed, summary, responses: rs, client, onboarding }) => (
                <tr key={p.id} className="table__row" onClick={() => setSelected(p.id)}>
                  <td>
                    <div className="cell-main">{p.full_name || '—'} {p.role === 'superadmin' && <Pill tone="accent">Admin</Pill>}</div>
                    <div className="cell-sub">
                      {p.email}
                      {p.role === 'member' && p.modules_restricted && <> · <Pill tone="warn">Acceso restringido · {allowed.length} módulo{allowed.length === 1 ? '' : 's'}</Pill></>}
                      {client ? ` · Cliente: ${client.program ?? client.full_name}` : p.role === 'member' && <> · <Pill tone="warn">Sin ficha de cliente</Pill></>}
                    </div>
                  </td>
                  <td className="cell-progress">
                    <span>{summary.overallPercent}%</span>
                    <ProgressBar percent={summary.overallPercent} />
                  </td>
                  <td>{summary.completedCount}/{summary.totalLessons}</td>
                  <td><OnboardingPill row={onboarding} /></td>
                  <td>{rs.length}</td>
                  <td>{relativeTime(p.last_seen_at)}</td>
                  <td><StatusPill profile={p} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </State>

      {creating && <CreateUserModal onClose={() => setCreating(false)} onCreated={reload} />}
      {current && (
        <UserDetail
          row={current}
          clients={clients}
          formTitle={(id) => forms.find((f) => f.id === id)?.title ?? '—'}
          onClose={() => { setSelected(null); if (params.has('u')) setParams({}, { replace: true }); }}
          onChanged={reload}
        />
      )}
    </>
  );
}

/** Módulos que ve un usuario: todos, o solo los habilitados si tiene el acceso restringido. */
function visibleModules(p: Profile, allowed: string[], modules: Module[]) {
  if (!p.modules_restricted || p.role === 'superadmin') return modules;
  return modules.filter((m) => allowed.includes(m.id));
}

function OnboardingPill({ row }: { row?: OnboardingRow }) {
  const st = onboardingState(row);
  if (st === 'completo') return row!.reviewed ? <Pill tone="ok">Enviado</Pill> : <Pill tone="accent">Sin leer</Pill>;
  if (st === 'en_curso') return <Pill tone="muted">En curso</Pill>;
  return <span className="muted">—</span>;
}

function StatusPill({ profile: p }: { profile: Profile }) {
  if (!p.active) return <Pill tone="muted">Sin acceso</Pill>;
  if (p.must_change_password) return <Pill tone="accent">Clave temporal</Pill>;
  return <Pill tone="ok">Activo</Pill>;
}

/** Muestra el email y la contraseña temporal con botón de copiar. */
export function CredentialsCard({ creds, name, onboarding = true }: { creds: TempCredentials; name?: string; /** Suma al mensaje el link al formulario de onboarding. */ onboarding?: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = window.location.origin;
  const text = `¡Hola${name ? ` ${name.split(' ')[0]}` : ''}! Ya tenés acceso a Genesis.\n\nIngresá en: ${url}\nEmail: ${creds.email}\nContraseña temporal: ${creds.password}\n\nAl ingresar te va a pedir que elijas una contraseña nueva.${onboarding ? `\n\nPrimer paso: completá tu formulario de onboarding (${url}/onboarding). Hacé hoy los pasos marcados con ⚡ y el resto en los próximos 3 días; tu avance se guarda solo.` : ''}`;

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="creds">
      <dl className="creds__box">
        <dt>Ingreso</dt><dd>{url}</dd>
        <dt>Email</dt><dd>{creds.email}</dd>
        <dt>Contraseña</dt><dd>{creds.password}</dd>
      </dl>
      <p className="creds__timer">
        No vence. Al ingresar se le pide elegir una contraseña nueva.
      </p>
      <button type="button" className="btn btn--primary btn--lg" onClick={copy}>
        {copied ? '¡Datos copiados!' : 'Copiar datos de acceso'}
      </button>
    </div>
  );
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'superadmin'>('member');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [creds, setCreds] = useState<TempCredentials | null>(null);
  const [access, setAccess] = useState<ModuleAccessValue>(FULL_ACCESS);
  const [accessError, setAccessError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (role === 'member' && !confirmEmptyAccess(access)) return;
    setSaving(true);
    setError('');
    try {
      const result = await adminUsers<TempCredentials>({ action: 'create', email, full_name: fullName, role });
      if (role === 'member' && access.restricted) {
        await setModuleAccess(result.id, true, access.picked).catch((err: Error) =>
          setAccessError(`El usuario se creó con acceso completo: no se pudo guardar el acceso restringido (${err.message}). Cambialo desde su ficha.`),
        );
      }
      setCreds(result);
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (creds) {
    return (
      <Modal title={`Usuario creado: ${fullName || creds.email}`} onClose={onClose}>
        {accessError && <p className="login__error">{accessError}</p>}
        <CredentialsCard creds={creds} name={fullName} onboarding={role === 'member'} />
      </Modal>
    );
  }

  return (
    <Modal title="Nuevo usuario" onClose={onClose}>
      <form className="aform" onSubmit={submit}>
        <Field label="Nombre y apellido" full><input className="field" value={fullName} onChange={(e) => setFullName(e.target.value)} required autoFocus /></Field>
        <Field label="Email" full><input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label="Tipo de cuenta" full>
          <div className="role-pick">
            <button type="button" className={`chip${role === 'member' ? ' is-active' : ''}`} onClick={() => setRole('member')}>Miembro del campus</button>
            <button type="button" className={`chip${role === 'superadmin' ? ' is-active' : ''}`} onClick={() => setRole('superadmin')}>Admin</button>
          </div>
        </Field>
        {role === 'member' && (
          <div className="afield afield--full">
            <span className="afield__label">Acceso a los módulos</span>
            <ModuleAccessPicker value={access} onChange={setAccess} />
          </div>
        )}
        <p className="muted aform__note afield--full">Se genera una contraseña temporal que no vence. En el primer ingreso se le pide elegir una propia. Si existe un cliente con el mismo email, se vincula automáticamente.</p>
        {error && <p className="login__error afield--full">{error}</p>}
        <div className="aform__actions afield--full">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn--primary" disabled={saving}>{saving ? 'Creando…' : 'Crear usuario'}</button>
        </div>
      </form>
    </Modal>
  );
}

interface Row {
  profile: Profile;
  allowed: string[];
  summary: ReturnType<typeof summarizeProgress>;
  responses: Awaited<ReturnType<typeof fetchResponses>>;
  client?: Client;
  onboarding?: OnboardingRow;
}

function UserDetail({ row, clients, formTitle, onClose, onChanged }: { row: Row; clients: Client[]; formTitle: (id: string) => string; onClose: () => void; onChanged: () => void }) {
  const { profile: me } = useAuth();
  const { profile: p, summary, responses, client, onboarding } = row;
  const [linking, setLinking] = useState(false);
  const [msg, setMsg] = useState('');
  const isMe = me?.id === p.id;

  const update = async (patch: Partial<Profile>) => {
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id);
    setMsg(error ? error.message : 'Guardado');
    onChanged();
  };

  const [creds, setCreds] = useState<TempCredentials | null>(null);
  const [busy, setBusy] = useState(false);

  const resetPassword = async () => {
    if (!window.confirm(`¿Generar una contraseña temporal nueva para ${p.full_name || p.email}? La actual deja de funcionar.`)) return;
    setBusy(true);
    try {
      setCreds(await adminUsers<TempCredentials>({ action: 'reset_temp_password', user_id: p.id }));
      setMsg('');
      onChanged();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeUser = async () => {
    if (!window.confirm(`¿Eliminar a ${p.full_name || p.email}? Se borra su cuenta y su progreso. Sus respuestas a formularios y su ficha de cliente se conservan. No se puede deshacer.`)) return;
    setBusy(true);
    try {
      await adminUsers({ action: 'delete', user_id: p.id });
      onChanged();
      onClose();
    } catch (err) {
      setMsg((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={p.full_name || p.email} onClose={onClose} wide>
      <div className="detail-meta">
        <span>{p.email}</span>
        <span>Alta: {fmtDate(p.created_at)}</span>
        <span>Última actividad: {relativeTime(p.last_seen_at)}</span>
        <StatusPill profile={p} />
        {client ? (
          <Link className="link" to={`/admin/clientes/${client.id}`}>Ver ficha de cliente →</Link>
        ) : (
          p.role === 'member' && <button className="btn btn--primary btn--sm" onClick={() => setLinking(true)}>Vincular a un cliente</button>
        )}
      </div>

      <h3 className="section-title">Onboarding</h3>
      {onboarding ? (
        <div className="mini-list__item">
          <span>
            Formulario de onboarding <OnboardingPill row={onboarding} />
            <span className="muted"> · actualizado {relativeTime(onboarding.updated_at)}</span>
          </span>
          <Link className="btn btn--ghost btn--sm" to={`/admin/onboarding/${p.id}`}>Ver respuestas</Link>
        </div>
      ) : (
        <p className="muted">Todavía no empezó el formulario de onboarding.</p>
      )}
      {linking && <LinkClientModal profile={p} clients={clients} onClose={() => setLinking(false)} onDone={onChanged} />}

      <h3 className="section-title">Avance · {summary.overallPercent}%</h3>
      <div className="list">
        {summary.perModule.map((m) => (
          <div key={m.module.id} className="row row--static">
            <span className="row__num">{String(m.module.number).padStart(2, '0')}</span>
            <div className="row__body">
              <div className="row__head"><span>{m.module.title}</span><span className="muted">{m.done}/{m.total}</span></div>
              <ProgressBar percent={m.percent} />
            </div>
          </div>
        ))}
      </div>

      {p.role === 'member' && <ModuleAccess key={`${p.id}-${p.modules_restricted}-${row.allowed.join()}`} profile={p} allowed={row.allowed} onChanged={onChanged} />}

      <h3 className="section-title">Formularios respondidos ({responses.length})</h3>
      {responses.length === 0 && <p className="muted">Todavía no respondió formularios.</p>}
      <ul className="mini-list">
        {responses.map((r) => (
          <li key={r.id}>
            <Link to={`/admin/respuestas/${r.id}`} className="mini-list__item">
              <span>{r.slot_label ?? formTitle(r.form_id)}</span>
              <span className="muted">{fmtDateTime(r.submitted_at)}</span>
            </Link>
          </li>
        ))}
      </ul>

      <h3 className="section-title">Acceso</h3>
      <div className="aform__actions aform__actions--start">
        <button className="btn btn--ghost" disabled={isMe} onClick={() => update({ active: !p.active })}>
          {p.active ? 'Quitar acceso' : 'Dar acceso'}
        </button>
        <button className="btn btn--ghost" disabled={isMe} onClick={() => update({ role: p.role === 'superadmin' ? 'member' : 'superadmin' })}>
          {p.role === 'superadmin' ? 'Quitar admin' : 'Hacer admin'}
        </button>
        <button className="btn btn--ghost" disabled={busy} onClick={resetPassword}>Generar contraseña temporal</button>
        <button className="btn btn--ghost btn--danger" disabled={isMe || busy} onClick={removeUser}>Eliminar usuario</button>
        {msg && <span className="muted">{msg}</span>}
      </div>
      {creds && (
        <>
          <h3 className="section-title">Nuevos datos de acceso</h3>
          <CredentialsCard creds={creds} name={p.full_name} onboarding={p.role === 'member'} />
        </>
      )}
    </Modal>
  );
}

/** Acceso completo o restringido a algunos módulos del campus. */
function ModuleAccess({ profile: p, allowed, onChanged }: { profile: Profile; allowed: string[]; onChanged: () => void }) {
  const [value, setValue] = useState<ModuleAccessValue>({ restricted: p.modules_restricted, picked: allowed });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const dirty =
    value.restricted !== p.modules_restricted || (value.restricted && [...value.picked].sort().join() !== [...allowed].sort().join());

  const save = async () => {
    if (!confirmEmptyAccess(value)) return;
    setSaving(true);
    setMsg('');
    try {
      await setModuleAccess(p.id, value.restricted, value.restricted ? value.picked : []);
      setMsg('Guardado');
      onChanged();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <h3 className="section-title">Acceso a los módulos</h3>
      <ModuleAccessPicker value={value} onChange={setValue} />
      <div className="aform__actions aform__actions--start">
        <button className="btn btn--primary btn--sm" disabled={!dirty || saving} onClick={save}>{saving ? 'Guardando…' : 'Guardar acceso'}</button>
        {msg && <span className="muted">{msg}</span>}
      </div>
    </>
  );
}
