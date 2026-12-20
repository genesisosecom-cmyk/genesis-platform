// Permisos de Shopify: sin dependencias, se prueba con `deno test permisos.test.ts`.

/**
 * ¿La app tiene este permiso? En Shopify un permiso de escritura incluye el de lectura (write_products da
 * read_products), y Shopify puede devolver solo el de escritura en la lista. Así lo dice la documentación de
 * permisos: no hay que tomar la falta de un read_ como un permiso faltante si está su write_.
 */
export function tienePermiso(scopes: string[], scope: string): boolean {
  if (scopes.includes(scope)) return true;
  return scope.startsWith('read_') && scopes.includes(`write_${scope.slice(5)}`);
}
export const faltan = (scopes: string[], lista: string[]) => lista.filter((s) => !tienePermiso(scopes, s));
export const separar = (scope: string) => scope.split(',').map((s) => s.trim()).filter(Boolean);
