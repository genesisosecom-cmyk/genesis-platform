/**
 * Desplegable del admin. Se usa igual que un <select>: value, onChange(e) con e.target.value y <option> adentro.
 * En la compu abre una lista debajo del campo; en el celular, una hoja desde abajo.
 */
import { Children, Fragment, isValidElement, useState, type ChangeEvent, type CSSProperties, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { Select } from '@base-ui/react/select';
import { useAngosto } from '../charts/aura';
import './campos.css';

interface Opcion { value: string; label: ReactNode; texto: string; disabled?: boolean; grupo?: string }

const aTexto = (n: ReactNode): string => (n === null || n === undefined || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(aTexto).join('') : isValidElement<{ children?: ReactNode }>(n) ? aTexto(n.props.children) : String(n));

/** Lee los <option> y <optgroup> que vienen como hijos. */
function leer(hijos: ReactNode, grupo?: string): Opcion[] {
  return Children.toArray(hijos).flatMap((h): Opcion[] => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean; hidden?: boolean }>(h)) return [];
    if (h.type === Fragment) return leer(h.props.children, grupo);
    if (h.type === 'optgroup') return leer(h.props.children, h.props.label);
    if (h.type !== 'option' || h.props.hidden) return [];
    const texto = aTexto(h.props.children).trim();
    return [{ value: String(h.props.value ?? texto), label: h.props.children, texto, disabled: h.props.disabled, grupo }];
  });
}

export interface SelectorProps {
  value: string | number | undefined;
  onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
  title?: string;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  onBlur?: (e: FocusEvent<HTMLElement>) => void;
  'aria-label'?: string;
}

export function Selector({ value, onChange, children, className = 'field', style, id, title, disabled, required, autoFocus, onClick, onBlur, 'aria-label': aria }: SelectorProps) {
  const [abierto, setAbierto] = useState(false);
  const angosto = useAngosto();
  const opciones = leer(children);
  const v = String(value ?? '');
  // Igual que el <select>: si el valor no está en la lista, se ve la primera opción.
  const actual = opciones.find((o) => o.value === v) ?? opciones[0];
  const grupos = opciones.reduce<{ grupo?: string; items: Opcion[] }[]>((a, o) => {
    if (a.length && a[a.length - 1].grupo === o.grupo) a[a.length - 1].items.push(o); else a.push({ grupo: o.grupo, items: [o] });
    return a;
  }, []);
  const item = (o: Opcion) => (
    <Select.Item key={o.value} value={o.value} label={o.texto} disabled={o.disabled} className="lista__item">
      <Select.ItemText className="lista__texto">{o.label}</Select.ItemText>
      <Select.ItemIndicator className="lista__tilde" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg></Select.ItemIndicator>
    </Select.Item>
  );
  return (
    <Select.Root
      value={actual?.value ?? ''} open={abierto} onOpenChange={setAbierto} modal={angosto} disabled={disabled} required={required}
      onValueChange={(n) => { const t = { value: String(n ?? '') }; onChange({ target: t, currentTarget: t } as unknown as ChangeEvent<HTMLSelectElement>); }}
    >
      <Select.Trigger id={id} title={title} style={style} className={`${className} sel`} aria-label={aria} autoFocus={autoFocus} onClick={onClick} onBlur={onBlur}>
        <span className={`sel__texto${actual && !actual.value ? ' is-vacio' : ''}`}>{actual?.label}</span>
      </Select.Trigger>
      <Select.Portal>
        {angosto && <Select.Backdrop className="hoja__fondo" />}
        <Select.Positioner className="flota" sideOffset={6} alignItemWithTrigger={false} align="start" collisionPadding={12} onClick={(e) => e.stopPropagation()}
          // Escape cierra solo la lista, no la ventana que está atrás.
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAbierto(false); } }}>
          <Select.Popup className="lista vidrio">
            {angosto && aria && <p className="hoja__titulo">{aria}</p>}
            <Select.List className="lista__items">
              {grupos.map((g, i) => (g.grupo ? <Select.Group key={i}><Select.GroupLabel className="lista__grupo">{g.grupo}</Select.GroupLabel>{g.items.map(item)}</Select.Group> : <Fragment key={i}>{g.items.map(item)}</Fragment>))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
