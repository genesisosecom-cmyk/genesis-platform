// Meta del alumno: un solo cliente para el campus, venga de donde venga el token.
//
// Primero el campus: el token se guarda cifrado en Supabase (función meta-alumno) y sirve desde la
// web y desde la app de escritorio. Si la función todavía no está publicada o le falta la clave,
// se usa la app de escritorio, que lo guarda cifrado en la compu (versión anterior).
import { supabase } from '../lib/supabase';
import { desktopMeta, type DesktopMeta, type MetaStatus } from './desktop';

export type MetaWhere = 'campus' | 'compu';
export type MetaInfo = MetaStatus & { accountName?: string | null; currency?: string | null; error?: string | null; where: MetaWhere };
export type MetaClient = Omit<DesktopMeta, 'status' | 'saveToken' | 'clear' | 'setAdAccount'> & {
  where: MetaWhere;
  status(): Promise<MetaInfo>;
  saveToken(token: string): Promise<MetaInfo>;
  clear(): Promise<MetaInfo>;
  setAdAccount(id: string): Promise<MetaInfo>;
};

/** La función no está publicada o no tiene la clave: no es un error del alumno, se usa la compu. */
class NotReady extends Error {}

async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('meta-alumno', { body });
  if (error) {
    // 404 (sin publicar) o red caída: se trata como "no disponible" solo al elegir el cliente.
    const status = (error as { context?: { status?: number } }).context?.status;
    if (status === 404 || error.name === 'FunctionsFetchError' || error.name === 'FunctionsRelayError') throw new NotReady(error.message);
    let msg = error.message;
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if (data?.falta) throw new NotReady(`Falta ${data.falta.join(', ')}`);
  if (data?.ok === false) throw new Error(data.error ?? 'Meta no respondió.');
  return data as Record<string, unknown>;
}

const asInfo = (d: Record<string, unknown>): MetaInfo => ({
  connected: Boolean(d.connected),
  user: (d.user as MetaStatus['user']) ?? null,
  adAccount: (d.adAccount as string | null) ?? null,
  version: String(d.version ?? ''),
  savedAt: (d.savedAt as string | null) ?? null,
  accountName: (d.accountName as string | null) ?? null,
  currency: (d.currency as string | null) ?? null,
  error: (d.error as string | null) ?? null,
  where: 'campus',
});

const campus: MetaClient = {
  where: 'campus',
  status: async () => asInfo(await invoke({ action: 'status' })),
  saveToken: async (token) => asInfo(await invoke({ action: 'save_token', token })),
  clear: async () => asInfo(await invoke({ action: 'clear' })),
  setAdAccount: async (id) => asInfo(await invoke({ action: 'set_ad_account', id })),
  get: async (path, params) => (await invoke({ action: 'get', path, params: params ?? {} })).data,
};

function fromDesktop(m: DesktopMeta): MetaClient {
  const wrap = (s: MetaStatus): MetaInfo => ({ ...s, where: 'compu' });
  return {
    where: 'compu',
    status: async () => wrap(await m.status()),
    saveToken: async (t) => wrap(await m.saveToken(t)),
    clear: async () => wrap(await m.clear()),
    setAdAccount: async (id) => wrap(await m.setAdAccount(id)),
    get: (path, params) => m.get(path, params),
  };
}

let chosen: Promise<MetaClient | null> | null = null;

/** El cliente de Meta que corresponde (campus si está disponible; si no, la app de escritorio; si no, null). */
export function metaClient(): Promise<MetaClient | null> {
  if (!chosen) {
    chosen = campus.status().then(
      () => campus,
      (e) => {
        const d = desktopMeta();
        // Un error real del campus (no "no disponible") se muestra; con la app vieja igual se sigue por la compu.
        if (!(e instanceof NotReady) && !d) throw e;
        return d ? fromDesktop(d) : null;
      },
    );
    // Si falló, se vuelve a probar la próxima vez.
    chosen.catch(() => { chosen = null; });
  }
  return chosen;
}

/** Para pruebas y para después de publicar la función: vuelve a elegir. */
export function resetMetaClient() { chosen = null; }

/** ¿Hay un token guardado en la app de escritorio? (para avisar que hay que pasarlo al campus) */
export async function desktopHasToken() {
  const d = desktopMeta();
  if (!d) return false;
  try { return (await d.status()).connected; } catch { return false; }
}
