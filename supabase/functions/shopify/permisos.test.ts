import { faltan, separar, tienePermiso } from './permisos.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
Deno.test('write_products incluye read_products', () => {
  const s = separar('read_orders,write_products,read_themes,write_themes,write_online_store_pages,write_legal_policies');
  eq(tienePermiso(s, 'read_products'), true);
  eq(faltan(s, ['read_orders', 'read_products']), []);
  eq(faltan(s, ['write_products', 'read_themes', 'write_themes', 'write_online_store_pages', 'write_legal_policies']), []);
});
Deno.test('read no reemplaza write y lo que falta sigue faltando', () => {
  const s = separar('read_orders, read_products');
  eq(faltan(s, ['write_products']), ['write_products']);
  eq(faltan(separar('write_products'), ['read_orders', 'read_products']), ['read_orders']);
  eq(faltan(separar(''), ['read_products']), ['read_products']);
});
