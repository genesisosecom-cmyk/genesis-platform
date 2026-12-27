import { EN_LA_APP } from './enLaApp';

// Nombres de las funciones de Supabase que el campus llama. La app de escritorio usa la función de Shopify que también
// arma la tienda (hoy publicada como shopify-prueba, con los mismos datos y claves). El campus web sigue con la de siempre.
export const SHOPIFY_FN = ((import.meta.env.VITE_SHOPIFY_FN as string | undefined) || (EN_LA_APP ? 'shopify-prueba' : 'shopify')).trim();
