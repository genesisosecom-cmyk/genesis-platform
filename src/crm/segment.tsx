/**
 * Avatar de cada lead (clase del 15/12 en adelante): segmento (B2C/B2B), landing (Lite/OS),
 * versión y respuesta. El catálogo de versiones de cada ciclo está en landing_variants
 * (lo lee todo el equipo); el titular y la bajada, en landing_test_variants (solo admin:
 * si no se puede leer, las marcas se muestran igual, sin el titular).
 */
import { supabase, unwrap } from '../lib/supabase';
import type { LeadLaunch } from '../lib/types';

export type Segment = 'b2c' | 'b2b';

export interface LandingVariant {
  launch_id: string;
  variant: string;
  landing: string;
  landing_name: string;
  target_segment: Segment | null;
  test_id: string | null;
  sort: number;
  titular: string;
  bajada: string;
}

export async function fetchLandingVariants(launchId: string): Promise<LandingVariant[]> {
  const rows = unwrap(await supabase.from('landing_variants').select('*').eq('launch_id', launchId).order('sort')) as Omit<LandingVariant, 'titular' | 'bajada'>[];
  if (!rows.length) return [];
  const tests = [...new Set(rows.map((r) => r.test_id).filter(Boolean))] as string[];
  // Solo admin puede leer los titulares: para el resto vuelve vacío y no pasa nada.
  const { data: texts } = tests.length
    ? await supabase.from('landing_test_variants').select('test_id, code, titular, bajada').in('test_id', tests)
    : { data: [] };
  const text = new Map((texts ?? []).map((t: { test_id: string; code: string; titular: string; bajada: string }) => [`${t.test_id}|${t.code}`, t]));
  return rows.map((r) => ({ ...r, titular: text.get(`${r.test_id}|${r.variant}`)?.titular ?? '', bajada: text.get(`${r.test_id}|${r.variant}`)?.bajada ?? '' }));
}

/** Corrige el segmento a mano (null = vuelve al que sale del registro). */
export const setSegment = async (leadLaunchId: string, segment: Segment | null) =>
  unwrap(await supabase.rpc('crm_set_segment', { p_lead_launch: leadLaunchId, p_segment: segment }));

export const SEGMENT_LABEL: Record<Segment, string> = { b2c: 'B2C', b2b: 'B2B' };
export const landingShort = (landing: string | null) =>
  landing === 'lite' ? 'Lite' : landing === 'os' ? 'OS' : landing ? landing.charAt(0).toUpperCase() + landing.slice(1) : null;

type Row = Pick<LeadLaunch, 'segment' | 'segment_source' | 'landing' | 'variant' | 'ahorro' | 'inversion_meta'>;

export const variantOf = (r: Row, variants: LandingVariant[]) => variants.find((v) => v.variant === r.variant) ?? null;

/** Landing del lead: la guardada o, si falta, la de su versión en el catálogo. */
export const landingOf = (r: Row, variants: LandingVariant[]) => r.landing ?? variantOf(r, variants)?.landing ?? null;

/** Avatar para el que está pensada la landing por la que entró. */
export const targetOf = (r: Row, variants: LandingVariant[]): Segment | null => {
  const land = landingOf(r, variants);
  return variants.find((v) => v.landing === land)?.target_segment ?? null;
};

/** Cruzado: el segmento no coincide con el avatar de su landing (un B2B que entró por Lite o al revés). */
export const isCrossed = (r: Row, variants: LandingVariant[]) => {
  const t = targetOf(r, variants);
  return Boolean(r.segment && t && r.segment !== t);
};

/** Respuesta de la pregunta final de la landing, con su prefijo. */
export const respuestaOf = (r: Row, withPrefix = true) =>
  r.ahorro ? `${withPrefix ? 'Ahorro ' : ''}${r.ahorro}` : r.inversion_meta ? `${withPrefix && (r.landing || r.segment) ? 'Invierte ' : ''}${r.inversion_meta}` : null;

export const segmentSourceLabel = (s: LeadLaunch['segment_source']) =>
  s === 'manual' ? 'corregido a mano' : s === 'aplicacion' ? 'salió de la aplicación' : s === 'optin' ? 'salió del registro' : 'sin dato';

/** Marca B2B / B2C, con un puntito si lo corrigió alguien a mano. */
export function SegmentBadge({ row }: { row: Pick<LeadLaunch, 'segment' | 'segment_source' | 'segment_updated_by_name'> }) {
  if (!row.segment) return null;
  const manual = row.segment_source === 'manual';
  return (
    <span className={`seg-badge seg-badge--${row.segment}`} title={manual ? `Corregido a mano${row.segment_updated_by_name ? ` por ${row.segment_updated_by_name}` : ''}` : `Segmento ${segmentSourceLabel(row.segment_source)}`}>
      {SEGMENT_LABEL[row.segment]}{manual && <span className="seg-badge__dot" aria-label="corregido a mano" />}
    </span>
  );
}

/** Origen: «OS · b2» en gris, con el titular en el tooltip. */
export function OriginBadge({ row, variants }: { row: Row; variants: LandingVariant[] }) {
  const land = landingShort(landingOf(row, variants));
  if (!land && !row.variant) return null;
  const v = variantOf(row, variants);
  return (
    <span className="origin-badge" title={v?.titular ? `«${v.titular}»` : undefined}>
      {[land, row.variant].filter(Boolean).join(' · ')}
    </span>
  );
}

/** Aviso de cruzado. */
export function CrossedBadge({ row, variants }: { row: Row; variants: LandingVariant[] }) {
  if (!isCrossed(row, variants)) return null;
  const land = landingShort(landingOf(row, variants));
  return <span className="crossed-badge" title={`Es ${SEGMENT_LABEL[row.segment!]} y entró por la landing ${land}, pensada para ${SEGMENT_LABEL[targetOf(row, variants)!]}.`}>Cruzado</span>;
}
