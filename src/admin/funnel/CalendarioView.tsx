import { useEffect, useMemo, useState, useSyncExternalStore, type DragEvent } from 'react';
import { useAsync } from '../../lib/useAsync';
import { ArrowLeft, ArrowRight, Check, Sliders } from '../../components/Icons';
import { Pill, State } from '../ui';
import { addDaysISO, FORMATS, isoDay, labelOf, mondayOf, type ContentPiece } from '../../funnels/api';
import {
  abrirHueco, atrasadas as leerAtrasadas, avanzarNueva, diaCorto, fetchAgenda, GRUPOS, marcar, moverFecha, QUIENES, quienLabel, salenEl, tareas as leerTareas, tituloHueco,
  type Grupo, type Quien, type Sale, type Tarea,
} from '../../funnels/agenda';
import type { PipelineData } from '../../funnels/pipeline';
import type { TrialData } from '../../funnels/trials';
import { CargarIdea, TareaSheet } from './CalendarioSheets';
import ProcesoModal from './ProcesoModal';
import './calendario.css';

type Modo = 'semana' | 'mes';
type FQuien = 'todos' | Quien;
type FGrupo = 'todos' | Grupo;
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const LARGOS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const indice = (iso: string) => (new Date(`${iso}T12:00:00`).getDay() + 6) % 7;
const lunes = (iso: string) => mondayOf(new Date(`${iso}T12:00:00`));
const mesDe = (iso: string) => `${mayus(MESES[Number(iso.slice(5, 7)) - 1])} ${iso.slice(0, 4)}`;
const otroMes = (iso: string, n: number) => { const [a, m] = iso.split('-').map(Number); return isoDay(new Date(a, m - 1 + n, 1, 12)); };
const formato = (f: string) => labelOf(FORMATS, f);

const ANCHO = '(min-width: 1000px)';
const useCompu = () => useSyncExternalStore((cb) => { const m = matchMedia(ANCHO); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => matchMedia(ANCHO).matches);

/** Los filtros quedan como se dejaron, solo en este navegador. */
function useGuardado<T extends string>(clave: string, opciones: readonly T[], inicial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { try { const g = localStorage.getItem(clave) as T; return opciones.includes(g) ? g : inicial; } catch { return inicial; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(clave, n); } catch { /* sin guardar */ } }];
}

/**
 * Calendario de tareas de contenido: cada día, qué le toca a Manu y qué al equipo. En el celular, una tira con la
 * semana y la lista del día; en la compu, la semana entera con una fila para cada uno.
 */
export default function CalendarioView({ pieces, pipeline, trials, funnelId, onOpen, onChanged }: {
  pieces: ContentPiece[];
  pipeline: PipelineData;
  trials: TrialData;
  funnelId: string;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const agenda = useAsync(fetchAgenda, []);
  const compu = useCompu();
  const hoy = isoDay(new Date());
  const [dia, setDia] = useState(hoy);
  const [modo, setModo] = useGuardado<Modo>('calendario-modo', ['semana', 'mes'], 'semana');
  const [quien, setQuien] = useGuardado<FQuien>('calendario-quien', ['todos', 'manu', 'equipo'], 'todos');
  const [grupo, setGrupo] = useGuardado<FGrupo>('calendario-formato', ['todos', 'youtube', 'reel', 'historias', 'trial_reel'], 'todos');
  const [ficha, setFicha] = useState<string | null>(null);
  const [cargar, setCargar] = useState<Tarea | null>(null);
  const [proceso, setProceso] = useState<Grupo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  // Lo recién tocado se ve marcado al instante; al llegar los datos nuevos, manda la base.
  const [tocadas, setTocadas] = useState<Map<string, boolean>>(new Map());
  useEffect(() => { if (!aviso) return; const t = window.setTimeout(() => setAviso(''), 5000); return () => window.clearTimeout(t); }, [aviso]);
  useEffect(() => setTocadas(new Map()), [pieces, pipeline, trials, agenda.data]);

  const inicio = modo === 'semana' ? lunes(dia) : lunes(`${dia.slice(0, 7)}-01`);
  const dias = useMemo(() => {
    const n = modo === 'semana' ? 7 : Math.ceil((indice(`${dia.slice(0, 7)}-01`) + new Date(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 0).getDate()) / 7) * 7;
    return Array.from({ length: n }, (_, i) => addDaysISO(inicio, i));
  }, [inicio, modo, dia]);

  const fuentes = agenda.data ? { agenda: agenda.data, pieces, pipeline, trials, hoy } : null;
  const pasa = (t: Tarea) => (quien === 'todos' || t.quien === quien) && (grupo === 'todos' || t.grupo === grupo);
  const lista = useMemo(() => (fuentes ? leerTareas(fuentes, dias[0], dias[dias.length - 1]) : []), [agenda.data, pieces, pipeline, trials, hoy, dias]) // eslint-disable-line react-hooks/exhaustive-deps
    .map((t) => (tocadas.has(t.key) ? { ...t, hecha: tocadas.get(t.key)!, atrasada: t.atrasada && !tocadas.get(t.key) } : t))
    .filter(pasa);
  const viejas = useMemo(() => (fuentes ? leerAtrasadas(fuentes) : []), [agenda.data, pieces, pipeline, trials, hoy]) // eslint-disable-line react-hooks/exhaustive-deps
    .filter((a) => pasa(a.tarea) && !tocadas.get(a.tarea.key));
  const del = (d: string, q?: Quien) => lista.filter((t) => t.fecha === d && (!q || t.quien === q));
  const sale = (d: string) => salenEl(d, pieces.filter((p) => grupo === 'todos' || p.format === grupo || (grupo === 'youtube' && p.format === 'flywheel')), formato);
  // La ficha abierta sigue a su tarea aunque cambie de día.
  const abierta = useMemo(() => (ficha && fuentes ? leerTareas(fuentes, addDaysISO(hoy, -200), addDaysISO(hoy, 200)).find((t) => t.key === ficha) ?? null : null), [ficha, agenda.data, pieces, pipeline, trials]); // eslint-disable-line react-hooks/exhaustive-deps

  const recargar = () => { agenda.reload(); onChanged(); };
  const hacer = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    try { await fn(); if (ok) setAviso(ok); } catch (e) { setError((e as Error).message); setTocadas(new Map()); }
    recargar();
  };

  const tildar = (t: Tarea) => {
    if (t.etapa === 'tema') return setFicha(t.key);
    const hecha = !t.hecha;
    if (!t.piece && t.etapa) {
      // Las historias del día no necesitan una idea cargada: la pieza se crea sola al marcarlas.
      if (t.grupo !== 'historias' || t.etapa === 'idea') return setCargar(t);
      setTocadas((m) => new Map(m).set(t.key, true));
      return void hacer(async () => {
        const id = await abrirHueco({ funnel: funnelId, grupo: t.grupo, dia: t.hueco!, titulo: tituloHueco(t.grupo, t.salida), sale: t.salida, fuente: null });
        await avanzarNueva(id, t.etapa!, agenda.data!, t.grupo);
      });
    }
    const antes = hecha && t.piece && t.etapa ? leerTareas(fuentes!, addDaysISO(hoy, -200), addDaysISO(hoy, 200)).filter((x) => x.piece?.id === t.piece!.id && x.etapa && !x.hecha && x.key !== t.key && orden(x) < orden(t)) : [];
    setTocadas((m) => { const n = new Map(m).set(t.key, hecha); antes.forEach((x) => n.set(x.key, true)); return n; });
    void hacer(() => marcar(t, hecha, agenda.data!, pipeline), antes.length ? `También quedó hecho: ${antes.map((x) => x.nombre.toLowerCase()).join(', ')}.` : undefined);
  };
  const orden = (t: Tarea) => agenda.data!.pasos.find((p) => p.grupo === t.grupo && p.paso === t.paso)?.orden ?? 0;
  const mover = (t: Tarea, fecha: string | null) => hacer(() => moverFecha(t, fecha, pipeline), t.etapa === 'subida' && fecha ? `Sale el ${diaCorto(fecha)}. Los demás pasos se corrieron con la subida.` : fecha ? `"${t.nombre}" pasó al ${diaCorto(fecha)}.` : 'Volvió al día del proceso.');

  const propuesta = agenda.data?.ritmos.filter((r) => r.propuesto) ?? [];
  const sinFecha = pieces.filter((p) => !p.publish_at && !['publicado', 'descartado'].includes(p.status) && ['youtube', 'flywheel', 'reel', 'historias'].includes(p.format)).length;
  const paso = (n: number) => setDia(modo === 'semana' ? addDaysISO(dia, n * 7) : otroMes(dia, n));
  const titulo = modo === 'mes' || !compu ? mesDe(modo === 'mes' ? dia : dias[3]) : `${Number(dias[0].slice(8))} ${MESES[Number(dias[0].slice(5, 7)) - 1].slice(0, 3)} al ${Number(dias[6].slice(8))} ${MESES[Number(dias[6].slice(5, 7)) - 1].slice(0, 3)}`;
  const comun = { onTildar: tildar, onAbrir: (t: Tarea) => setFicha(t.key) };
  const segQuien = (
    <div className="seg ccal__quien" role="group" aria-label="De quién">
      {([['todos', 'Todos'], ...QUIENES.map((q) => [q.key, q.label])] as [FQuien, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={quien === k} className={`seg__opt${quien === k ? ' is-on' : ''}`} onClick={() => setQuien(k)}>{l}</button>)}
    </div>
  );
  const botonProceso = <button type="button" className="btn btn--ghost btn--sm ccal__proc" onClick={() => setProceso(grupo === 'todos' ? 'youtube' : grupo)}><Sliders width={16} height={16} /> Proceso de cada formato</button>;
  const enVista = hoy >= dias[0] && hoy <= dias[dias.length - 1];

  return (
    <State loading={agenda.loading} error={agenda.error}>
      <div className="ccal">
        {propuesta.length > 0 && (
          <button type="button" className="ccal__prop" onClick={() => setProceso(propuesta[0].grupo)}>
            <span><strong>Falta confirmar</strong> quién hace cada paso y cuántos días antes.</span>
            <span className="ccal__propgo">Revisar</span>
          </button>
        )}

        <header className="ccal__top">
          <h2 className="ccal__title" aria-live="polite">{titulo}</h2>
          <div className="ccal__nav">
            {(dia !== hoy || !enVista) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDia(hoy)}>Hoy</button>}
            {!compu && <button type="button" className={`btn btn--sm${modo === 'mes' ? '' : ' btn--ghost'}`} aria-pressed={modo === 'mes'} onClick={() => setModo(modo === 'mes' ? 'semana' : 'mes')}>Mes</button>}
            <button type="button" className="icon-btn" onClick={() => paso(-1)} aria-label={modo === 'semana' ? 'Semana anterior' : 'Mes anterior'}><ArrowLeft width={16} height={16} /></button>
            <button type="button" className="icon-btn" onClick={() => paso(1)} aria-label={modo === 'semana' ? 'Semana siguiente' : 'Mes siguiente'}><ArrowRight width={16} height={16} /></button>
          </div>
          {compu && (
            <div className="ccal__tools">
              <div className="seg" role="group" aria-label="Vista">
                {(['semana', 'mes'] as Modo[]).map((m) => <button key={m} type="button" aria-pressed={modo === m} className={`seg__opt${modo === m ? ' is-on' : ''}`} onClick={() => setModo(m)}>{mayus(m)}</button>)}
              </div>
              {segQuien}
              {botonProceso}
            </div>
          )}
        </header>

        {!compu && <Tira dias={dias} dia={dia} hoy={hoy} mes={modo === 'mes' ? dia.slice(0, 7) : null} quien={quien} del={del} onDia={setDia} />}
        {!compu && segQuien}
        <div className="chips ccal__chips" role="group" aria-label="Formato">
          {([['todos', 'Todo'], ...GRUPOS.map((g) => [g.key, g.label])] as [FGrupo, string][]).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={grupo === k} className={`chip chip--sm${grupo === k ? ' is-active' : ''}`} onClick={() => setGrupo(k)}>{k !== 'todos' && <i className={`ccal__dot ccal__dot--${k}`} aria-hidden="true" />}{l}</button>
          ))}
        </div>

        {error && <p className="state--error" role="alert">{error}</p>}

        {compu && enVista && <Atrasado items={viejas} {...comun} />}
        {compu
          ? modo === 'semana'
            ? <SemanaCompu dias={dias} hoy={hoy} quien={quien} del={del} sale={sale} onMover={mover} todas={lista} {...comun} />
            : <MesCompu dias={dias} mes={dia.slice(0, 7)} hoy={hoy} del={del} onDia={(d) => { setDia(d); setModo('semana'); }} {...comun} />
          : (
            <>
              {dia === hoy && <Atrasado items={viejas} {...comun} />}
              <Dia dia={dia} hoy={hoy} quien={quien} del={del} sale={sale(dia)} {...comun} />
            </>
          )}
        {!compu && botonProceso}
        {sinFecha > 0 && <p className="muted ccal__pie">{sinFecha === 1 ? 'Hay 1 idea sin fecha de subida: ponésela desde el pipeline para que aparezca acá.' : `Hay ${sinFecha} ideas sin fecha de subida: ponéselas desde el pipeline para que aparezcan acá.`}</p>}
      </div>

      {abierta && !cargar && (
        <TareaSheet key={abierta.key} tarea={abierta} onClose={() => setFicha(null)} onTildar={() => { setFicha(null); tildar(abierta); }} onMover={(f) => mover(abierta, f)}
          onOpenPiece={() => { setFicha(null); onOpen(abierta.piece!.id); }} onCargar={() => { setFicha(null); setCargar(abierta); }} onHacer={hacer} />
      )}
      {cargar && (
        <CargarIdea tarea={cargar} onClose={() => setCargar(null)} onGuardar={async (v) => {
          const id = await abrirHueco({ funnel: funnelId, grupo: cargar.grupo, dia: cargar.hueco!, ...v });
          if (agenda.data!.pasos.some((p) => p.grupo === cargar.grupo && p.etapa === 'idea')) await avanzarNueva(id, 'idea', agenda.data!, cargar.grupo);
          setCargar(null);
          setAviso('Idea cargada. Ya está también en el pipeline.');
          recargar();
        }} />
      )}
      {proceso && agenda.data && <ProcesoModal grupo={proceso} agenda={agenda.data} hoy={hoy} onClose={() => setProceso(null)} onSaved={(t) => { setAviso(t); recargar(); }} />}
      <p className={`paviso${aviso ? ' is-on' : ''}`} role="status">{aviso}</p>
    </State>
  );
}

// ---------------------------------------------------------------- Piezas chicas

interface Acciones { onTildar: (t: Tarea) => void; onAbrir: (t: Tarea) => void }

function Tilde({ t, onTildar }: { t: Tarea; onTildar: (t: Tarea) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={t.hecha} aria-label={`${t.nombre}: ${t.titulo}`} className={`ctilde${t.hecha ? ' is-on' : ''}`} onClick={() => onTildar(t)}>
      <span><Check width={13} height={13} /></span>
    </button>
  );
}
const Punto = ({ g }: { g: Grupo | null }) => <i className={`ccal__dot${g ? ` ccal__dot--${g}` : ''}`} aria-hidden="true" />;
/** "Sale el mar 5 ene", o nada si la tarea es de ese mismo día. */
const cuando = (t: Tarea) => (t.salida === t.fecha ? null : `Sale ${diaCorto(t.salida)}`);

function Fila({ t, conDia, mas = 0, onTildar, onAbrir }: Acciones & { t: Tarea; conDia?: boolean; mas?: number }) {
  const extra = [conDia && `Era para el ${diaCorto(t.fecha)}`, mas > 0 && (mas === 1 ? 'y 1 paso más' : `y ${mas} pasos más`), !conDia && t.piece && cuando(t), t.nota].filter(Boolean).join(' · ');
  return (
    <li className={`cfila${t.hecha ? ' is-done' : ''}`}>
      <Tilde t={t} onTildar={onTildar} />
      <button type="button" className="cfila__main" onClick={() => onAbrir(t)}>
        <span className="cfila__name">{t.nombre}{conDia && <small>{quienLabel(t.quien)}</small>}</span>
        <span className="cfila__what"><Punto g={t.grupo} /><span>{t.titulo}</span></span>
        {extra && <span className={`cfila__note${(t.atrasada && !conDia) || t.tarde ? ' is-late' : ''}`}>{t.tarde ? 'Queda después de la subida · ' : t.atrasada && !conDia ? 'Atrasada · ' : ''}{extra}</span>}
      </button>
    </li>
  );
}

function Atrasado({ items, ...a }: Acciones & { items: { tarea: Tarea; mas: number }[] }) {
  const [abierto, setAbierto] = useState(items.length <= 3);
  if (!items.length) return null;
  return (
    <section className="ccal__late">
      <button type="button" className="ccal__latehead" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <Pill tone="warn">{items.length === 1 ? '1 atrasada' : `${items.length} atrasadas`}</Pill>
        <span className="muted">{abierto ? 'Ocultar' : 'Ver'}</span>
      </button>
      {abierto && <ul className="ccal__list">{items.map(({ tarea, mas }) => <Fila key={tarea.key} t={tarea} conDia mas={mas} {...a} />)}</ul>}
    </section>
  );
}

const Salen = ({ items }: { items: Sale[] }) => (items.length ? <p className="ccal__sale"><span className="muted">Se publica:</span>{items.map((s) => <span key={s.label} className="ccal__saleit"><Punto g={s.grupo} />{s.label}{s.horas.length > 0 && <b>{s.horas.join(', ')}</b>}</span>)}</p> : null);

// ---------------------------------------------------------------- Celular

/** La semana (o el mes) para elegir el día, con lo que falta de cada uno. */
function Tira({ dias, dia, hoy, mes, quien, del, onDia }: { dias: string[]; dia: string; hoy: string; mes: string | null; quien: FQuien; del: (d: string, q?: Quien) => Tarea[]; onDia: (d: string) => void }) {
  return (
    <div className={`ctira${mes ? ' ctira--mes' : ''}`}>
      {DIAS.map((d) => <span key={d} className="ctira__dow" aria-hidden="true">{d}</span>)}
      {dias.map((d, i) => {
        const cuenta = QUIENES.filter((q) => quien === 'todos' || quien === q.key).map((q) => ({ ...q, n: del(d, q.key).filter((t) => !t.hecha && (d >= hoy || t.atrasada)).length }));
        const total = del(d).length;
        return (
          <button key={d} type="button" className={`ctira__day${d === dia ? ' is-on' : ''}${d === hoy ? ' is-today' : ''}${mes && !d.startsWith(mes) ? ' is-out' : ''}`} aria-pressed={d === dia} onClick={() => onDia(d)}
            aria-label={`${LARGOS[i % 7]} ${Number(d.slice(8))}${d === hoy ? ', hoy' : ''}: ${total ? cuenta.map((c) => `${c.label} ${c.n}`).join(', ') : 'sin tareas'}`}>
            <b>{Number(d.slice(8))}</b>
            <span className="ctira__n">{cuenta.map((c) => (c.n > 0 ? <i key={c.key} className={`ctira__c ctira__c--${c.key}`}>{mes ? '' : `${c.label[0]} ${c.n}`}</i> : null))}{total > 0 && cuenta.every((c) => !c.n) && <Check width={12} height={12} />}</span>
          </button>
        );
      })}
    </div>
  );
}

function Dia({ dia, hoy, quien, del, sale, ...a }: Acciones & { dia: string; hoy: string; quien: FQuien; del: (d: string, q?: Quien) => Tarea[]; sale: Sale[] }) {
  const nombre = `${LARGOS[indice(dia)]} ${Number(dia.slice(8))} de ${MESES[Number(dia.slice(5, 7)) - 1]}`;
  return (
    <section className="cdia" aria-label={nombre}>
      <h3 className="cdia__title">{dia === hoy ? `Hoy, ${nombre}` : mayus(nombre)}</h3>
      <Salen items={sale} />
      {QUIENES.filter((q) => quien === 'todos' || quien === q.key).map((q) => {
        const ts = del(dia, q.key);
        const faltan = ts.filter((t) => !t.hecha).length;
        return (
          <div key={q.key} className="cdia__q">
            <h4 className="cdia__who"><span className={`ccal__ava ccal__ava--${q.key}`} aria-hidden="true">{q.label[0]}</span>{q.label}<span className="muted">{ts.length ? (faltan ? `${faltan} por hacer` : 'Todo hecho') : ''}</span></h4>
            {ts.length ? <ul className="ccal__list">{ts.map((t) => <Fila key={t.key} t={t} {...a} />)}</ul> : <p className="ccal__nada">{q.key === 'manu' ? 'Manu no tiene nada este día.' : 'El equipo no tiene nada este día.'}</p>}
          </div>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------- Compu

function Chapa({ t, onTildar, onAbrir, corta }: Acciones & { t: Tarea; corta?: boolean }) {
  return (
    <div className={`cchapa${t.hecha ? ' is-done' : ''}${t.atrasada ? ' is-late' : ''}${corta ? ' cchapa--corta' : ''}`} draggable={!t.hecha} onDragStart={(e) => { e.dataTransfer.setData('text/plain', t.key); e.dataTransfer.effectAllowed = 'move'; }}>
      {!corta && <Tilde t={t} onTildar={onTildar} />}
      <button type="button" className="cchapa__main" onClick={() => onAbrir(t)} title={`${t.nombre}: ${t.titulo}`}>
        {corta && <span className={`ccal__ava ccal__ava--xs ccal__ava--${t.quien}`} aria-label={quienLabel(t.quien)}>{t.quien === 'manu' ? 'M' : 'E'}</span>}
        <span className="cchapa__name">{corta && <Punto g={t.grupo} />}{t.nombre}</span>
        {!corta && t.hecha && <span className="cchapa__done"><Punto g={t.grupo} /></span>}
        {!corta && !t.hecha && <span className="cchapa__what"><Punto g={t.grupo} /><span>{t.titulo}</span></span>}
        {!corta && !t.hecha && (t.tarde || (t.piece && cuando(t))) && <span className={`cchapa__when${t.tarde ? ' is-late' : ''}`}>{t.tarde ? 'Queda después de la subida' : cuando(t)}</span>}
      </button>
    </div>
  );
}

function useSoltar(todas: Tarea[], onMover: (t: Tarea, f: string) => void) {
  const [sobre, setSobre] = useState<string | null>(null);
  return {
    sobre,
    zona: (d: string) => ({
      onDragOver: (e: DragEvent) => { e.preventDefault(); if (sobre !== d) setSobre(d); },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null); },
      onDrop: (e: DragEvent) => { e.preventDefault(); setSobre(null); const t = todas.find((x) => x.key === e.dataTransfer.getData('text/plain')); if (t && t.fecha !== d) onMover(t, d); },
    }),
  };
}

function SemanaCompu({ dias, hoy, quien, del, sale, todas, onMover, ...a }: Acciones & { dias: string[]; hoy: string; quien: FQuien; del: (d: string, q?: Quien) => Tarea[]; sale: (d: string) => Sale[]; todas: Tarea[]; onMover: (t: Tarea, f: string) => void }) {
  const { sobre, zona } = useSoltar(todas, onMover);
  const filas = QUIENES.filter((q) => quien === 'todos' || quien === q.key);
  return (
    <div className="csem">
      <div className="csem__grid">
        <span className="csem__corner" />
        {dias.map((d, i) => <div key={d} className={`csem__day${d === hoy ? ' is-today' : ''}`}><span>{DIAS[i]}</span><b>{Number(d.slice(8))}</b></div>)}
        {filas.map((q) => (
          <div key={q.key} className="csem__row" role="group" aria-label={q.label}>
            <div className="csem__who"><span className={`ccal__ava ccal__ava--${q.key}`} aria-hidden="true">{q.label[0]}</span>{q.label}</div>
            {dias.map((d) => <div key={d} className={`csem__cell${d === hoy ? ' is-today' : ''}${sobre === d ? ' is-over' : ''}`} {...zona(d)}>{del(d, q.key).map((t) => <Chapa key={t.key} t={t} {...a} />)}</div>)}
          </div>
        ))}
        <div className="csem__row csem__row--sale" role="group" aria-label="Se publica">
          <div className="csem__who csem__who--sale">Se publica</div>
          {dias.map((d) => <div key={d} className={`csem__cell${d === hoy ? ' is-today' : ''}`}>{sale(d).map((s) => <span key={s.label} className="csem__sale"><Punto g={s.grupo} /><span>{s.label}{s.horas.length > 0 && <small>{s.horas.join(', ')}</small>}</span></span>)}</div>)}
        </div>
      </div>
    </div>
  );
}

const TOPE = 4;
function MesCompu({ dias, mes, hoy, del, onDia, ...a }: Acciones & { dias: string[]; mes: string; hoy: string; del: (d: string) => Tarea[]; onDia: (d: string) => void }) {
  return (
    <div className="cmes">
      {DIAS.map((d) => <div key={d} className="cmes__dow">{d}</div>)}
      {dias.map((d) => {
        // Con poco lugar, primero lo que falta y, de eso, lo de Manu.
        const ts = del(d).sort((x, y) => Number(x.hecha) - Number(y.hecha) || Number(y.quien === 'manu') - Number(x.quien === 'manu'));
        const ver = ts.length > TOPE ? ts.slice(0, TOPE - 1) : ts;
        return (
          <div key={d} className={`cmes__cell${d.startsWith(mes) ? '' : ' is-out'}${d === hoy ? ' is-today' : ''}`}>
            <button type="button" className="cmes__n" onClick={() => onDia(d)} aria-label={`Ver la semana del ${diaCorto(d)}`}>{Number(d.slice(8))}</button>
            {ver.map((t) => <Chapa key={t.key} t={t} corta {...a} />)}
            {ts.length > ver.length && <button type="button" className="cmes__more" onClick={() => onDia(d)}>{ts.length - ver.length} más</button>}
          </div>
        );
      })}
    </div>
  );
}
