// Acceso a la app de escritorio de Genesis (window.genesisDesktop, ver desktop/types).
// En el navegador no existe: los agentes necesitan la Claude del alumno en la app.

export type IaStatus = { mode: 'cuenta' | 'apiKey'; hasApiKey: boolean; installed: boolean; connected: boolean; authMethod?: string };

export type IaEvent =
  | { requestId: string; type: 'session'; sessionId: string }
  | { requestId: string; type: 'text'; text: string; subagent: string | null }
  | { requestId: string; type: 'tool'; name: string; subagent: string | null; detail?: string }
  | { requestId: string; type: 'thinking'; subagent: string | null }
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
  /** Meta por el conector oficial de claude.ai, solo para leer (versión 0.2 de la app o más nueva). */
  meta?: 'leer';
  /** Claude in Chrome en el Chrome del alumno (cada sitio lo aprueba el alumno en la app). */
  navegador?: 'chrome';
  /** Capturas que adjuntó el alumno (app 0.4.6 o más nueva; las anteriores las ignoran). */
  images?: Array<{ media_type: string; data: string }>;
};

/** True si la app de escritorio ya le pasa las capturas a Claude (0.4.6 o más nueva). */
export function appLeeCapturas() {
  return typeof window !== 'undefined' && Boolean((window as unknown as { genesisDesktop?: { puede?: { capturas?: boolean } } }).genesisDesktop?.puede?.capturas);
}

export type FabricaRol = 'creativos' | 'lanzador' | 'analista';

export type DesktopIa = {
  status(): Promise<IaStatus>;
  run(request: IaRequest): Promise<{ requestId: string }>;
  cancel(requestId: string): void;
  respondAction(callId: string, result: unknown): void;
  onEvent(fn: (event: IaEvent) => void): () => void;
  openSettings(): Promise<void>;
  /** Avisa cuando se conectó o desconectó Claude (app 1.0.1 o más nueva). */
  onChange?(fn: () => void): () => void;
};

/** La app donde está abierto el campus (1.0.1 o más nueva). */
export type DesktopApp = { version?: string; canal?: string; sistema?: string; buscarActualizaciones(): Promise<unknown> };

export type MetaStatus = { connected: boolean; user: { id: string; name: string } | null; adAccount: string | null; version: string; savedAt: string | null };
export type DesktopMeta = {
  status(): Promise<MetaStatus>;
  saveToken(token: string): Promise<MetaStatus>;
  clear(): Promise<MetaStatus>;
  setAdAccount(id: string): Promise<MetaStatus>;
  get(path: string, params?: Record<string, unknown>): Promise<unknown>;
  /** Con el conector oficial: lee la cuenta, las páginas, el Instagram, los conjuntos y el píxel y los guarda en la Fábrica. */
  revisar?(marca: string, cuenta?: string | null): Promise<MetaConexion>;
  /** Sube en pausa un conjunto de la Fábrica con el conector. La app muestra el plan y el alumno confirma. */
  subir?(conjunto: string, parcial?: boolean): Promise<{ ok?: boolean; cancelado?: boolean; hechos?: number; total?: number; fin?: { ok?: boolean; url?: string; error?: string; faltan?: number } }>;
  frenar?(id: string): void;
};

/** Lo que guardó la Fábrica después de revisar Meta con el conector. */
export type MetaConexion = {
  ok: boolean;
  faltan: string[];
  cuenta?: { id: string; moneda: string };
  paginas?: Record<string, { id: string; nombre: string; ig: string | null } | null>;
  aviso?: string;
};

export type ConexionesEstado = {
  claude: IaStatus;
  meta: { estado: 'conectado' | 'falta-login' | 'no-esta' | 'sin-claudeai' | 'error'; nombre: string | null; mensaje: string | null; puedeSubir: boolean };
  fabrica: FabricaStatus;
  shopify: { instalada: boolean; appCreada: boolean };
};

export type ConexionesEvento =
  | { origen: 'meta'; id: string; tipo: 'inicio'; que: 'revisar' | 'subir'; total?: number }
  | { origen: 'meta'; id: string; tipo: 'paso'; herramienta: string }
  | { origen: 'meta'; id: string; tipo: 'texto'; texto: string }
  | { origen: 'meta'; id: string; tipo: 'archivo'; codigo: string; nombre: string }
  | { origen: 'meta'; id: string; tipo: 'anuncio'; codigo: string; hechos: number; total: number }
  | { origen: 'meta'; id: string; tipo: 'fin'; que: 'revisar' | 'subir'; hechos?: number; total?: number }
  | { origen: 'fabrica' | 'shopify'; paso: string; detalle?: string; url?: string; codigo?: string | null };

export type PaginaConexion = 'claude-conectores' | 'meta-business' | 'meta-eventos' | 'meta-anuncios' | 'apimart' | 'elevenlabs' | 'shopify-admin';

export type DesktopConexiones = {
  estado(forzar?: boolean): Promise<ConexionesEstado>;
  abrir(cual: PaginaConexion): Promise<{ ok: boolean }>;
  loginClaude(): Promise<unknown>;
  onEvent(fn: (e: ConexionesEvento) => void): () => void;
};

export type DesktopShopify = {
  /** Abre el inicio de sesión de Shopify en el navegador del alumno y espera a que termine. */
  login(): Promise<void>;
  organizaciones(): Promise<Array<{ id: string; nombre: string }>>;
  tiendas(org: string): Promise<Array<{ dominio: string; nombre: string }>>;
  /** Crea la app Genesis Campus con los permisos del campus (el alumno confirma en la app). */
  crearApp(org: string, tienda: string): Promise<{ ok: boolean; cancelado?: boolean; clientId?: string; secret?: string; tienda?: string }>;
  /** Abre la instalación de la app recién creada en la tienda (el link lo arma la app, no la web). */
  abrirInstalar(): Promise<{ ok: boolean }>;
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
  /** Si la Fábrica que se usa es la que viene con la app. */
  incluida?: boolean;
  /** Si esta versión de la app trae la Fábrica (se prepara con un botón). */
  appLaTrae?: boolean;
  actualizable?: boolean;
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
  /** Copia la Fábrica que trae la app e instala el motor (la primera vez tarda unos minutos). */
  preparar?(): Promise<FabricaStatus>;
  usarIncluida?(): Promise<FabricaStatus>;
  /** Guarda la clave en la Fábrica; nunca vuelve. */
  guardarClave?(nombre: 'APIMART_API_KEY' | 'ELEVENLABS_API_KEY', valor: string): Promise<FabricaStatus>;
};

type GenesisDesktopWindow = {
  genesisDesktop?: { version: string; app?: DesktopApp; ia: DesktopIa; meta?: DesktopMeta; fabrica?: DesktopFabrica; conexiones?: DesktopConexiones; shopify?: DesktopShopify };
};

export const desktop = (): DesktopIa | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.ia ?? null : null;

export const desktopApp = (): DesktopApp | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.app ?? null : null;

export const desktopVersion = () => (typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.version ?? null : null);

/** Meta del alumno en la app de escritorio (versiones viejas de la app no la tienen). */
export const desktopMeta = (): DesktopMeta | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.meta ?? null : null;

/** La Fábrica Genesis de la compu del alumno (versiones viejas de la app no la tienen). */
export const desktopFabrica = (): DesktopFabrica | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.fabrica ?? null : null;

/** Las conexiones del alumno (app 0.2 o más nueva). */
export const desktopConexiones = (): DesktopConexiones | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.conexiones ?? null : null;

/** Shopify por su herramienta oficial (app 0.2 o más nueva). */
export const desktopShopify = (): DesktopShopify | null =>
  typeof window !== 'undefined' ? (window as unknown as GenesisDesktopWindow).genesisDesktop?.shopify ?? null : null;
