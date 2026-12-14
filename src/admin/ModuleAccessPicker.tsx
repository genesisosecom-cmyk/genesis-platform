import { useContent } from '../content/ContentContext';

export interface ModuleAccessValue {
  /** false = acceso completo (todos los módulos, también los que se carguen después). */
  restricted: boolean;
  /** Módulos habilitados cuando el acceso es restringido. */
  picked: string[];
}

export const FULL_ACCESS: ModuleAccessValue = { restricted: false, picked: [] };

/** Elige entre acceso completo y acceso restringido a algunos módulos del campus. */
export default function ModuleAccessPicker({ value, onChange }: { value: ModuleAccessValue; onChange: (v: ModuleAccessValue) => void }) {
  const { modules } = useContent();
  const { restricted, picked } = value;
  const toggle = (id: string) =>
    onChange({ restricted, picked: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id] });

  return (
    <div className="afield--full">
      <div className="role-pick">
        <button type="button" className={`chip${!restricted ? ' is-active' : ''}`} onClick={() => onChange({ restricted: false, picked })}>Acceso completo</button>
        <button type="button" className={`chip${restricted ? ' is-active' : ''}`} onClick={() => onChange({ restricted: true, picked })}>Acceso restringido</button>
      </div>
      <p className="muted aform__note">
        {restricted
          ? 'Ve solo los módulos tildados. Los módulos que se carguen más adelante no le aparecen hasta que se los tildes.'
          : 'Ve todos los módulos del campus, también los que se carguen más adelante.'}
      </p>
      {restricted && (
        <ul className="mini-list">
          {modules.map((m) => (
            <li key={m.id}>
              <label className="mini-list__item" style={{ cursor: 'pointer' }}>
                <span>
                  <input type="checkbox" checked={picked.includes(m.id)} onChange={() => toggle(m.id)} style={{ marginRight: 8 }} />
                  {String(m.number).padStart(2, '0')} · {m.title}
                </span>
                <span className="muted">{m.lessons.length} clases</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pide confirmación si el acceso es restringido y no tiene ningún módulo tildado. */
export function confirmEmptyAccess(v: ModuleAccessValue) {
  return !v.restricted || v.picked.length > 0 || window.confirm('No tildaste ningún módulo: no va a ver ningún contenido del campus. ¿Seguir igual?');
}
