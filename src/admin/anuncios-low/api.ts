/** Anuncios del low ticket: lo que devuelve lt_metricas (solo superadmin) y cómo se pide actualizar. */
import { supabase, unwrap } from '../../lib/supabase';

export interface Meta {
  gasto: number; impresiones: number; clicks: number; visitas: number; pagos_iniciados: number; compras: number; valor: number;
  /** null: el anuncio no es un video. */
  v3s: number | null; thruplays: number | null; p25: number | null; p50: number | null; p75: number | null; p100: number | null;
}
export interface Web { visitas: number; planes: number; pagos_iniciados: number }
export interface Ventas { n: number; cobrado: number }
export interface Anuncio {
  ad_id: string; nombre: string; estado: string; miniatura: string | null; creado: string | null;
  account_id: string; campaign_id: string; campana: string; campana_estado: string;
  adset_id: string; adset: string; adset_estado: string; adset_presupuesto: number | null; adset_inicio: string | null;
  meta: Meta; web: Web; ventas: Ventas;
  vida: { gasto: number; primer_dia: string | null; compras_meta: number; ventas: number };
}
export interface Dia { dia: string; gasto: number; impresiones: number; clicks: number; visitas: number; pagos_iniciados: number; v3s: number | null; ventas: number }
export interface Origen extends Web { origen: 'anuncio' | 'meta' | 'redes' | 'directo' | 'otro'; fuente: string | null; ventas: number; cobrado: number }
export interface Corrida { at: string; ok: boolean; detalle: string | null }
export interface Datos {
  cuentas: { id: string; nombre: string; ok_at: string | null; error: string | null }[];
  anuncios: Anuncio[];
  alcance: Record<string, { alcance: number; frecuencia: number }>;
  dias: Dia[] | null;
  origenes: Origen[];
  afuera: { revision: number; prueba: number; equipo: number };
  sin_anuncio: Ventas;
  equilibrio: { cpa: number | null; ventas: number; sin_comision: number };
  rechazados: { n: number; recuperados: number };
  video: { duracion_seg: number | null; vistas: number; plays: number; terminaron: number; clicks: number; curvas: [number, number][][] | null } | null;
  corridas: { meta?: Corrida; video?: Corrida };
}

export const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['7', '7 días'], ['30', '30 días']] as const;
export type Periodo = (typeof PERIODOS)[number][0];

/** Día de Argentina (UTC-3 todo el año), corrido n días. */
export const diaAr = (n = 0, ahora = Date.now()) => new Date(ahora - 3 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
export function rango(p: Periodo): [string, string] {
  if (p === 'hoy') return [diaAr(), diaAr()];
  if (p === 'ayer') return [diaAr(-1), diaAr(-1)];
  return [diaAr(1 - Number(p)), diaAr()];
}

export const cargar = async (p: Periodo) => {
  const [desde, hasta] = rango(p);
  return unwrap(await supabase.rpc('lt_metricas', { desde, hasta, ventana: p })) as Datos;
};

/** Le pide a Meta y a vTurb los números de ahora. Igual se actualiza solo cada 20 minutos. */
export async function actualizar() {
  const { data, error } = await supabase.functions.invoke('anuncios-low-ticket', { body: { action: 'sync' } });
  if (error) throw new Error('No se pudo actualizar. Probá de nuevo en un minuto.');
  const falla = ((data?.meta ?? []) as { ok: boolean; error?: string }[]).find((m) => !m.ok);
  if (falla && !data.ok) throw new Error(falla.error ?? 'Meta no respondió');
}
