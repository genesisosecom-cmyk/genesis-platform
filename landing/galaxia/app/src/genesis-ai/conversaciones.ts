// Las conversaciones de Genesis AI. Usan la misma tabla de siempre (tb_messages), sin cambios en la base:
// cada conversación se guarda con su propio "agente" ("genesis-xxxxxxxx"). La conversación que el alumno
// ya tenía (agente "genesis") sigue ahí y aparece en el historial como una más.
import { supabase } from '../lib/supabase';
import { sinMarca } from '../testbuilder/capturas';

export type Conversacion = { id: string; titulo: string; ultima: string; mensajes: number };

const PREFIJO = 'genesis';

/** Una conversación nueva (todavía no existe en la base: se crea con el primer mensaje). */
export function nuevaConversacion() {
  const azar = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('');
  return `${PREFIJO}-${Date.now().toString(36).slice(-4)}${azar}`;
}

export const esConversacion = (id: string) => id === PREFIJO || id.startsWith(`${PREFIJO}-`);

function titulo(texto: string) {
  const t = sinMarca(texto).texto.replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return 'Conversación con capturas';
  return t.length > 64 ? `${t.slice(0, 61).trimEnd()}…` : t;
}

async function yo() {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Iniciá sesión para ver tus conversaciones.');
  return id;
}

/** Las conversaciones del alumno, la más reciente primero. El título es su primera pregunta. */
export async function listarConversaciones(): Promise<Conversacion[]> {
  const { data, error } = await supabase
    .from('tb_messages')
    .select('agent,content,created_at')
    .eq('user_id', await yo())
    .is('test_id', null)
    .eq('role', 'user')
    .like('agent', `${PREFIJO}%`)
    .order('created_at', { ascending: true })
    .limit(2000);
  if (error) throw new Error(error.message);
  const porId = new Map<string, Conversacion>();
  for (const m of (data ?? []) as { agent: string; content: string; created_at: string }[]) {
    if (!esConversacion(m.agent)) continue;
    const c = porId.get(m.agent);
    if (c) { c.ultima = m.created_at; c.mensajes++; }
    else porId.set(m.agent, { id: m.agent, titulo: titulo(m.content), ultima: m.created_at, mensajes: 1 });
  }
  return [...porId.values()].sort((a, b) => b.ultima.localeCompare(a.ultima));
}

/** Borra una conversación entera (sus mensajes) y la sesión de Claude guardada en esta compu. */
export async function borrarConversacion(id: string) {
  if (!esConversacion(id)) throw new Error('Esa conversación no es de Genesis AI.');
  const uid = await yo();
  const { error } = await supabase.from('tb_messages').delete().eq('user_id', uid).is('test_id', null).eq('agent', id);
  if (error) throw new Error(error.message);
  try {
    const pre = `genesis-tb-session:${uid}:${id}:general`;
    for (const k of Object.keys(localStorage)) if (k === pre || k.startsWith(`${pre}:`)) localStorage.removeItem(k);
  } catch { /* nada */ }
}

/** Agrupa por fecha, como el historial de ChatGPT y Claude. */
export function porFecha(lista: Conversacion[], ahora = new Date()) {
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const hoy = dia(ahora);
  const grupos: { titulo: string; items: Conversacion[] }[] = [
    { titulo: 'Hoy', items: [] }, { titulo: 'Ayer', items: [] }, { titulo: 'Últimos 7 días', items: [] }, { titulo: 'Anteriores', items: [] },
  ];
  for (const c of lista) {
    const d = (hoy - dia(new Date(c.ultima))) / 86_400_000;
    grupos[d <= 0 ? 0 : d <= 1 ? 1 : d <= 7 ? 2 : 3].items.push(c);
  }
  return grupos.filter((g) => g.items.length);
}

// La conversación abierta se recuerda mientras dura la sesión de la ventana: si te vas a otra sección y
// volvés, seguís donde estabas; al abrir la app de nuevo, Genesis AI arranca en el inicio.
const ABIERTA = 'genesis-ai-conversacion';
export const leerAbierta = () => { try { return sessionStorage.getItem(ABIERTA); } catch { return null; } };
export const guardarAbierta = (id: string | null) => { try { if (id) sessionStorage.setItem(ABIERTA, id); else sessionStorage.removeItem(ABIERTA); } catch { /* nada */ } };
