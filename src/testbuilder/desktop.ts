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
  /** El rol con la Fábrica Genesis: la app le da a Claude el MCP de la Fábrica con las herramientas de ese rol. */
  fabrica?: FabricaRol;
};

export type FabricaRol = 'creativos' | 'lanzador' | 'analista';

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

export type FabricaStatus = {
  instalada: boolean;
  ruta: string | null;
  version?: string | null;
  prendida: boolean;
  prendidaPorLaApp?: boolean;
  node?: boolean;
  claves?: Record<'APIMART_API_KEY' | 'ELEVENLABS_API_KEY' | 'META_TOKEN', boolean>;
  marcas: string[];
  faltan: string[];
};
/** Lo que se aprueba con un botón del alumno (la app pide confirmación propia para lo que gasta o sube). */
export type FabricaOk = 'ampliar_presupuesto' | 'no_ampliar' | 'aprobar_imagenes' | 'aprobar_conjunto' | 'aprobar_guion' | 'descartar_guion' | 'producir' | 'aprobar_presupuesto' | 'aprobar_video' | 'pedir_cambio' | 'elegir_estatico' | 'subir_a_meta';
export type DesktopFabrica = {
  status(): Promise<FabricaStatus>;
  elegirCarpeta(): Promise<FabricaStatus>;
  prender(): Promise<FabricaStatus>;
  apagar(): Promise<FabricaStatus>;
  ver(nombre: 'listar_marcas' | 'ver_conjuntos' | 'ver_creativos' | 'ver_guiones' | 'estado_fabrica' | 'ver_tracker', args?: { marca?: string; estado?: string }): Promise<unknown>;
  plantillas(): Promise<Record<string, string | null>>;
  abrir(archivo: string): Promise<{ ok: boolean }>;
  /** La app muestra la cuenta, el link, el CPA y la cotización y el alumno confirma; si no, vuelve cancelado. */
  guardarMarca(input: { id: string; marca: Record<string, unknown>; estrategia?: Record<string, unknown>; fundacional?: string }): Promise<{ ok: boolean; marca?: string; archivos?: string[]; cancelado?: boolean; aviso?: string }>;
  /** La app arma la ventana de confirmación con lo que dice la Fábrica. */
  aprobar(nombre: FabricaOk, args: Record<string, unknown>): Promise<unknown>;
};

type GenesisDesktopWindow = { genesisDesktop?: { version: string; ia: DesktopIa; meta?: DesktopMeta; fabrica?: DesktopFabrica } };

export const desktop = (): DesktopIa | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.ia ?? null : null;

export const desktopVersion = () => (typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.version ?? null : null);

/** Meta del alumno en la app de escritorio (versiones viejas de la app no la tienen). */
export const desktopMeta = (): DesktopMeta | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.meta ?? null : null;

/** La Fábrica Genesis de la compu del alumno (versiones viejas de la app no la tienen). */
export const desktopFabrica = (): DesktopFabrica | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.fabrica ?? null : null;
