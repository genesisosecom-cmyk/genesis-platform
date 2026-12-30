// Pesos por dólar para las cuentas de Meta en pesos: el mismo criterio que meta-ads (mediana del USDC en los exchanges que lista CriptoYa).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.45.4';

const HORA = 3_600_000;
const LLAVE = { account_id: 'usdc_ars', kind: 'cotizacion', since: '2000-01-01', until: '2000-01-01' };

export function mediana(cuerpo: unknown, ahora = Date.now()): number | null {
  const v = Object.values((cuerpo ?? {}) as Record<string, { ask?: number; time?: number }>)
    .filter((x) => x && Number(x.ask) > 0 && ahora - Number(x.time ?? 0) * 1000 < 48 * HORA)
    .map((x) => Number(x.ask)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Como mucho una consulta por hora: comparte la caché con meta-ads. Si no hay respuesta, vale la última que se usó. */
export async function pesosPorDolar(db: SupabaseClient, url: string, ultima: number): Promise<number> {
  const { data } = await db.from('meta_ads_cache').select('payload, fetched_at').match(LLAVE).maybeSingle();
  const guardada = Number(data?.payload?.valor) || 0;
  if (guardada > 1 && Date.now() - Date.parse(data!.fetched_at) < HORA) return guardada;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const valor = res.ok ? mediana(await res.json()) : null;
    if (!valor) throw new Error(`CriptoYa respondió ${res.status}`);
    await db.from('meta_ads_cache').upsert({ ...LLAVE, payload: { valor, fuente: url }, fetched_at: new Date().toISOString() });
    return valor;
  } catch (e) {
    const respaldo = guardada > 1 ? guardada : ultima;
    if (respaldo > 1) return respaldo;
    throw new Error(`No se pudo leer el dólar para pasar los pesos: ${(e as Error).message}`);
  }
}
