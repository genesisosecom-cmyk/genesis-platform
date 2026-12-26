// Nombres de las funciones de Supabase que el campus llama. La rama de prueba usa una copia de
// la función de Shopify con otro nombre (VITE_SHOPIFY_FN), para no tocar la que usan los alumnos.
export const SHOPIFY_FN = ((import.meta.env.VITE_SHOPIFY_FN as string | undefined) || 'shopify').trim();
