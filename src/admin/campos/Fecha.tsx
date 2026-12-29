/**
 * Selector de fecha del admin. Se usa igual que un <input> de fecha y guarda lo mismo:
 * date = 2026-12-29 · datetime-local = 2026-12-29T19:30 · time = 19:30 · month = 2026-12.
 */
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { Popover } from '@base-ui/react/popover';
import { useAngosto } from '../charts/aura';
import { Selector } from './Selector';
import './campos.css';

export type TipoFecha = 'date' | 'datetime-local' | 'time' | 'month';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const p2 = (n: number) => String(n).padStart(2, '0');
const clave = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const deClave = (k: string) => { const [a, m, d] = k.split('-').map(Number); return new Date(a, m - 1, d || 1); };
const sumar = (k: string, dias: number) => { const d = deClave(k); d.setDate(d.getDate() + dias); return clave(d); };
/** Mismo día en otro mes; el 31 cae en el último día si ese mes es más corto. */
const otroMes = (k: string, n: number) => { const d = deClave(k); const fin = new Date(d.getFullYear(), d.getMonth() + n + 1, 0); return clave(new Date(fin.getFullYear(), fin.getMonth(), Math.min(d.getDate(), fin.getDate()))); };
const MAYUS = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Lo que se lee en el campo. */
export function mostrarFecha(v: string, tipo: TipoFecha) {
  if (!v) return '';
  if (tipo === 'time') return v.slice(0, 5);
  const [k, h] = v.split('T');
  const [a, m, d] = k.split('-').map(Number);
  if (tipo === 'month') return `${MAYUS(MESES[m - 1])} ${a}`;
  return `${d} ${MESES[m - 1].slice(0, 3)} ${a}${h ? `, ${h.slice(0, 5)}` : ''}`;
}

/** 29/12/2026, 29-12-26 o 29/12 (este año), con hora opcional. Devuelve null si no es una fecha. */
export function leerFecha(t: string): { dia: string; hora?: string } | null {
  const m = t.trim().match(/^(\d{1,2})[/.\- ](\d{1,2})(?:[/.\- ](\d{2}|\d{4}))?(?:[ ,]+(\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  const a = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : new Date().getFullYear();
  const d = new Date(a, Number(m[2]) - 1, Number(m[1]));
  if (d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[1])) return null;
  if (m[4] && (Number(m[4]) > 23 || Number(m[5]) > 59)) return null;
  return { dia: clave(d), hora: m[4] ? `${p2(Number(m[4]))}:${m[5]}` : undefined };
}

export interface FechaProps {
  type: TipoFecha;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  min?: string;
  max?: string;
  /** En segundos, como en el campo del navegador: cada cuánto van los minutos. */
  step?: number;
  className?: string;
  style?: CSSProperties;
  id?: string;
  title?: string;
  disabled?: boolean;
  required?: boolean;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  'aria-label'?: string;
}

export function Fecha({ type, value, onChange, min, max, step, className = 'field', style, id, title, disabled, required, onBlur, 'aria-label': aria }: FechaProps) {
  const [abierto, setAbierto] = useState(false);
  const angosto = useAngosto();
  const pop = useRef<HTMLDivElement>(null);
  const blur = useRef(onBlur);
  blur.current = onBlur;
  const conDia = type === 'date' || type === 'datetime-local';
  const [dia, hora] = type === 'time' ? ['', value] : (value ?? '').split('T');
  const emitir = (v: string) => { const t = { value: v }; onChange({ target: t, currentTarget: t } as unknown as ChangeEvent<HTMLInputElement>); };
  const abrir = (o: boolean) => {
    setAbierto(o);
    // Los campos que guardan al salir (onBlur) guardan al cerrar.
    if (!o) window.setTimeout(() => blur.current?.({} as FocusEvent<HTMLInputElement>), 0);
  };
  const ponerDia = (d: string) => { if (type === 'date') { emitir(d); abrir(false); } else emitir(`${d}T${(hora || '12:00').slice(0, 5)}`); };
  const ponerHora = (h: string) => emitir(type === 'time' ? h : `${dia || clave(new Date())}T${h}`);
  const texto = mostrarFecha(value, type);
  const minDia = min?.slice(0, 10), maxDia = max?.slice(0, 10);
  const hoy = clave(new Date());
  const hoyVale = (!minDia || hoy >= minDia) && (!maxDia || hoy <= maxDia);
  return (
    <Popover.Root open={abierto} onOpenChange={abrir} modal={angosto}>
      <Popover.Trigger id={id} title={title} style={style} disabled={disabled} className={`${className} fecha${type === 'time' ? ' fecha--hora' : ''}`} aria-label={aria ? `${aria}: ${texto || 'sin elegir'}` : undefined}>
        <span className={`sel__texto${texto ? '' : ' is-vacio'}`}>{texto || (type === 'time' ? 'Elegir hora' : type === 'month' ? 'Elegir mes' : 'Elegir fecha')}</span>
      </Popover.Trigger>
      {required && <input className="fecha__req" tabIndex={-1} aria-hidden="true" required value={value} onChange={() => undefined} />}
      <Popover.Portal>
        {angosto && <Popover.Backdrop className="hoja__fondo" />}
        <Popover.Positioner className="flota" sideOffset={6} align="start" collisionPadding={12} onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); abrir(false); } }}>
          <Popover.Popup ref={pop} className="fcal vidrio" aria-label={aria ?? 'Elegir fecha'} initialFocus={() => (conDia ? pop.current?.querySelector<HTMLElement>('[data-dia][tabindex="0"]') : null) ?? true}>
            {conDia && <Escribir key={value} valor={value} conHora={type === 'datetime-local'} min={minDia} max={maxDia} onListo={(d, h) => { emitir(type === 'date' ? d : `${d}T${h ?? (hora || '12:00').slice(0, 5)}`); }} />}
            {conDia && <Mes dia={dia} min={minDia} max={maxDia} onDia={ponerDia} />}
            {type === 'month' && <Anio mes={value} min={min?.slice(0, 7)} max={max?.slice(0, 7)} onMes={(m) => { emitir(m); abrir(false); }} />}
            {(type === 'time' || type === 'datetime-local') && <Hora hora={(hora ?? '').slice(0, 5)} step={step} onHora={ponerHora} />}
            <div className="fcal__pie">
              {!required && value && type !== 'month' ? <button type="button" className="fcal__link" onClick={() => { emitir(''); abrir(false); }}>Borrar</button> : <span />}
              {conDia && hoyVale && <button type="button" className="fcal__link" onClick={() => ponerDia(hoy)}>Hoy</button>}
              {(type === 'time' || type === 'datetime-local') && <button type="button" className="fcal__listo" onClick={() => abrir(false)}>Listo</button>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const Flecha = ({ atras }: { atras?: boolean }) => <svg viewBox="0 0 16 16" aria-hidden="true"><path d={atras ? 'M10 3.5L5.5 8l4.5 4.5' : 'M6 3.5L10.5 8 6 12.5'} /></svg>;

/** Para quien prefiere tipear la fecha. */
function Escribir({ valor, conHora, min, max, onListo }: { valor: string; conHora: boolean; min?: string; max?: string; onListo: (dia: string, hora?: string) => void }) {
  const [k, h] = valor.split('T');
  const inicial = k ? `${k.split('-').reverse().join('/')}${h ? ` ${h.slice(0, 5)}` : ''}` : '';
  const [t, setT] = useState(inicial);
  const [mal, setMal] = useState(false);
  const usar = () => {
    if (t.trim() === inicial) return;
    const r = leerFecha(t);
    if (!r || (min && r.dia < min) || (max && r.dia > max)) return setMal(Boolean(t.trim()));
    onListo(r.dia, r.hora);
  };
  return (
    <input className={`fcal__escribir${mal ? ' is-mal' : ''}`} value={t} placeholder={conHora ? 'dd/mm/aaaa hh:mm' : 'dd/mm/aaaa'} inputMode="text" autoComplete="off" aria-label="Escribir la fecha" aria-invalid={mal}
      onChange={(e) => { setT(e.target.value); setMal(false); }} onBlur={usar} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); usar(); } }} />
  );
}

function Mes({ dia, min, max, onDia }: { dia: string; min?: string; max?: string; onDia: (d: string) => void }) {
  const hoy = clave(new Date());
  const [foco, setFoco] = useState(() => dia || (min && hoy < min ? min : max && hoy > max ? max : hoy));
  const [anio, setAnio] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const mover = useRef(false);
  useEffect(() => { if (dia) setFoco(dia); }, [dia]);
  // Con las flechas el foco va al día nuevo, aunque cambie el mes.
  useEffect(() => { if (mover.current) { mover.current = false; caja.current?.querySelector<HTMLButtonElement>(`[data-dia="${foco}"]`)?.focus(); } }, [foco]);
  const f = deClave(foco);
  const lunes = sumar(clave(new Date(f.getFullYear(), f.getMonth(), 1)), -((new Date(f.getFullYear(), f.getMonth(), 1).getDay() + 6) % 7));
  const semanas = Array.from({ length: 6 }, (_, s) => Array.from({ length: 7 }, (_, d) => sumar(lunes, s * 7 + d)));
  const fuera = (k: string) => Boolean((min && k < min) || (max && k > max));
  const teclas = (e: KeyboardEvent) => {
    const paso: Record<string, () => string> = {
      ArrowLeft: () => sumar(foco, -1), ArrowRight: () => sumar(foco, 1), ArrowUp: () => sumar(foco, -7), ArrowDown: () => sumar(foco, 7),
      Home: () => sumar(foco, -((f.getDay() + 6) % 7)), End: () => sumar(foco, 6 - ((f.getDay() + 6) % 7)),
      PageUp: () => otroMes(foco, e.shiftKey ? -12 : -1), PageDown: () => otroMes(foco, e.shiftKey ? 12 : 1),
    };
    if (!paso[e.key]) return;
    e.preventDefault();
    const n = paso[e.key]();
    if (fuera(n)) return;
    mover.current = true;
    setFoco(n);
  };
  if (anio) return <Anio mes={foco.slice(0, 7)} min={min?.slice(0, 7)} max={max?.slice(0, 7)} onMes={(m) => { setFoco(`${m}-01`); setAnio(false); }} />;
  return (
    <div className="fcal__mes" ref={caja}>
      <div className="fcal__cabeza">
        <button type="button" className="fcal__flecha" aria-label="Mes anterior" onClick={() => setFoco(otroMes(foco, -1))}><Flecha atras /></button>
        <button type="button" className="fcal__titulo" aria-live="polite" title="Elegir mes y año" onClick={() => setAnio(true)}>{MAYUS(MESES[f.getMonth()])} {f.getFullYear()}</button>
        <button type="button" className="fcal__flecha" aria-label="Mes siguiente" onClick={() => setFoco(otroMes(foco, 1))}><Flecha /></button>
      </div>
      <div className="fcal__tabla" role="grid" aria-label={`${MESES[f.getMonth()]} ${f.getFullYear()}`} onKeyDown={teclas}>
        <div role="row" className="fcal__fila fcal__fila--dias">{DIAS.map((d) => <span key={d} role="columnheader" aria-label={d}>{d.charAt(0).toUpperCase()}</span>)}</div>
        {semanas.map((s) => (
          <div role="row" className="fcal__fila" key={s[0]}>
            {s.map((k) => (
              <span role="gridcell" key={k} aria-selected={k === dia}>
                <button type="button" data-dia={k} tabIndex={k === foco ? 0 : -1} disabled={fuera(k)} aria-current={k === hoy ? 'date' : undefined}
                  aria-label={`${DIAS[(deClave(k).getDay() + 6) % 7]} ${deClave(k).getDate()} de ${MESES[deClave(k).getMonth()]} de ${k.slice(0, 4)}`}
                  className={`fcal__dia${k.slice(0, 7) !== foco.slice(0, 7) ? ' is-otro' : ''}${k === hoy ? ' is-hoy' : ''}${k === dia ? ' is-on' : ''}`}
                  onClick={() => onDia(k)}>{deClave(k).getDate()}</button>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Los 12 meses de un año: para el campo de mes y para saltar lejos en el calendario. */
function Anio({ mes, min, max, onMes }: { mes: string; min?: string; max?: string; onMes: (m: string) => void }) {
  const [a, setA] = useState(() => Number(mes.slice(0, 4)) || new Date().getFullYear());
  return (
    <div className="fcal__mes">
      <div className="fcal__cabeza">
        <button type="button" className="fcal__flecha" aria-label="Año anterior" disabled={Boolean(min && String(a) <= min.slice(0, 4))} onClick={() => setA(a - 1)}><Flecha atras /></button>
        <span className="fcal__titulo" aria-live="polite">{a}</span>
        <button type="button" className="fcal__flecha" aria-label="Año siguiente" disabled={Boolean(max && String(a) >= max.slice(0, 4))} onClick={() => setA(a + 1)}><Flecha /></button>
      </div>
      <div className="fcal__meses">
        {MESES.map((m, i) => { const k = `${a}-${p2(i + 1)}`; return <button key={m} type="button" className={`fcal__m${k === mes ? ' is-on' : ''}`} aria-pressed={k === mes} aria-label={`${m} de ${a}`} disabled={Boolean((min && k < min) || (max && k > max))} onClick={() => onMes(k)}>{MAYUS(m.slice(0, 3))}</button>; })}
      </div>
    </div>
  );
}

function Hora({ hora, step, onHora }: { hora: string; step?: number; onHora: (h: string) => void }) {
  const [h, m] = hora ? hora.split(':') : ['', ''];
  const cada = Math.max(1, Math.round((step ?? 300) / 60));
  const minutos = Array.from(new Set([...Array.from({ length: Math.ceil(60 / cada) }, (_, i) => p2(i * cada)), ...(m ? [m] : [])])).sort();
  return (
    <div className="fcal__hora">
      <span>Hora</span>
      <Selector className="field fcal__num" value={h} aria-label="Hora" onChange={(e) => onHora(`${e.target.value}:${m || '00'}`)}>
        {!h && <option value="">--</option>}
        {Array.from({ length: 24 }, (_, i) => p2(i)).map((x) => <option key={x} value={x}>{x}</option>)}
      </Selector>
      <b>:</b>
      <Selector className="field fcal__num" value={m} aria-label="Minutos" onChange={(e) => onHora(`${h || '12'}:${e.target.value}`)}>
        {!m && <option value="">--</option>}
        {minutos.map((x) => <option key={x} value={x}>{x}</option>)}
      </Selector>
    </div>
  );
}
