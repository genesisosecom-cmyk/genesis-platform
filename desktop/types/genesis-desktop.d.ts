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
};

declare global {
  interface Window {
    genesisDesktop?: GenesisDesktop;
  }
}
