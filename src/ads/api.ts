import { supabase } from '../lib/supabase';

/** Un anuncio de GetHookd en la forma fija que arma la función gethookd. */
export type Ad = {
  id: string; brandId: number | null; brand: string; logo: string; title: string; body: string; format: string;
  start: string; days: number | null; stars: number | null; score: string; used: number | null; variants: number | null;
  thumb: string; video: string; length: number | null; link: string; domain: string; cta: string; pageType: string; share: string; meta: string;
};
export type Group = { by: string; sample: number | null; basis: string; items: { value: string; count: number }[] };
export type Funnel = { url: string; path: string; ads: number | null; share: number | null; type: string; firstSeen: string; change7d: number | null; next: string; preview: string; top: Ad[] };
export type BrandReport = {
  brand: { id: number; name: string; logo: string; domain: string; active: number | null; withLanding: number | null; totalFunnels: number | null };
  overview: { matching: number | null; analyzed: number | null; tiers: { value: string; count: number }[]; formats: Group[]; offers: Group[]; angles: Group[]; personas: Group[]; hooks: Group[] };
  funnels: Funnel[];
  brands_left?: number; brands_daily?: number;
};
export type BrandHit = { id: number; name: string; logo: string; domain: string; active: number | null };

/** Llama a la función del servidor y devuelve el error ya en español. */
export async function hookd<T>(body: Record<string, unknown>): Promise<{ data?: T & Record<string, unknown>; error?: string; extra?: Record<string, unknown> }> {
  // /demo/anuncios (rama de prueba): datos de ejemplo, sin llamar a GetHookd.
  if (window.location.pathname.startsWith('/demo/')) {
    const { demoHookd } = await import('./demo');
    const d = await demoHookd(body);
    if (d.__error) return { error: String(d.__error), extra: d };
    return { data: d as T & Record<string, unknown> };
  }
  const { data, error } = await supabase.functions.invoke('gethookd', { body });
  if (error || !data) {
    let msg = 'No se pudo conectar con la biblioteca. Probá de nuevo.';
    let extra: Record<string, unknown> | undefined;
    try {
      extra = await (error as { context?: Response })?.context?.json();
      if (extra?.error) msg = String(extra.error);
    } catch { /* sin detalle */ }
    return { error: msg, extra };
  }
  if (data.configured === false) return { error: 'La conexión con GetHookd todavía no está activa.' };
  return { data };
}
