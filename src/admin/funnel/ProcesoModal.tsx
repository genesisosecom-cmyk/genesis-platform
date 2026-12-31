import { useMemo, useState } from 'react';
import { Trash } from '../../components/Icons';
import { Field, Modal } from '../ui';
import { addDaysISO } from '../../funnels/api';
import { diaCorto, diasDelRitmo, diaSemana, GRUPOS, guardarProceso, QUIENES, type AgendaData, type Etapa, type Grupo, type Paso } from '../../funnels/agenda';
import { stepsFor } from '../../funnels/pipeline';
import { Seg } from './PipelineView';
import { Selector } from '@/admin/campos/Selector';

type Borrador = Omit<Paso, 'grupo' | 'orden'>;
const DIAS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const DIAS_LARGOS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const NOMBRES: Record<Exclude<Etapa, 'tema'>, string> = { idea: 'Sacar la idea', packaging: '3 títulos y 3 miniaturas', preproduccion: 'Preproducción', grabacion: 'Grabar', edicion: 'Editar', subida: 'Subir' };
const cuanto = (n: number) => (n === 0 ? 'El mismo día' : n === 1 ? '1 día antes' : `${n} días antes`);

/** El proceso de cada formato: cada cuánto sale, qué pasos tiene, quién hace cada uno y cuántos días antes. */
export default function ProcesoModal({ grupo: inicial, agenda, hoy, onClose, onSaved }: { grupo: Grupo; agenda: AgendaData; hoy: string; onClose: () => void; onSaved: (aviso: string) => void }) {
  const [grupo, setGrupo] = useState<Grupo>(inicial);
  return (
    <Modal title="Proceso de cada formato" onClose={onClose} wide>
      <div className="chips cproc__tabs" role="group" aria-label="Formato">
        {GRUPOS.map((g) => <button key={g.key} type="button" aria-pressed={grupo === g.key} className={`chip chip--sm${grupo === g.key ? ' is-active' : ''}`} onClick={() => setGrupo(g.key)}><i className={`ccal__dot ccal__dot--${g.key}`} aria-hidden="true" />{g.label}</button>)}
      </div>
      <Editor key={grupo} grupo={grupo} agenda={agenda} hoy={hoy} onSaved={onSaved} />
    </Modal>
  );
}

function Editor({ grupo, agenda, hoy, onSaved }: { grupo: Grupo; agenda: AgendaData; hoy: string; onSaved: (aviso: string) => void }) {
  const ritmo = agenda.ritmos.find((r) => r.grupo === grupo)!;
  const uno = GRUPOS.find((g) => g.key === grupo)!;
  const guardados = useMemo(() => agenda.pasos.filter((p) => p.grupo === grupo).map(({ grupo: _g, orden: _o, ...p }) => p), [agenda, grupo]);
  const [tipo, setTipo] = useState<'dias' | 'cada' | 'no'>(!ritmo.activo ? 'no' : ritmo.dias ? 'dias' : 'cada');
  const [dias, setDias] = useState<number[]>(ritmo.dias ?? [2, 5]);
  const [cada, setCada] = useState(ritmo.cada ?? 1);
  const [pasos, setPasos] = useState<Borrador[]>(guardados);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trials = grupo === 'trial_reel';

  // Un ejemplo con fechas de verdad, para ver cómo caen los pasos.
  const activo = tipo !== 'no';
  const r = { ...ritmo, activo: true, dias: tipo === 'dias' ? dias : null, cada: tipo === 'dias' ? null : cada };
  const max = Math.max(0, ...pasos.map((p) => p.dias_antes));
  const ejemplo = (tipo === 'dias' && !dias.length ? null : diasDelRitmo({ ...r, desde: ritmo.desde > hoy ? ritmo.desde : hoy }, pasos.map((p) => ({ ...p, grupo, orden: 0 })), addDaysISO(hoy, max), addDaysISO(hoy, max + 62))[0]) ?? null;

  const set = (i: number, v: Partial<Borrador>) => setPasos(pasos.map((p, j) => (j === i ? { ...p, ...v } : p)));
  const faltan = trials ? [] : (stepsFor(grupo).map((s) => (s.key === 'programado' ? null : s.key === 'subido' ? 'subida' : s.key)).filter((e): e is Exclude<Etapa, 'tema'> => e !== null && !pasos.some((p) => p.etapa === e)));
  const agregar = (e: string) => {
    if (!e) return;
    const etapa = e === 'otro' ? null : (e as Exclude<Etapa, 'tema'>);
    const nuevo: Borrador = { paso: etapa ?? `p-${Date.now().toString(36)}`, nombre: etapa ? NOMBRES[etapa] : '', etapa, quien: etapa === 'grabacion' ? 'manu' : 'equipo', dias_antes: 0 };
    setPasos([...pasos, nuevo]);
  };
  const guardar = async () => {
    if (tipo === 'dias' && !dias.length) return setError('Elegí por lo menos un día.');
    if (!pasos.length) return setError('Dejá por lo menos un paso.');
    if (pasos.some((p) => !p.nombre.trim())) return setError('Hay un paso sin nombre.');
    setBusy(true);
    setError(null);
    try {
      await guardarProceso(grupo, { activo, dias: tipo === 'dias' ? [...dias].sort() : null, cada: tipo === 'dias' ? null : cada, pasos: pasos.map((p) => ({ ...p, nombre: p.nombre.trim() })) });
      onSaved(`Proceso de ${uno.label} guardado.`);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="cproc">
      {ritmo.propuesto && <p className="cproc__prop"><strong>Propuesta sin confirmar.</strong> Cambiá lo que haga falta y guardá: así queda confirmada.</p>}
      <div className="aform">
        <Field label="Cada cuánto sale">
          <Selector className="field field--select" value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}>
            <option value="dias">Días fijos de la semana</option>
            <option value="cada">Cada tantos días</option>
            <option value="no">Sin ritmo: solo lo que se cargue</option>
          </Selector>
        </Field>
        {tipo === 'dias' && (
          <div className="afield"><span className="afield__label">Qué días</span>
            <div className="cproc__dias" role="group" aria-label="Qué días">{DIAS.map((d, i) => <button key={d} type="button" aria-pressed={dias.includes(i + 1)} aria-label={DIAS_LARGOS[i]} className={dias.includes(i + 1) ? 'is-on' : undefined} onClick={() => setDias(dias.includes(i + 1) ? dias.filter((x) => x !== i + 1) : [...dias, i + 1])}>{d}</button>)}</div>
          </div>
        )}
        {tipo === 'cada' && <div className="afield"><span className="afield__label">Cada cuántos días</span><Numero value={cada} min={1} max={30} texto={cada === 1 ? 'Todos los días' : cada === 2 ? 'Día por medio' : `Cada ${cada} días`} label="días" onChange={setCada} /></div>}
      </div>

      <h3 className="cproc__h">Pasos{ejemplo && !trials && <span className="muted">Ejemplo: sale el {diaCorto(ejemplo)}</span>}</h3>
      <ol className="cproc__pasos">
        {pasos.map((p, i) => (
          <li key={p.paso}>
            <div className="cproc__name">
              <input className="field" value={p.nombre} maxLength={80} aria-label={`Nombre del paso ${i + 1}`} placeholder="Nombre del paso" onChange={(e) => set(i, { nombre: e.target.value })} />
              {!trials && <button type="button" className="icon-btn" aria-label={`Quitar: ${p.nombre || 'paso'}`} title="Quitar" onClick={() => setPasos(pasos.filter((_, j) => j !== i))}><Trash width={16} height={16} /></button>}
            </div>
            <Seg value={p.quien} options={QUIENES.map((q) => [q.key, q.label])} onChange={(quien) => set(i, { quien })} label={`Quién hace: ${p.nombre}`} />
            <Numero value={p.dias_antes} min={0} max={60} texto={cuanto(p.dias_antes)} detalle={ejemplo ? diaCorto(addDaysISO(ejemplo, -p.dias_antes)) : undefined} finde={ejemplo ? diaSemana(addDaysISO(ejemplo, -p.dias_antes)) > 5 : false} label={`días antes: ${p.nombre}`} onChange={(dias_antes) => set(i, { dias_antes })} />
          </li>
        ))}
      </ol>
      {!trials && (
        <Selector className="field field--select cproc__add" value="" onChange={(e) => agregar(e.target.value)} aria-label="Agregar un paso">
          <option value="">+ Agregar un paso</option>
          {faltan.map((e) => <option key={e} value={e}>{NOMBRES[e]}</option>)}
          <option value="otro">Otro, que se marca a mano</option>
        </Selector>
      )}
      {error && <p className="state--error" role="alert">{error}</p>}
      <footer className="ctarea__foot cproc__foot"><button type="button" className="btn btn--primary" disabled={busy} onClick={() => void guardar()}>{busy ? 'Guardando…' : ritmo.propuesto ? 'Guardar y confirmar' : 'Guardar'}</button></footer>
    </div>
  );
}

function Numero({ value, min, max, texto, detalle, finde, label, onChange }: { value: number; min: number; max: number; texto: string; detalle?: string; finde?: boolean; label: string; onChange: (n: number) => void }) {
  return (
    <div className="cnum">
      <button type="button" disabled={value <= min} aria-label={`Menos ${label}`} onClick={() => onChange(value - 1)}>−</button>
      <span aria-live="polite">{texto}{detalle && <small className={finde ? 'text-warn' : undefined}>{detalle}</small>}</span>
      <button type="button" disabled={value >= max} aria-label={`Más ${label}`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}
