// Calendario de contenido: qué le toca cada día a Manu y qué al equipo. Las tareas no se guardan: se calculan con
// el proceso de cada formato, la fecha de subida y el paso en que está la pieza en el pipeline.
// Ver supabase/migrations/20270101000000_contenido_calendario.sql.
import { supabase, unwrap } from '../lib/supabase';
import { addDaysISO, isoDay, isLive, savePiece, type ContentPiece } from './api';
import { movePiece, savePipeline, stepOf, type PipelineData, type Step } from './pipeline';
import type { TrialData } from './trials';

export type Grupo = 'youtube' | 'reel' | 'historias' | 'trial_reel';
export type Quien = 'manu' | 'equipo';
export type Etapa = 'idea' | 'packaging' | 'preproduccion' | 'grabacion' | 'edicion' | 'subida' | 'tema';
export const GRUPOS: { key: Grupo; label: string; uno: string }[] = [
  { key: 'youtube', label: 'YouTube', uno: 'Video' },
  { key: 'reel', label: 'Reels', uno: 'Reel' },
  { key: 'historias', label: 'Historias', uno: 'Historias' },
  { key: 'trial_reel', label: 'Trials', uno: 'Trials' },
];
export const QUIENES: { key: Quien; label: string }[] = [{ key: 'manu', label: 'Manu' }, { key: 'equipo', label: 'Equipo' }];
export const quienLabel = (q: Quien) => (q === 'manu' ? 'Manu' : 'Equipo');
export const grupoDe = (format: string): Grupo | null => (format === 'flywheel' ? 'youtube' : (GRUPOS.find((g) => g.key === format)?.key ?? null));

export interface Ritmo { grupo: Grupo; activo: boolean; dias: number[] | null; cada: number | null; desde: string; propuesto: boolean }
export interface Paso { grupo: Grupo; paso: string; nombre: string; etapa: Etapa | null; quien: Quien; dias_antes: number; orden: number }
export interface Hueco { grupo: Grupo; dia: string; piece_id: string | null; saltado: boolean }
export interface Excepcion { piece_id: string | null; grupo: Grupo | null; dia: string | null; paso: string; fecha: string | null; quien: Quien | null; hecha_en: string | null }
export interface AgendaData { ritmos: Ritmo[]; pasos: Paso[]; huecos: Hueco[]; excepciones: Excepcion[] }

export async function fetchAgenda(): Promise<AgendaData> {
  const [r, p, h, e] = await Promise.all([
    supabase.from('content_ritmo').select('grupo, activo, dias, cada, desde, propuesto'),
    supabase.from('content_proceso').select('grupo, paso, nombre, etapa, quien, dias_antes, orden').order('orden'),
    supabase.from('content_huecos').select('grupo, dia, piece_id, saltado').order('dia', { ascending: false }).limit(1000),
    supabase.from('content_tareas').select('piece_id, grupo, dia, paso, fecha, quien, hecha_en').order('updated_at', { ascending: false }).limit(5000),
  ]);
  return { ritmos: unwrap(r) as Ritmo[], pasos: unwrap(p) as Paso[], huecos: unwrap(h) as Hueco[], excepciones: unwrap(e) as Excepcion[] };
}

// ---------- Fechas ----------
const enDia = (iso: string) => new Date(`${iso}T12:00:00`);
/** 1 = lunes. */
export const diaSemana = (iso: string) => ((enDia(iso).getDay() + 6) % 7) + 1;
const diasEntre = (a: string, b: string) => Math.round((enDia(b).getTime() - enDia(a).getTime()) / 86_400_000);
const SEM = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "mar 5 ene" */
export const diaCorto = (iso: string) => `${SEM[diaSemana(iso) - 1]} ${Number(iso.slice(8))} ${MES[Number(iso.slice(5, 7)) - 1]}`;
export const salidaDe = (p: Pick<ContentPiece, 'publish_at'>) => (p.publish_at ? isoDay(new Date(p.publish_at)) : null);

// ---------- Las tareas ----------
export interface Tarea {
  key: string;
  grupo: Grupo;
  paso: string;
  etapa: Etapa | null;
  nombre: string;
  quien: Quien;
  fecha: string;
  /** Cuándo caería según el proceso, sin el cambio a mano. */
  fechaBase: string;
  movida: boolean;
  /** Día en que sale la pieza. */
  salida: string;
  piece: ContentPiece | null;
  /** El día que pide el ritmo, cuando todavía no hay pieza. */
  hueco: string | null;
  titulo: string;
  hecha: boolean;
  atrasada: boolean;
  /** Queda después de la subida: algo hay que correr. */
  tarde: boolean;
  nota: string | null;
}
export interface Fuentes { agenda: AgendaData; pieces: ContentPiece[]; pipeline: PipelineData; trials: TrialData; hoy: string }

const RANGO: Record<Step, number> = { idea: 0, packaging: 1, preproduccion: 2, grabacion: 3, edicion: 4, programado: 5, subido: 6 };
const RANGO_ETAPA: Partial<Record<Etapa, number>> = { idea: 0, packaging: 1, preproduccion: 2, grabacion: 3, edicion: 4, subida: 5 };
/** Qué tan avanzada está: «edición lista» queda entre edición y programado. */
function rango(p: ContentPiece, d: PipelineData): number {
  const s = stepOf(p, d.pipes.get(p.id));
  return s === null ? -1 : p.status === 'editado' ? 4.5 : RANGO[s];
}
/** Una pieza cargada por fuera del calendario ocupa el hueco más cercano, si está a esta distancia. */
const TOLERANCIA: Record<Grupo, number> = { youtube: 2, reel: 1, historias: 0, trial_reel: 0 };

const pasosDe = (a: AgendaData, g: Grupo) => a.pasos.filter((p) => p.grupo === g);
const maxAntes = (ps: Paso[]) => Math.max(0, ...ps.map((p) => p.dias_antes));

/** Los días en que el ritmo pide una pieza, entre dos fechas. No pide las que ya no llegan a hacer todos sus pasos. */
export function diasDelRitmo(r: Ritmo, pasos: Paso[], desde: string, hasta: string): string[] {
  if (!r.activo) return [];
  const antes = maxAntes(pasos);
  const out: string[] = [];
  for (let d = desde > r.desde ? desde : r.desde; d <= hasta; d = addDaysISO(d, 1)) {
    const toca = r.dias ? r.dias.includes(diaSemana(d)) : diasEntre(r.desde, d) % (r.cada ?? 1) === 0;
    if (toca && addDaysISO(d, -antes) >= r.desde) out.push(d);
  }
  return out;
}

const NOMBRE_HUECO: Record<Grupo, (d: string) => string> = {
  youtube: (d) => `Video del ${diaCorto(d)}`,
  reel: (d) => `Reel del ${diaCorto(d)}`,
  historias: (d) => `Historias del ${diaCorto(d)}`,
  trial_reel: (d) => `Trials del ${diaCorto(d)}`,
};
export const tituloHueco = (g: Grupo, dia: string) => NOMBRE_HUECO[g](dia);

/** Todas las tareas que caen entre `desde` y `hasta` (AAAA-MM-DD, incluidos). */
export function tareas({ agenda, pieces, pipeline, trials, hoy }: Fuentes, desde: string, hasta: string): Tarea[] {
  const out: Tarea[] = [];
  const exPieza = new Map(agenda.excepciones.filter((e) => e.piece_id).map((e) => [`${e.piece_id}|${e.paso}`, e]));
  const exHueco = new Map(agenda.excepciones.filter((e) => e.grupo && e.dia).map((e) => [`${e.grupo}|${e.dia}|${e.paso}`, e]));
  const temas = new Map(trials.days.map((d) => [d.dia, d.tema.trim()]));

  for (const { key: g } of GRUPOS) {
    const pasos = pasosDe(agenda, g);
    if (!pasos.length) continue;
    const vivas = g === 'trial_reel' ? [] : pieces.filter((p) => p.status !== 'descartado' && p.publish_at && grupoDe(p.format) === g);

    for (const p of vivas) {
      const salida = salidaDe(p)!;
      const pipe = pipeline.pipes.get(p.id);
      const r = rango(p, pipeline);
      for (const s of pasos) {
        const ex = exPieza.get(`${p.id}|${s.paso}`);
        const base = addDaysISO(salida, -s.dias_antes);
        const propia = s.etapa === 'subida' ? null : s.etapa === 'grabacion' ? pipe?.record_on : s.etapa === 'edicion' ? pipe?.edit_due : ex?.fecha;
        const fecha = propia ?? base;
        const hecha = s.etapa && s.etapa !== 'tema' ? r > RANGO_ETAPA[s.etapa]! : Boolean(ex?.hecha_en);
        out.push({
          key: `p:${p.id}:${s.paso}`, grupo: g, paso: s.paso, etapa: s.etapa, nombre: s.nombre, quien: ex?.quien ?? s.quien, fecha, fechaBase: base, movida: fecha !== base,
          // Las historias de un día que ya pasó no se pueden hacer: no quedan reclamando.
          salida, piece: p, hueco: null, titulo: p.title, hecha, atrasada: !hecha && fecha < hoy && (g !== 'historias' || salida >= hoy), tarde: !hecha && fecha > salida, nota: nota(p, s, pipeline, hecha),
        });
      }
    }

    const ritmo = agenda.ritmos.find((x) => x.grupo === g);
    if (!ritmo) continue;
    const de = agenda.huecos.filter((h) => h.grupo === g);
    const porId = new Map(vivas.map((p) => [p.id, p]));
    // El hueco lo ocupa la pieza que se cargó desde él, aunque después haya cambiado de día.
    const ocupados = new Set(de.filter((h) => h.saltado || (h.piece_id && porId.has(h.piece_id))).map((h) => h.dia));
    const atadas = new Set(de.map((h) => h.piece_id));
    const antes = maxAntes(pasos);
    const libres = diasDelRitmo(ritmo, pasos, addDaysISO(desde < hoy ? desde : hoy, -31), addDaysISO(hasta, antes + 31)).filter((d) => !ocupados.has(d));
    for (const p of vivas.filter((x) => !atadas.has(x.id)).sort((a, b) => a.publish_at!.localeCompare(b.publish_at!))) {
      const s = salidaDe(p)!;
      const cerca = libres.filter((d) => !ocupados.has(d) && Math.abs(diasEntre(d, s)) <= TOLERANCIA[g]).sort((a, b) => Math.abs(diasEntre(a, s)) - Math.abs(diasEntre(b, s)))[0];
      if (cerca) ocupados.add(cerca);
    }
    for (const dia of libres) {
      if (ocupados.has(dia)) continue;
      const subida = pasos.find((s) => s.etapa === 'subida');
      const salida = (subida && exHueco.get(`${g}|${dia}|${subida.paso}`)?.fecha) || dia;
      for (const s of pasos) {
        const ex = exHueco.get(`${g}|${dia}|${s.paso}`);
        const base = addDaysISO(salida, -s.dias_antes);
        const fecha = s.etapa === 'subida' ? salida : ex?.fecha ?? base;
        const tema = s.etapa === 'tema' ? temas.get(dia) ?? '' : '';
        const hecha = s.etapa === 'tema' ? tema !== '' : Boolean(ex?.hecha_en);
        // Un día que ya pasó sin pieza no tiene nada para hacer: queda solo lo que se marcó.
        if (salida < hoy && !hecha) continue;
        out.push({
          key: `h:${g}:${dia}:${s.paso}`, grupo: g, paso: s.paso, etapa: s.etapa, nombre: s.nombre, quien: ex?.quien ?? s.quien, fecha, fechaBase: s.etapa === 'subida' ? dia : base, movida: fecha !== (s.etapa === 'subida' ? dia : base),
          salida, piece: null, hueco: dia, titulo: tituloHueco(g, salida), hecha, atrasada: !hecha && fecha < hoy && salida >= hoy, tarde: !hecha && fecha > salida,
          nota: tema || (g === 'youtube' || g === 'reel' ? 'Sin idea cargada' : null),
        });
      }
    }
  }
  const orden = (t: Tarea) => GRUPOS.findIndex((x) => x.key === t.grupo);
  return out
    .filter((t) => t.fecha >= desde && t.fecha <= hasta)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || Number(a.hecha) - Number(b.hecha) || orden(a) - orden(b) || a.salida.localeCompare(b.salida));
}

/** Cómo viene ese paso, con lo que ya está cargado en la ficha. */
function nota(p: ContentPiece, s: Paso, d: PipelineData, hecha: boolean): string | null {
  if (hecha) return null;
  if (s.etapa === 'packaging') {
    const n = (k: 'titulo' | 'miniatura') => d.options.filter((o) => o.piece_id === p.id && o.kind === k && (k === 'titulo' ? o.body.trim() : o.image_path)).length;
    return `Van ${n('titulo')} de 3 títulos y ${n('miniatura')} de 3 miniaturas`;
  }
  if (s.etapa === 'preproduccion') {
    const prep = d.pipes.get(p.id)?.prep ?? [];
    return prep.length ? `${prep.filter((i) => i.listo).length} de ${prep.length} listo` : null;
  }
  if (s.etapa === 'edicion') return d.pipes.get(p.id)?.editor ? `Edita ${d.pipes.get(p.id)!.editor}` : null;
  if (s.etapa === 'subida' && p.status === 'programado') return 'Ya está programado';
  return null;
}

/** Lo atrasado, una fila por pieza: el primer paso que falta y cuántos más se fueron acumulando. */
export function atrasadas(f: Fuentes): { tarea: Tarea; mas: number }[] {
  const por = new Map<string, Tarea[]>();
  for (const t of tareas(f, addDaysISO(f.hoy, -120), addDaysISO(f.hoy, -1))) {
    if (!t.atrasada) continue;
    const k = t.piece?.id ?? `${t.grupo}|${t.hueco}`;
    por.set(k, [...(por.get(k) ?? []), t]);
  }
  return [...por.values()].map((l) => ({ tarea: l[0], mas: l.length - 1 })).sort((a, b) => a.tarea.salida.localeCompare(b.tarea.salida));
}

export interface Sale { grupo: Grupo | null; label: string; horas: string[] }
/** Qué se publica ese día. Los trials se juntan en un renglón y cuentan solo si están programados o ya salieron. */
export function salenEl(dia: string, pieces: ContentPiece[], labelDe: (format: string) => string): Sale[] {
  const m = new Map<string, Sale>();
  for (const p of pieces) {
    if (salidaDe(p) !== dia || p.status === 'descartado') continue;
    if (p.format === 'trial_reel' && !['programado', 'publicado'].includes(p.status)) continue;
    const s = m.get(p.format) ?? { grupo: grupoDe(p.format), label: labelDe(p.format), horas: [] };
    // La hora se muestra cuando ya es firme: antes es la que se pone sola al cargar la idea.
    if (p.format !== 'historias' && ['programado', 'publicado'].includes(p.status)) s.horas.push(new Date(p.publish_at!).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }));
    m.set(p.format, s);
  }
  return [...m.values()].map((s) => ({ ...s, horas: s.horas.sort() }));
}

// ---------- Cambios ----------
const clave = (t: Tarea) => (t.piece ? { piece_id: t.piece.id, paso: t.paso } : { grupo: t.grupo, dia: t.hueco!, paso: t.paso });
const guardar = async (t: Tarea, v: Partial<Pick<Excepcion, 'fecha' | 'quien' | 'hecha_en'>>) =>
  unwrap(await supabase.from('content_tareas').upsert({ ...clave(t), ...v }, { onConflict: t.piece ? 'piece_id,paso' : 'grupo,dia,paso' }));

/** A dónde va la pieza cuando ese paso queda hecho: al próximo que tenga el proceso. */
export function destino(etapa: Etapa, pasos: Paso[]): Step | 'editado' {
  const desde = RANGO_ETAPA[etapa] ?? 0;
  const sigue = pasos.map((p) => p.etapa).filter((e): e is Exclude<Etapa, 'tema'> => e !== null && e !== 'tema' && RANGO_ETAPA[e]! > desde).sort((a, b) => RANGO_ETAPA[a]! - RANGO_ETAPA[b]!)[0];
  if (etapa === 'subida' || !sigue) return 'subido';
  if (sigue === 'subida') return etapa === 'edicion' ? 'editado' : 'programado';
  return sigue;
}

/** Marca o desmarca una tarea de una pieza ya cargada (o un paso que se marca a mano). El pipeline se mueve con ella. */
export async function marcar(t: Tarea, hecha: boolean, agenda: AgendaData, pipeline: PipelineData) {
  if (!t.etapa) return guardar(t, { hecha_en: hecha ? new Date().toISOString() : null });
  if (!t.piece || t.etapa === 'tema') throw new Error('Primero cargá la idea.');
  const r = rango(t.piece, pipeline);
  if (hecha) {
    const a = destino(t.etapa, pasosDe(agenda, t.grupo));
    if (a !== 'editado') return movePiece(t.piece.id, a);
    if (r < 4) await movePiece(t.piece.id, 'edicion');
    return savePiece(t.piece.id, { status: 'editado' });
  }
  if (t.etapa === 'edicion' && r < 5) return savePiece(t.piece.id, { status: 'grabado' });
  return movePiece(t.piece.id, t.etapa === 'subida' ? (pasosDe(agenda, t.grupo).some((p) => p.etapa === 'edicion') ? 'programado' : 'grabacion') : t.etapa);
}

/** Cambia el día. Mover la subida corre todos los pasos que no tengan un día puesto a mano. `null` = el del proceso. */
export async function moverFecha(t: Tarea, fecha: string | null, pipeline: PipelineData) {
  if (!t.piece) return guardar(t, { fecha });
  if (t.etapa === 'subida') {
    if (!fecha) return;
    if (isLive(pipeline.production.get(t.piece.id)?.publication)) throw new Error('Está programada en Zernio: la fecha se cambia desde Poppy Genesis.');
    const d = new Date(t.piece.publish_at!);
    const [a, m, x] = fecha.split('-').map(Number);
    d.setFullYear(a, m - 1, x);
    return savePiece(t.piece.id, { publish_at: d.toISOString() });
  }
  if (t.etapa === 'grabacion') return savePipeline(t.piece.id, { record_on: fecha });
  if (t.etapa === 'edicion') return savePipeline(t.piece.id, { edit_due: fecha });
  return guardar(t, { fecha });
}
export const cambiarQuien = (t: Tarea, quien: Quien) => guardar(t, { quien });

/** Carga la pieza que pedía el ritmo ese día. */
export async function abrirHueco(v: { funnel: string; grupo: Grupo; dia: string; titulo: string; sale: string; fuente: 'propia' | 'poppy' | null }): Promise<string> {
  return unwrap(await supabase.rpc('content_hueco_abrir', { p_funnel: v.funnel, p_grupo: v.grupo, p_dia: v.dia, p_titulo: v.titulo, p_sale: new Date(`${v.sale}T12:00:00`).toISOString(), p_fuente: v.fuente })) as string;
}
/** Deja la pieza recién cargada en el paso que sigue a `etapa`. */
export const avanzarNueva = async (id: string, etapa: Etapa, agenda: AgendaData, grupo: Grupo) => {
  const a = destino(etapa, pasosDe(agenda, grupo));
  await movePiece(id, a === 'editado' ? 'edicion' : a);
};
export const saltarHueco = async (grupo: Grupo, dia: string) => unwrap(await supabase.from('content_huecos').upsert({ grupo, dia, saltado: true }, { onConflict: 'grupo,dia' }));

export type ProcesoInput = Pick<Ritmo, 'activo' | 'dias' | 'cada'> & { pasos: Omit<Paso, 'grupo' | 'orden'>[] };
export const guardarProceso = async (grupo: Grupo, v: ProcesoInput) => unwrap(await supabase.rpc('content_proceso_guardar', { p_grupo: grupo, p: v }));
