// Tipos de `window.genesisDesktop`, para usar desde el campus (src/) cuando
// corre adentro de la app de escritorio. En el navegador no existe.

export type IaStatus = {
  mode: 'cuenta' | 'apiKey';
  hasApiKey: boolean;
  installed: boolean;
  claudeSource?: 'instalado' | 'incluido';
  connected: boolean;
  authMethod?: string;
};

export type IaSubagent = {
  description: string;
  prompt: string;
  /** Solo 'WebSearch' y 'WebFetch'; la app agrega la herramienta del campus. */
  tools?: Array<'WebSearch' | 'WebFetch'>;
  model?: string;
};

export type IaRequest = {
  /** 'chat' (cerebro de Genesis), 'test-builder' o 'tb' (un agente del Test Builder con sus instrucciones). */
  agent: 'chat' | 'test-builder' | 'tb';
  /** Solo con agent 'tb': las instrucciones del agente (prompt de sistema). */
  instructions?: string;
  /** Solo con agent 'tb': si puede buscar y leer en la web (por defecto sí). */
  web?: boolean;
  prompt: string;
  /** Para seguir una conversación: el sessionId de un evento anterior. */
  sessionId?: string;
  /** Datos del alumno y de la pantalla; Claude los lee como datos. */
  context?: Record<string, unknown>;
  /** Acciones que Claude puede pedirle al campus con la herramienta "campus". */
  actions?: Array<{ name: string; description: string }>;
  /** Solo con agent 'tb': el rol con la Fábrica Genesis. La app le da el MCP de la Fábrica con las herramientas de ese rol. */
  fabrica?: 'creativos' | 'lanzador' | 'analista';
  /** Subagentes, por ejemplo uno por fase del test builder. */
  agents?: Record<string, IaSubagent>;
};

export type IaEvent =
  | { requestId: string; type: 'session'; sessionId: string }
  | { requestId: string; type: 'text'; text: string; subagent: string | null }
  | { requestId: string; type: 'tool'; name: string; subagent: string | null }
  | { requestId: string; type: 'action'; callId: string; action: string; args: Record<string, unknown> }
  | { requestId: string; type: 'error'; code: string; message: string }
  | {
      requestId: string;
      type: 'done';
      ok: boolean;
      sessionId?: string;
      result?: string;
      reason?: string;
      costUsd?: number;
      usage?: unknown;
    };

export type GenesisDesktop = {
  version: string;
  ia: {
    status(): Promise<IaStatus>;
    run(request: IaRequest): Promise<{ requestId: string }>;
    cancel(requestId: string): void;
    respondAction(callId: string, result: unknown): void;
    onEvent(fn: (event: IaEvent) => void): () => void;
    openSettings(): Promise<void>;
  };
  /** Meta del alumno: el token queda cifrado en la compu y nunca vuelve a la web. */
  meta?: {
    status(): Promise<MetaStatus>;
    saveToken(token: string): Promise<MetaStatus>;
    clear(): Promise<MetaStatus>;
    setAdAccount(id: string): Promise<MetaStatus>;
    get(path: string, params?: Record<string, unknown>): Promise<unknown>;
  };
  /** La Fábrica Genesis de la compu del alumno (versiones viejas de la app no la tienen). */
  fabrica?: DesktopFabrica;
};

export type FabricaStatus = {
  instalada: boolean;
  ruta: string | null;
  version?: string | null;
  prendida: boolean;
  prendidaPorLaApp?: boolean;
  node?: boolean;
  /** Solo si cada clave tiene valor; nunca el valor. */
  claves?: Record<'APIMART_API_KEY' | 'ELEVENLABS_API_KEY' | 'META_TOKEN', boolean>;
  marcas: string[];
  faltan: string[];
};

export type DesktopFabrica = {
  status(): Promise<FabricaStatus>;
  elegirCarpeta(): Promise<FabricaStatus>;
  prender(): Promise<FabricaStatus>;
  apagar(): Promise<FabricaStatus>;
  /** Lecturas del MCP de la Fábrica: listar_marcas, ver_conjuntos, ver_creativos, ver_guiones, estado_fabrica, ver_tracker. */
  ver(nombre: string, args?: { marca?: string; estado?: string }): Promise<unknown>;
  plantillas(): Promise<Record<string, string | null>>;
  /** Abre en la compu un video o una imagen de la Fábrica. */
  abrir(archivo: string): Promise<{ ok: boolean }>;
  /** La app muestra la cuenta, el link, el CPA y la cotización y el alumno confirma; si no, vuelve cancelado. */
  guardarMarca(input: { id: string; marca: Record<string, unknown>; estrategia?: Record<string, unknown>; fundacional?: string }): Promise<{ ok: boolean; marca?: string; archivos?: string[]; cancelado?: boolean; aviso?: string }>;
  /** El OK del alumno (botones): aprobar_imagenes, aprobar_conjunto, aprobar_guion, descartar_guion, producir, aprobar_presupuesto, aprobar_video, pedir_cambio, elegir_estatico, subir_a_meta. Lo que gasta o sube pide confirmar en una ventana de la app. */
  aprobar(nombre: string, args: Record<string, unknown>): Promise<unknown>;
};

export type MetaStatus = { connected: boolean; user: { id: string; name: string } | null; adAccount: string | null; version: string; savedAt: string | null };

declare global {
  interface Window {
    genesisDesktop?: GenesisDesktop;
  }
}
