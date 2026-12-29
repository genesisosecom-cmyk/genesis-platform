// Reemplaza src/lib/supabase.ts solo en la vista previa: todo vive en memoria y se pierde al recargar.
import { tablas, mover, sincronizar } from './datos';

type Fila = Record<string, any>;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `p-${Math.random().toString(36).slice(2)}`);
const imagenes = new Map<string, string>();

class Consulta implements PromiseLike<{ data: any; error: { message: string } | null }> {
  private filtros: ((f: Fila) => boolean)[] = [];
  private orden: [string, boolean][] = [];
  private modo: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private valores: Fila[] = [];
  private claves = ['id'];
  private uno: false | 'single' | 'maybe' = false;
  private rango: [number, number] | null = null;
  constructor(private t: string) { tablas[t] ??= []; }
  select() { return this; }
  insert(v: Fila | Fila[]) { this.modo = 'insert'; this.valores = [v].flat(); return this; }
  update(v: Fila) { this.modo = 'update'; this.valores = [v]; return this; }
  upsert(v: Fila | Fila[], o?: { onConflict?: string }) { this.modo = 'upsert'; this.valores = [v].flat(); this.claves = (o?.onConflict ?? 'id').split(','); return this; }
  delete() { this.modo = 'delete'; return this; }
  eq(c: string, v: unknown) { this.filtros.push((f) => f[c] === v); return this; }
  neq(c: string, v: unknown) { this.filtros.push((f) => f[c] !== v); return this; }
  not(c: string) { this.filtros.push((f) => f[c] != null); return this; }
  in(c: string, v: unknown[]) { this.filtros.push((f) => v.includes(f[c])); return this; }
  is() { return this; } gte() { return this; } lte() { return this; } gt() { return this; } lt() { return this; } or() { return this; } ilike() { return this; } filter() { return this; } contains() { return this; }
  order(c: string, o?: { ascending?: boolean }) { this.orden.push([c, o?.ascending !== false]); return this; }
  limit() { return this; }
  range(a: number, b: number) { this.rango = [a, b]; return this; }
  single() { this.uno = 'single'; return this; }
  maybeSingle() { this.uno = 'maybe'; return this; }
  private correr() {
    const T = tablas[this.t];
    const pasa = (f: Fila) => this.filtros.every((x) => x(f));
    let r: Fila[] = [];
    if (this.modo === 'insert' || this.modo === 'upsert') for (const v of this.valores) {
      const ya = this.modo === 'upsert' ? T.find((f) => this.claves.every((k) => f[k] === v[k])) : undefined;
      if (ya) { Object.assign(ya, v); r.push(ya); continue; }
      const base: Fila = this.t === 'content_pieces' ? { status: 'idea', notes: '', responsible_name: '', url: null, keyword: null, pain: null, subavatar: null, week_id: null, created_at: new Date().toISOString() }
        : this.t === 'content_pipeline' ? { step: 'idea', idea_source: null, prep: [], script_url: null, record_on: null, raw_url: null, editor: '', edit_due: null, test: null }
        : this.t === 'content_options' ? { body: '', image_path: null } : this.t === 'content_production' ? { concept: '', titles: [], thumbnails: [], script: [], drive_url: null, publication: null } : {};
      const f = { id: uid(), ...base, ...v };
      T.push(f); r.push(f);
      if (this.t === 'content_pieces') tablas.content_steps.push({ piece_id: f.id, step: 'idea', entered_at: new Date().toISOString() });
    } else if (this.modo === 'update') { r = T.filter(pasa); r.forEach((f) => Object.assign(f, this.valores[0])); }
    else if (this.modo === 'delete') { tablas[this.t] = T.filter((f) => !pasa(f)); }
    else r = T.filter(pasa);
    if (this.t === 'content_pieces' && this.modo === 'update') r.forEach((p) => tablas.social_posts.forEach((s) => { if (!s.piece_id && p.url && s.url === p.url) s.piece_id = p.id; }));
    for (const [c, asc] of [...this.orden].reverse()) r = [...r].sort((a, b) => (asc ? 1 : -1) * String(a[c] ?? '').localeCompare(String(b[c] ?? ''), 'es', { numeric: true }));
    if (this.rango) r = r.slice(this.rango[0], this.rango[1] + 1);
    const copia = structuredClone(r);
    return this.uno ? copia[0] ?? null : copia;
  }
  then<A, B>(ok?: ((v: { data: any; error: { message: string } | null }) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return new Promise<{ data: any; error: { message: string } | null }>((r) => setTimeout(() => { try { r({ data: this.correr(), error: null }); } catch (e) { r({ data: null, error: { message: (e as Error).message } }); } }, 60)).then(ok, no);
  }
}

const sesion = { user: { id: 'yo', email: 'vista@previa' } };
export const isSupabaseConfigured = true;
export const supabase = {
  from: (t: string) => new Consulta(t),
  rpc: async (n: string, a: Fila) => { try { return { data: n === 'content_mover' ? mover(a.p_piece, a.p_step) : [], error: null }; } catch (e) { return { data: null, error: { message: (e as Error).message } }; } },
  auth: { getSession: async () => ({ data: { session: sesion } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}), signInWithPassword: async () => ({ error: null }), resetPasswordForEmail: async () => ({ error: null }) },
  functions: { invoke: async (_: string, o: { body: Fila }) => { await new Promise((r) => setTimeout(r, 700)); if (o.body.action !== 'estado') sincronizar(); return { data: { clave: !location.hash.includes('sinclave'), ok: true }, error: null }; } },
  storage: { from: () => ({
    upload: async (p: string, b: Blob) => { imagenes.set(p, await new Promise<string>((r) => { const l = new FileReader(); l.onload = () => r(String(l.result)); l.readAsDataURL(b); })); return { error: null }; },
    remove: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: '' } }),
    createSignedUrls: async (ps: string[]) => ({ data: ps.map((path) => ({ path, signedUrl: imagenes.get(path) ?? miniatura(path) })), error: null }),
  }) },
  channel: () => { const c: any = { on: () => c, subscribe: () => c, unsubscribe() {} }; return c; },
  removeChannel() {},
} as any;
export function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): T { if (error) throw new Error(error.message); return data; }

/** Imagen de relleno para las miniaturas y portadas de ejemplo: "#texto#color". */
export function miniatura(p: string) {
  const [, texto = '', color = '#444'] = p.split('~');
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="${color}"/><text x="320" y="196" font-family="Arial" font-weight="700" font-size="46" fill="#fff" text-anchor="middle">${texto}</text></svg>`)}`;
}
