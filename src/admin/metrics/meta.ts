/** Datos de Meta Ads que devuelve la función edge `meta-ads` (el token nunca llega acá). */
import { supabase } from '../../lib/supabase';
import type { Fmt } from './defs';

export interface MetaStats {
  spend: number;
  impressions: number;
  reach: number;
  frequency: number | null;
  clicks: number;
  lpv: number;
}
export interface Outcomes {
  optins: number;
  calificados: number;
  grupo: number;
  agendas: number;
  ventas: number;
}
export type Entrega = 'Activo' | 'En revisión' | 'Rechazado' | 'Con problemas' | 'Apagado';
export interface MetaNode extends MetaStats, Outcomes {
  id: string;
  nombre: string;
  entrega: Entrega;
  estado: string;
  presupuesto_diario: number | null;
  campaign_id?: string;
  adset_id?: string;
  lead_ids?: string[];
  serie?: (MetaStats & { dia: string; optins: number; calificados: number })[];
  /** Avatar de la campaña (heredado en conjuntos y anuncios): lite, os, comun o null (sin asignar). */
  avatar?: Avatar | null;
  /** De dónde salió el avatar de la campaña: el nombre («| B2C» / «| B2B») o una corrección manual. */
  avatar_fuente?: 'nombre' | 'manual' | null;
  /** Cuenta publicitaria de la campaña, el conjunto o el anuncio. */
  cuenta?: string;
  /** Serie diaria de la campaña (solo campañas). */
  serie_dia?: (MetaStats & { dia: string })[];
}
export type Avatar = 'lite' | 'os' | 'comun';
export interface MetaLead {
  nombre: string;
  fecha: string;
  inversion: string | null;
  stage: string;
  califica: boolean;
  compro: boolean;
}
export interface MetaCuenta { id: string; nombre: string; moneda: string; cotizacion?: number }
export interface MetaInsights {
  ok: true;
  /** Cuenta publicitaria de estos datos, o 'todas' (todas juntas, en dólares). */
  cuenta: string;
  /** Moneda de los importes: la de la cuenta (sin convertir) o USD con todas juntas. */
  moneda?: string;
  /** Unidades de `moneda` por 1 USD (1 en dólares). */
  cotizacion?: number;
  /** Dólar USDC en pesos con el que se convirtieron las cuentas en pesos. */
  usdc?: { valor: number; at: string } | null;
  /** true = la cuenta principal (la que usa todo el panel). */
  principal?: boolean;
  /** Todas las cuentas activas (la primera es la principal). */
  cuentas?: MetaCuenta[];
  /** Otras cuentas que no se pudieron leer (sus registros no se pudieron separar). */
  cuentas_con_error?: { id: string; nombre: string; error: string }[];
  desde: string;
  hasta: string;
  cache: boolean;
  actualizado: string;
  total: MetaStats & { optins: number; calificados: number; grupo: number };
  /** Con una sola cuenta, también los opt-ins y calificados de esa cuenta por día. */
  por_dia: (MetaStats & { dia: string; optins?: number; calificados?: number })[];
  estados: { activos: number; en_revision: number; rechazados: number; con_problemas: number };
  campanas: MetaNode[];
  conjuntos: MetaNode[];
  anuncios: MetaNode[];
  sin_cruzar: Outcomes & { motivos: { sin_datos: number; no_encontrado: number; ambiguo: number }; lead_ids: string[]; otra_cuenta?: number };
  leads: Record<string, MetaLead>;
  /** Solo en ciclos con dos landings: gasto sin avatar y leads cruzados (anuncio de un avatar, landing del otro). */
  avatares?: { activo: true; sin_avatar: { id: string; nombre: string; spend: number }[]; cruzados: string[] } | null;
}
export interface Creative {
  id: string;
  nombre: string;
  miniatura: string | null;
  imagen: string | null;
  video_id: string | null;
  tipo: string | null;
}

/** Estado de la conexión: lista para usar, faltan secretos, la función no está o falló. */
export type MetaState =
  | { kind: 'ok'; data: MetaInsights }
  | { kind: 'falta'; falta: string[] }
  | { kind: 'sin_funcion' }
  | { kind: 'error'; error: string };

async function call<T>(body: Record<string, unknown>): Promise<T | { ok: false; falta?: string[]; error?: string } | null> {
  const { data, error } = await supabase.functions.invoke('meta-ads', { body });
  if (error) {
    // 404: la función todavía no se desplegó. Otros: el detalle viene en el cuerpo.
    const res = (error as { context?: Response }).context;
    if (res && res.status === 404) return null;
    try {
      const b = await res?.json();
      if (b && typeof b === 'object') return { ok: false, ...b };
    } catch {
      /* sin cuerpo */
    }
    if (!res) return null;
    return { ok: false, error: error.message };
  }
  return data as T;
}

/** Sin `cuenta` (o 'todas'): todas las cuentas juntas, en dólares. */
export async function fetchMeta(launch: string, since: string, until: string, refresh = false, cuenta?: string): Promise<MetaState> {
  const r = await call<MetaInsights>({ action: 'insights', launch, since, until, refresh, ...(cuenta ? { cuenta } : {}) });
  if (r === null) return { kind: 'sin_funcion' };
  if (!r.ok) {
    if (r.falta?.length) return { kind: 'falta', falta: r.falta };
    return { kind: 'error', error: r.error ?? 'Error desconocido' };
  }
  return { kind: 'ok', data: r as MetaInsights };
}

export async function fetchCreatives(cuenta?: string): Promise<Record<string, Creative>> {
  const r = await call<{ ok: true; creativos: Creative[] }>({ action: 'creativos', ...(cuenta ? { cuenta } : {}) });
  if (!r || !r.ok) return {};
  return Object.fromEntries((r as { creativos: Creative[] }).creativos.map((c) => [c.id, c]));
}

/** Métricas que salen de combinar Meta con los leads. null = sin base. */
export function derive(s: Partial<MetaStats & Outcomes>) {
  const div = (a?: number | null, b?: number | null, k = 1) => (a !== undefined && a !== null && b ? (a / b) * k : null);
  return {
    cpl: div(s.spend, s.optins),
    cpl_calificado: div(s.spend, s.calificados),
    cpm: div(s.spend, s.impressions, 1000),
    ctr: div(s.clicks, s.impressions, 100),
    clic_landing: div(s.lpv, s.clicks, 100),
    conversion: div(s.optins, s.lpv, 100),
    pct_calificado: div(s.calificados, s.optins, 100),
    pct_grupo: div(s.grupo, s.optins, 100),
  };
}

/**
 * Meta recortado a un avatar: las campañas de ese avatar (y sus conjuntos y anuncios), con el
 * total y la serie diaria sumados de esas campañas. Así cada tarjeta del panel usa el mismo
 * cálculo para el total y para cada avatar.
 * Alcance y frecuencia no se suman entre campañas: quedan solo si el avatar tiene una campaña con gasto.
 * `avatar` = 'sin' junta las campañas comunes y las sin asignar.
 */
export function filterMeta(data: MetaInsights, avatar: Avatar | 'sin'): MetaInsights {
  const match = (a: Avatar | null | undefined) => (avatar === 'sin' ? !a || a === 'comun' : a === avatar);
  const campanas = data.campanas.filter((c) => match(c.avatar));
  const ids = new Set(campanas.map((c) => c.id));
  const conjuntos = data.conjuntos.filter((c) => ids.has(c.campaign_id ?? ''));
  const anuncios = data.anuncios.filter((a) => ids.has(a.campaign_id ?? ''));
  const withSpend = campanas.filter((c) => c.spend > 0);
  const sum = <K extends keyof MetaStats>(rows: Partial<MetaStats>[], k: K) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const total = {
    spend: sum(campanas, 'spend'),
    impressions: sum(campanas, 'impressions'),
    clicks: sum(campanas, 'clicks'),
    lpv: sum(campanas, 'lpv'),
    reach: withSpend.length === 1 ? withSpend[0].reach : 0,
    frequency: withSpend.length === 1 ? withSpend[0].frequency : null,
    optins: campanas.reduce((t, c) => t + c.optins, 0),
    calificados: campanas.reduce((t, c) => t + c.calificados, 0),
    grupo: campanas.reduce((t, c) => t + c.grupo, 0),
  };
  const days = new Map<string, MetaStats & { dia: string }>();
  for (const c of campanas) {
    for (const d of c.serie_dia ?? []) {
      const cur = days.get(d.dia) ?? { dia: d.dia, spend: 0, impressions: 0, reach: 0, frequency: null, clicks: 0, lpv: 0 };
      cur.spend += d.spend;
      cur.impressions += d.impressions;
      cur.clicks += d.clicks;
      cur.lpv += d.lpv;
      days.set(d.dia, cur);
    }
  }
  const live = anuncios.filter((a) => campanas.find((c) => c.id === a.campaign_id)?.entrega === 'Activo');
  const count = (e: string) => live.filter((a) => a.entrega === e).length;
  return {
    ...data,
    total,
    por_dia: [...days.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
    estados: { activos: count('Activo'), en_revision: count('En revisión'), rechazados: count('Rechazado'), con_problemas: count('Con problemas') },
    campanas,
    conjuntos,
    anuncios,
  };
}

/** Guarda (o borra, con null) el avatar de una campaña a mano. Gana sobre el nombre. */
export async function saveCampaignAvatar(campaignId: string, campaignName: string, avatar: Avatar | null) {
  const res = avatar
    ? await supabase.from('meta_campaign_avatars').upsert({ campaign_id: campaignId, campaign_name: campaignName, avatar, updated_at: new Date().toISOString() })
    : await supabase.from('meta_campaign_avatars').delete().eq('campaign_id', campaignId);
  if (res.error) throw new Error(res.error.message);
}

/** Formato de los importes de Meta según la moneda de los datos (cada cuenta en la suya; todas juntas en USD). */
export const moneyFmt = (data: Pick<MetaInsights, 'moneda'> | null | undefined) => (f: Fmt): Fmt =>
  data?.moneda === 'ARS' ? (f === 'usd' ? 'ars' : f === 'usd2' ? 'ars2' : f) : f;

/** Nombre de una cuenta publicitaria por su id. */
export const cuentaNombre = (data: MetaInsights, id: string | undefined) => data.cuentas?.find((c) => c.id === id)?.nombre || id || '';

export const AVATAR_LABEL: Record<Avatar | 'sin', string> = { lite: 'B2C · Lite', os: 'B2B · OS', comun: 'Común', sin: 'Común / sin avatar' };
