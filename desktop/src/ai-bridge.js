// Motor de IA de la app: corre el Claude Code oficial en segundo plano, con la
// cuenta o la API key del usuario, y le pasa los pedidos del campus.
//
// El proceso de Claude no abre ninguna ventana (el Agent SDK lo lanza con
// windowsHide) y no tiene terminal ni acceso a archivos: solo las
// herramientas web que pida el agente y la herramienta "campus", que le
// pregunta a la ventana del campus.
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AGENTS, ALLOWED_TOOLS, CAMPUS_TOOL, sanitizeSubagents } from './agents.js';
import { resolveClaude } from './claude.js';
import * as chrome from './chrome.js';
import * as conectores from './conectores.js';
import * as fabrica from './fabrica.js';
import { hookWebFetch } from './guardia-web.js';

const running = new Map(); // requestId -> AbortController
const pendingActions = new Map(); // callId -> { resolve, timer }

/** La ventana contesta una acción que pidió Claude. */
/** Un dato corto de lo que hace una herramienta, para mostrarle al alumno (la búsqueda, el sitio). */
function toolDetail(name, input) {
  const i = input && typeof input === 'object' ? input : {};
  const short = String(name).split('__').at(-1);
  let d = '';
  if (short === 'WebSearch') d = i.query;
  else if (short === 'WebFetch') { try { d = new URL(i.url).hostname.replace(/^www\./, ''); } catch { d = ''; } }
  else if (short === 'ads_library_search') d = i.search_terms ?? i.q ?? i.query;
  else if (short === 'Agent' || short === 'Task') d = i.description;
  return typeof d === 'string' && d.trim() ? d.trim().slice(0, 80) : undefined;
}

export function resolveAction(callId, result) {
  const p = pendingActions.get(callId);
  if (!p) return;
  clearTimeout(p.timer);
  pendingActions.delete(callId);
  p.resolve(result);
}

export function cancel(requestId) {
  running.get(requestId)?.abort();
}

function campusServer(requestId, actions, send) {
  const list = actions.map((a) => `- ${a.name}: ${a.description}`).join('\n') || '- (el campus no mandó acciones)';
  return createSdkMcpServer({
    name: 'campus',
    version: '0.1.0',
    tools: [
      tool(
        'campus',
        `Lee o hace algo en el campus del alumno. Acciones disponibles:\n${list}`,
        { action: z.string(), args: z.record(z.string(), z.unknown()).optional() },
        async ({ action, args }) => {
          if (!actions.some((a) => a.name === action)) {
            return { content: [{ type: 'text', text: `La acción "${action}" no existe.` }], isError: true };
          }
          const callId = randomUUID();
          const result = await new Promise((resolve) => {
            const timer = setTimeout(() => {
              pendingActions.delete(callId);
              resolve({ ok: false, error: 'El campus no contestó a tiempo.' });
            }, 60_000);
            pendingActions.set(callId, { resolve, timer });
            send({ requestId, type: 'action', callId, action, args: args ?? {} });
          });
          const text = typeof result === 'string' ? result : JSON.stringify(result ?? null);
          return { content: [{ type: 'text', text: text.slice(0, 100_000) }], isError: result?.ok === false };
        },
      ),
    ],
  });
}

function normalize(req) {
  const agent = AGENTS[req?.agent] ? req.agent : 'chat';
  const prompt = typeof req?.prompt === 'string' ? req.prompt.slice(0, 50_000) : '';
  const actions = Array.isArray(req?.actions)
    ? req.actions
        .filter((a) => a && /^[a-z0-9_.-]{1,60}$/i.test(a.name) && typeof a.description === 'string')
        .slice(0, 40)
        .map((a) => ({ name: a.name, description: a.description.slice(0, 1000) }))
    : [];
  return {
    agent,
    prompt,
    actions,
    sessionId: typeof req?.sessionId === 'string' && /^[0-9a-f-]{36}$/i.test(req.sessionId) ? req.sessionId : undefined,
    context: req?.context && typeof req.context === 'object' ? req.context : undefined,
    subagents: sanitizeSubagents(req?.agents),
    instructions: typeof req?.instructions === 'string' ? req.instructions.slice(0, 40_000) : '',
    web: req?.web !== false,
    // Rol con la Fábrica Genesis (creativos, lanzador o analista): la app decide qué herramientas le da.
    fabrica: typeof req?.fabrica === 'string' && Object.hasOwn(fabrica.ROLES, req.fabrica) ? req.fabrica : undefined,
    // Meta por el conector oficial de claude.ai: solo lectura desde el chat. Crear en Meta lo hace la subida
    // (subida-meta.js) después del sí del alumno.
    meta: req?.meta === 'leer' ? 'leer' : undefined,
    // Claude in Chrome (la extensión oficial en el Chrome del alumno), solo si el alumno la pidió con el botón.
    navegador: req?.navegador === 'chrome' ? 'chrome' : undefined,
    // Capturas que adjuntó el alumno (hasta 4, cada una en base64 de hasta ~5 MB).
    images: Array.isArray(req?.images)
      ? req.images
          .filter((im) => im && IMAGE_TYPES.includes(im.media_type) && typeof im.data === 'string' && im.data.length > 0 && im.data.length <= 7_000_000 && /^[A-Za-z0-9+/=]+$/.test(im.data.slice(0, 200)))
          .slice(0, 4)
          .map((im) => ({ media_type: im.media_type, data: im.data }))
      : [],
  };
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** Corre un pedido y manda cada evento a la ventana con `send`. */
export async function run({ requestId, request, env, workspace, send, aprobarSitio }) {
  const r = normalize(request);
  if (!r.prompt) return send({ requestId, type: 'error', code: 'prompt_vacio', message: 'El pedido no tiene texto.' });
  const claude = resolveClaude();
  if (!claude) return send({ requestId, type: 'error', code: 'sin_claude', message: 'No encontré Claude Code en esta compu.' });

  const def = AGENTS[r.agent];
  const web = def.acceptsInstructions ? r.web : true;
  const tools = [...def.tools.filter((t) => ALLOWED_TOOLS.includes(t) && web), ...(r.subagents ? ['Agent'] : [])];
  // La Fábrica: solo para los agentes del Test Builder, solo si está instalada, y con las herramientas de su rol.
  const fab = def.acceptsInstructions && r.fabrica ? fabrica.mcpParaClaude(r.fabrica) : null;
  const fabricaBlock = r.fabrica
    ? fab
      ? '\n\nTenés la Fábrica Genesis de esta compu con las herramientas mcp__fabrica__*. Aprobar, gastar, pedir cambios y subir a Meta en pausa lo hace el alumno con los botones de la pestaña Fábrica: vos le decís qué tocar.'
      : r.fabrica === 'analista'
        ? ''
        : '\n\nLa Fábrica Genesis todavía no está preparada en esta compu: el alumno la prepara con el botón que tiene arriba del chat. Mientras tanto trabajá sin ella.'
    : '';
  // Meta: el conector oficial que el alumno conectó en claude.ai, solo con las herramientas que leen.
  const meta = def.acceptsInstructions && r.meta ? await conectores.detectarMeta({ env, workspace }) : null;
  const metaOk = meta?.estado === 'conectado' && meta.lectura.length > 0;
  const metaBlock = meta
    ? metaOk
      ? `\n\nTenés el conector oficial de Meta del alumno (herramientas mcp__${conectores.SERVIDOR}__*), solo para leer: cuentas, páginas, píxel, campañas y resultados. Crear, prender, cambiar o gastar en Meta no lo hacés vos: lo hace el alumno con los botones del campus.`
      : '\n\nEl conector de Meta no está disponible ahora. Si tu paso es el que conecta Meta, ayudá al alumno con el tutorial que tiene arriba del chat; si no, no le hables de conexiones y trabajá con lo que tengas.'
    : '';
  const usarChrome = def.acceptsInstructions && r.navegador === 'chrome' && typeof aprobarSitio === 'function';
  const chromeBlock = usarChrome
    ? `\n\nTenés Claude in Chrome (herramientas ${chrome.PREFIJO}*) en el Chrome del alumno, para ayudarlo en sitios como ${chrome.SUGERIDOS.join(', ')}. Solo podés abrir y leer páginas: los clics y lo que se escribe los hace el alumno, y vos le decís dónde. Cada sitio nuevo lo aprueba el alumno. Nunca escribís contraseñas ni códigos de verificación, nunca aceptás términos, nunca creás cuentas, nunca pagás ni cargás tarjetas: en esos pasos frenás y le decís al alumno qué tocar. Meta, Facebook, Instagram y Shopify no se abren en Chrome: van por sus conectores. Una clave que veas en pantalla no la repetís en el chat: le decís al alumno que la copie y la pegue en el campo seguro de arriba del chat.`
    : '';
  const instructionsBlock = def.acceptsInstructions && r.instructions ? `\n\n${r.instructions}` : '';
  const contextBlock = r.context ? `\n\n<contexto_del_campus>\n${JSON.stringify(r.context).slice(0, 50_000)}\n</contexto_del_campus>` : '';
  const cwd = path.join(workspace, r.agent);
  mkdirSync(cwd, { recursive: true });

  const abort = new AbortController();
  running.set(requestId, abort);
  let sessionId = r.sessionId;
  let finished = false;
  // Con capturas, el pedido va como mensaje con imágenes (entrada en modo streaming, que se cierra al terminar).
  let cerrarEntrada = () => {};
  const entradaCerrada = new Promise((res) => (cerrarEntrada = res));
  async function* conImagenes() {
    yield {
      type: 'user',
      session_id: '',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [
          ...r.images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } })),
          { type: 'text', text: r.prompt },
        ],
      },
    };
    await entradaCerrada;
  }
  try {
    const q = query({
      prompt: r.images.length ? conImagenes() : r.prompt,
      options: {
        pathToClaudeCodeExecutable: claude.path,
        cwd,
        env,
        // No cargar settings, hooks ni CLAUDE.md de la compu: la sesión de
        // Claude Code (o la API key) sigue funcionando igual.
        settingSources: [],
        systemPrompt: def.system + instructionsBlock + fabricaBlock + metaBlock + chromeBlock + contextBlock,
        tools,
        allowedTools: [...tools, CAMPUS_TOOL, ...(fab ? fab.tools : []), ...(metaOk ? conectores.nombres(meta.lectura) : [])],
        // Solo los MCP que pasa la app: nunca los que el alumno registró en su Claude Code (por ejemplo una
        // Fábrica sin restricción, "fabrica-genesis").
        strictMcpConfig: true,
        disallowedTools: [
          'mcp__fabrica-genesis',
          ...(fab ? fab.disallowed : []),
          ...conectores.nombres([...conectores.META_NUNCA, ...conectores.META_SUBIDA]),
        ],
        // Lo que no está permitido arriba se rechaza sin preguntar. Con Chrome, la app decide cada llamada a la
        // extensión (chrome.js) y rechaza todo lo demás.
        ...(usarChrome
          ? { permissionMode: 'default', canUseTool: chrome.permisos(aprobarSitio), extraArgs: { chrome: null } }
          : { permissionMode: 'dontAsk' }),
        mcpServers: {
          campus: campusServer(requestId, r.actions, send),
          ...(fab ? { fabrica: fab.server } : {}),
          ...(metaOk ? { [conectores.SERVIDOR]: meta.servidor } : {}),
        },
        ...(r.subagents ? { agents: r.subagents } : {}),
        ...(r.sessionId ? { resume: r.sessionId } : {}),
        // WebFetch peligrosos (red local, datos en la dirección) se rechazan acá, no los decide el modelo.
        hooks: { PreToolUse: [hookWebFetch] },
        includePartialMessages: true,
        maxTurns: def.maxTurns,
        abortController: abort,
      },
    });

    for await (const m of q) {
      if (m.session_id && !sessionId) {
        sessionId = m.session_id;
        send({ requestId, type: 'session', sessionId });
      }
      if (m.type === 'stream_event') {
        const e = m.event;
        if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
          send({ requestId, type: 'text', text: e.delta.text, subagent: m.parent_tool_use_id ?? null });
        } else if (e.type === 'content_block_start' && (e.content_block?.type === 'thinking' || e.content_block?.type === 'redacted_thinking')) {
          send({ requestId, type: 'thinking', subagent: m.parent_tool_use_id ?? null });
        }
      } else if (m.type === 'assistant') {
        if (m.error) send({ requestId, type: 'error', code: m.error, message: errorMessage(m.error) });
        for (const block of m.message?.content ?? []) {
          if (block.type === 'tool_use') send({ requestId, type: 'tool', name: block.name, detail: toolDetail(block.name, block.input), subagent: m.parent_tool_use_id ?? null });
        }
      } else if (m.type === 'result') {
        finished = true;
        cerrarEntrada();
        send({
          requestId,
          type: 'done',
          ok: !m.is_error,
          sessionId: m.session_id ?? sessionId,
          result: m.subtype === 'success' ? m.result : undefined,
          reason: m.subtype,
          costUsd: m.total_cost_usd,
          usage: m.usage,
        });
      }
    }
    // El iterador terminó sin resultado (por ejemplo, un cancelado que corta limpio): igual se avisa que terminó.
    if (!finished) {
      finished = true;
      send({ requestId, type: 'done', ok: false, reason: abort.signal.aborted ? 'cancelado' : 'sin_resultado', sessionId });
    }
  } catch (err) {
    // Después de un resultado con error el SDK también corta el iterador: ya avisamos.
    if (finished) return;
    if (abort.signal.aborted) send({ requestId, type: 'done', ok: false, reason: 'cancelado', sessionId });
    else send({ requestId, type: 'error', code: 'fallo', message: String(err?.message || err).slice(0, 500) });
  } finally {
    cerrarEntrada();
    running.delete(requestId);
  }
}

function errorMessage(code) {
  switch (code) {
    case 'authentication_failed':
      return 'Tu sesión de Claude no está activa en la app. Tocá Iniciar sesión con Claude y volvé a mandar el mensaje.';
    case 'billing_error':
      return 'La cuenta de Claude no tiene saldo o plan para esto.';
    case 'rate_limit':
      return 'Llegaste al límite de uso de tu plan de Claude. Probá más tarde.';
    case 'overloaded':
      return 'Claude está con mucha carga. Probá de nuevo en un rato.';
    default:
      return 'Claude devolvió un error.';
  }
}
