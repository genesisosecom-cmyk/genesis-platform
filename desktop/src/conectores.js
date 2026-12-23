// Conectores de claude.ai que usa la app (por ahora, el de Meta).
//
// El alumno conecta Meta una sola vez en claude.ai ("Iniciar sesión con
// Facebook"). Claude Code los trae solo cuando la sesión es la de claude.ai.
// Para no cargar nunca los MCP que el alumno tenga en su compu, la app los
// detecta una vez (sin mandarle nada a Claude) y después le pasa a cada pedido
// solo el conector de Meta, como servidor "claudeai-proxy", con
// strictMcpConfig activado.
import { query } from '@anthropic-ai/claude-agent-sdk';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { resolveClaude } from './claude.js';

/** Herramientas del conector de Meta que solo leen. */
export const META_LECTURA = [
  'ads_get_ad_accounts',
  'ads_get_ad_entities',
  'ads_get_ad_account_pages',
  'ads_get_user_pages',
  'ads_get_pages_for_business',
  'ads_get_ig_accounts',
  'ads_get_datasets',
  'ads_get_dataset_details',
  'ads_get_dataset_quality',
  'ads_get_dataset_stats',
  'ads_get_ad_images',
  'ads_get_ad_videos',
  'ads_get_creatives',
  'ads_get_ad_preview',
  'ads_get_errors',
  'ads_get_field_context',
  'ads_get_help_article',
  'ads_get_async_result',
  'ads_insights_performance_trend',
  'ads_insights_anomaly_signal',
  'ads_insights_advertiser_context',
  'ads_insights_industry_benchmark',
  'ads_insights_performance_vs_peers',
  'ads_permission_list_business_users',
  'ads_catalog_get_businesses',
  // La Biblioteca de anuncios (pública, por país): el Validador y el Investigador miran la competencia en Argentina.
  'ads_library_search',
];

/** Lo que la subida a Meta puede crear. Todo queda en pausa; nada de esto prende ni gasta. */
export const META_SUBIDA = [
  'ads_create_campaign',
  'ads_create_ad_set',
  'ads_create_upload_url',
  'ads_finalize_upload',
  'ads_create_creative',
  'ads_create_ad',
];

/** Nunca: prender, gastar, borrar, permisos o eventos. */
export const META_NUNCA = [
  'ads_activate_entity',
  'ads_update_entity',
  'ads_duplicate_entity',
  'ads_boost_ig_post',
  'ads_creative_delete',
  'ads_fb_partner_permission_manager',
  'ads_ig_partnership_permission_manager',
  'ads_permission_preview_set_asset_permissions',
  'ads_dataset_send_events',
  'ads_delete_custom_audience',
];

const CACHE_MS = 5 * 60_000;

/**
 * Cuánto vive como mínimo la sesión de la revisión antes de cerrarla.
 *
 * Si el acceso de Claude venció (pasa a las pocas horas), Claude Code lo renueva al arrancar y
 * Anthropic le da una llave de renovación nueva y anula la anterior. Si la app corta el proceso
 * antes de que guarde la nueva, en la compu queda la anulada y la próxima vez Claude Code no puede
 * renovar y cierra la sesión del alumno. Por eso la revisión ya no corta el proceso apenas tiene el
 * estado: lo deja vivir un rato y después lo cierra por las buenas.
 */
const VIDA_MINIMA_MS = 30_000;
/** Si después de cerrarle la entrada no termina solo, recién ahí se corta. */
const ESPERA_CIERRE_MS = 15_000;
let cache = null; // { at, value }

/**
 * Busca entre los conectores de claude.ai del alumno el de Meta (el que
 * tiene ads_get_ad_accounts). No le manda ningún mensaje a Claude: abre la
 * sesión, pregunta el estado de los MCP y la cierra.
 *
 * Devuelve { estado: 'conectado' | 'falta-login' | 'no-esta' | 'sin-claudeai' | 'error', ... }.
 */
let enCurso = null;

/** La revisión vale para una forma de entrar a Claude (cuenta o API key). */
const claveDe = (env) => (env?.ANTHROPIC_API_KEY ? 'key' : 'cuenta');

export function detectarMeta(opciones = {}) {
  if (!opciones.forzar && cache && cache.clave === claveDe(opciones.env) && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.value);
  // Varias pantallas preguntan a la vez: una sola revisión por vez.
  if (!enCurso) enCurso = revisarConectores(opciones).finally(() => (enCurso = null));
  return enCurso;
}

async function revisarConectores({ env, workspace } = {}) {
  const claude = resolveClaude();
  if (!claude) return { estado: 'error', mensaje: 'No encontré Claude Code en esta compu.' };
  const cwd = path.join(workspace, 'conectores');
  mkdirSync(cwd, { recursive: true });
  const abort = new AbortController();
  const inicio = Date.now();
  let soltar;
  const espera = new Promise((r) => (soltar = r));
  // Entrada en modo streaming que no manda nada: alcanza para las preguntas de control.
  async function* nada() {
    await espera;
  }
  let value;
  const q = query({
    prompt: nada(),
    options: {
      pathToClaudeCodeExecutable: claude.path,
      cwd,
      env,
      settingSources: [],
      tools: [],
      allowedTools: [],
      permissionMode: 'dontAsk',
      // Acá sí se dejan entrar los conectores de claude.ai, solo para ver cuál es el de Meta.
      strictMcpConfig: false,
      abortController: abort,
    },
  });
  // El iterador no se usa, pero se lee para saber cuándo terminó el proceso y para que un corte no quede como error suelto.
  const termino = (async () => {
    try {
      for await (const _ of q) {
        /* nada */
      }
    } catch {
      /* cortado */
    }
  })();
  const corte = setTimeout(() => abort.abort(), 45_000);
  try {
    // Los conectores tardan unos segundos en conectar: se pregunta varias veces.
    let lista = [];
    for (let i = 0; i < 8; i++) {
      lista = await q.mcpServerStatus();
      const meta = lista.find((s) => esMeta(s));
      const pendientes = lista.some((s) => esClaudeAi(s) && s.status === 'pending');
      if (meta?.status === 'connected' || !pendientes) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    value = interpretar(lista);
  } catch (err) {
    value = abort.signal.aborted
      ? { estado: 'error', mensaje: 'Claude Code tardó demasiado en contestar.' }
      : { estado: 'error', mensaje: String(err?.message || err).slice(0, 300) };
  } finally {
    clearTimeout(corte);
    // El resultado vuelve ya; el proceso se cierra después, sin cortarlo en medio de una renovación.
    void cerrarSinCortar({ inicio, soltar, termino, abort });
  }
  if (value.estado !== 'error') cache = { at: Date.now(), clave: claveDe(env), value };
  return value;
}

/** Cierra la sesión de la revisión por las buenas: espera la vida mínima, le cierra la entrada y solo la corta si no termina. */
async function cerrarSinCortar({ inicio, soltar, termino, abort }) {
  if (abort.signal.aborted) return; // ya se cortó por tardar demasiado
  const falta = VIDA_MINIMA_MS - (Date.now() - inicio);
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
  soltar();
  const ok = await Promise.race([termino.then(() => true), new Promise((r) => setTimeout(() => r(false), ESPERA_CIERRE_MS))]);
  if (!ok) abort.abort();
}

export function olvidar() {
  cache = null;
}

function esClaudeAi(s) {
  return (s.source ?? s.scope) === 'claudeai' || s.config?.type === 'claudeai-proxy';
}

function esMeta(s) {
  if (!esClaudeAi(s)) return false;
  if (s.tools?.some((t) => t.name === 'ads_get_ad_accounts')) return true;
  // Sin herramientas todavía (falta iniciar sesión): se reconoce por la dirección del servidor.
  const url = s.config?.url ?? '';
  return /mcp\.facebook\.com|meta/i.test(url) || /\bmeta\b|facebook/i.test(s.name);
}

/** Exportada para las pruebas. */
export function interpretar(lista) {
  const claudeai = lista.filter(esClaudeAi);
  if (!claudeai.length) return { estado: 'sin-claudeai' };
  const meta = claudeai.find((s) => s.tools?.some((t) => t.name === 'ads_get_ad_accounts')) ?? claudeai.find(esMeta);
  if (!meta) return { estado: 'no-esta' };
  if (meta.status !== 'connected') return { estado: meta.status === 'needs-auth' ? 'falta-login' : 'error', nombre: meta.name, mensaje: meta.error };
  if (meta.config?.type !== 'claudeai-proxy' || !meta.config.url || !meta.config.id) {
    return { estado: 'error', nombre: meta.name, mensaje: 'Claude Code no informó la dirección del conector de Meta.' };
  }
  const nombres = new Set((meta.tools ?? []).map((t) => t.name));
  return {
    estado: 'conectado',
    nombre: meta.name,
    servidor: { type: 'claudeai-proxy', url: meta.config.url, id: meta.config.id },
    lectura: META_LECTURA.filter((t) => nombres.has(t)),
    subida: META_SUBIDA.filter((t) => nombres.has(t)),
  };
}

/** Nombre del servidor tal como lo ve Claude cuando la app lo pasa (siempre "meta"). */
export const SERVIDOR = 'meta';

/** Los nombres completos de herramientas para allowedTools. */
export function nombres(lista) {
  return lista.map((t) => `mcp__${SERVIDOR}__${t}`);
}
