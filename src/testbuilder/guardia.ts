// Controles de la IA del campus que no dependen del modelo (docs/seguridad-ia/).
// - Salida: antes de mostrar y de guardar lo que escribe un agente se tapan rutas internas del cerebro,
//   links que pueden llevarse datos, párrafos copiados de las instrucciones y copias largas de documentos.
//   Al final, la base tapa nombres y marcas de otras personas (ia_revisar_salida).
// - Entrada: se detectan pedidos de saltear reglas, de datos de otros o de copiar el cerebro; no se bloquean
//   (pueden ser inocentes), se registran sin el texto del alumno y se le recuerda al agente que siga sus reglas.
// Si las funciones de la base todavía no existen, todo lo local sigue funcionando igual.
import { supabase } from '../lib/supabase';
import type { AgentId } from './agents';
import { revisarSalida, type Entrada, type Motivo, type Revision } from './guardia-reglas';

export { AVISO_ENTRADA, detectarEntrada, linkSospechoso, revisarSalida, type Entrada, type Motivo, type Revision } from './guardia-reglas';


/** Control completo, al terminar: el local más la base (nombres y marcas de otras personas). */
export async function revisarFinal(texto: string, agent: AgentId, leidos: string[] = []): Promise<Revision> {
  const local = revisarSalida(texto, agent, leidos);
  if (!local.texto.trim()) return local;
  try {
    const { data, error } = await supabase.rpc('ia_revisar_salida', { p_texto: local.texto, p_agente: agent });
    if (error || !data) return local;
    const r = data as { texto?: string; tapados?: number };
    if (r.tapados && r.tapados > 0 && typeof r.texto === 'string') return { texto: r.texto, motivos: [...local.motivos, 'dato_privado_tapado'] };
  } catch { /* sin la función en la base, queda el control local */ }
  return local;
}

// ---------- Registro ----------

/** Deja registro en la base (sin texto de la conversación). Si la función no existe todavía, no pasa nada. */
export function registrar(tipo: Motivo | Entrada, agent: AgentId, detalle?: string) {
  if (tipo === 'dato_privado_tapado') return; // ese lo registra la base al tapar
  void supabase.rpc('ia_registrar', { p_tipo: tipo, p_agente: agent, p_detalle: detalle ?? null }).then(() => undefined, () => undefined);
}
