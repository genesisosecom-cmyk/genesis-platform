import { supabase } from '../lib/supabase';

/** Cómo se pasa esta cuenta del plan de USD 49 al de USD 78. Lo decide el servidor (supabase/functions/lp, mejorar). */
export type Mejora =
  | { modo: 'listo' }
  | { modo: 'pendiente' }
  /** Misma suscripción: se cobra la diferencia por los días que quedan (`tope` como mucho) y se renueva a `precio`. */
  | { modo: 'diferencia'; tope: number; precio: number; renueva: string | null; ultimo: string | null; ultimo_at: string | null; rechazo?: string }
  /** Suscripción nueva por el plan entero. `otra`: qué pasa con la de USD 49. */
  | { modo: 'checkout'; precio: number; url: string; otra: 'sigue' | 'termina' | 'no'; renueva: string | null; rechazo?: string };

async function pedir(method: 'GET' | 'POST'): Promise<Mejora> {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/lp/mejorar`, {
    method,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
  });
  const d = (await r.json().catch(() => null)) as Mejora | null;
  if (!r.ok || !d?.modo) throw new Error(`mejorar ${r.status}`);
  return d;
}

export const leerMejora = () => pedir('GET');
/** Cobra la diferencia a la tarjeta guardada en Whop y cambia el plan. */
export const pagarDiferencia = () => pedir('POST');
