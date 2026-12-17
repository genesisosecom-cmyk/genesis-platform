// Acceso a la app de escritorio de Genesis (window.genesisDesktop, ver desktop/types).
// En el navegador no existe: los agentes necesitan la Claude del alumno en la app.

export type IaStatus = { mode: 'cuenta' | 'apiKey'; hasApiKey: boolean; installed: boolean; connected: boolean; authMethod?: string };

export type IaEvent =
  | { requestId: string; type: 'session'; sessionId: string }
  | { requestId: string; type: 'text'; text: string; subagent: string | null }
  | { requestId: string; type: 'tool'; name: string; subagent: string | null }
  | { requestId: string; type: 'action'; callId: string; action: string; args: Record<string, unknown> }
  | { requestId: string; type: 'error'; code: string; message: string }
  | { requestId: string; type: 'done'; ok: boolean; sessionId?: string; result?: string; reason?: string };

export type IaRequest = {
  agent: 'chat' | 'test-builder' | 'tb';
  prompt: string;
  sessionId?: string;
  instructions?: string;
  web?: boolean;
  context?: Record<string, unknown>;
  actions?: Array<{ name: string; description: string }>;
};

export type DesktopIa = {
  status(): Promise<IaStatus>;
  run(request: IaRequest): Promise<{ requestId: string }>;
  cancel(requestId: string): void;
  respondAction(callId: string, result: unknown): void;
  onEvent(fn: (event: IaEvent) => void): () => void;
  openSettings(): Promise<void>;
};

export type MetaStatus = { connected: boolean; user: { id: string; name: string } | null; adAccount: string | null; version: string; savedAt: string | null };
export type DesktopMeta = {
  status(): Promise<MetaStatus>;
  saveToken(token: string): Promise<MetaStatus>;
  clear(): Promise<MetaStatus>;
  setAdAccount(id: string): Promise<MetaStatus>;
  get(path: string, params?: Record<string, unknown>): Promise<unknown>;
};

type GenesisDesktopWindow = { genesisDesktop?: { version: string; ia: DesktopIa; meta?: DesktopMeta } };

export const desktop = (): DesktopIa | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.ia ?? null : null;

export const desktopVersion = () => (typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.version ?? null : null);

/** Meta del alumno en la app de escritorio (versiones viejas de la app no la tienen). */
export const desktopMeta = (): DesktopMeta | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.meta ?? null : null;
