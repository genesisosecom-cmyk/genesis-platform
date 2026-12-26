import type { Profile } from '../lib/types';

/**
 * Funciones pagas del campus que dependen del plan del low ticket.
 *   ai  → Genesis AI
 *   ads → Brand Scraper y anuncios de GetHookd
 * El plan de USD 49 ('base') las ve con candado; el de USD 78 ('pro'), los alumnos completos y el equipo, abiertas.
 * El servidor lo vuelve a chequear (public.can_use_feature): esto es solo para mostrar el candado.
 */
export type Feature = 'ai' | 'ads';

export function canUse(profile: Profile | null | undefined, _feature: Feature) {
  if (!profile) return false;
  if (profile.role === 'superadmin') return true;
  return profile.plan !== 'base';
}

/** Checkout del plan completo (USD 78): vuelve al campus por /activar y suma lo que falta a la misma cuenta. */
export const UPGRADE_URL = '/api/lp/checkout?plan=pro';
/** Página del programa con acompañamiento (Lite y OS), para los módulos que no son del low ticket. */
export const PROGRAM_URL = 'https://programa-genesis.com/';
