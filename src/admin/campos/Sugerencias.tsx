/**
 * Campo de texto libre con sugerencias, en lugar de <input list> + <datalist>.
 * Se usa igual que un input: value, onChange(e) con e.target.value. Se puede escribir cualquier cosa.
 */
import { useState, type ChangeEvent } from 'react';
import { Autocomplete } from '@base-ui/react/autocomplete';
import './campos.css';

interface SugerenciasProps {
  opciones: readonly string[];
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function Sugerencias({ opciones, value, onChange, className = 'field', placeholder, disabled, autoFocus }: SugerenciasProps) {
  const [abierto, setAbierto] = useState(false);
  const items = [...new Set(opciones)];
  // Con un valor ya elegido se ven todas, para poder cambiarlo; al escribir, solo las que coinciden.
  const elegido = items.includes(value);
  return (
    <Autocomplete.Root items={items} value={value} disabled={disabled} openOnInputClick open={abierto} onOpenChange={setAbierto} mode={elegido ? 'none' : 'list'}
      onValueChange={(v) => { const t = { value: v }; onChange({ target: t, currentTarget: t } as unknown as ChangeEvent<HTMLInputElement>); }}>
      <Autocomplete.Input className={className} placeholder={placeholder} autoFocus={autoFocus}
        // Escape cierra solo las sugerencias, sin borrar lo escrito ni cerrar la ventana.
        onKeyDownCapture={(e) => { if (e.key === 'Escape' && abierto) { e.stopPropagation(); setAbierto(false); } }} />
      <Autocomplete.Portal>
        <Autocomplete.Positioner className="flota flota--pegada" sideOffset={6} align="start" collisionPadding={12} onClick={(e) => e.stopPropagation()}>
          <Autocomplete.Popup className="lista lista--sugerencias vidrio">
            <Autocomplete.List className="lista__items">
              {(o: string) => <Autocomplete.Item key={o} value={o} className="lista__item"><span className="lista__texto">{o}</span></Autocomplete.Item>}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
