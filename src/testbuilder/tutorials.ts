// La estrella de Configuración: un tutorial paso a paso por cada cosa que el alumno conecta o
// deja lista para que trabajen los agentes. Cada tutorial dice de dónde sale (documento del
// cerebro de Genesis) y cómo se verifica.
import type { AgentId, ConnectionId } from './agents';

export type Verify =
  /** La app de escritorio responde y Claude tiene sesión. */
  | 'claude'
  /** El campus consulta la conexión de Shopify. */
  | 'shopify'
  /** La app de escritorio encuentra el conector oficial de Meta en la cuenta de Claude del alumno. */
  | 'meta'
  /** La app de escritorio encuentra la Fábrica Genesis instalada, con sus claves y la marca. */
  | 'fabrica'
  /** El alumno marca que lo hizo. */
  | 'manual';

export type Tutorial = {
  id: string;
  provider: ConnectionId;
  /** Parte dentro de la conexión (Meta tiene tres). */
  part: string;
  title: string;
  why: string;
  /** Agentes que lo necesitan. */
  usedBy: string;
  steps: string[];
  verify: Verify;
  /** Lo que falta para que este tutorial esté completo. */
  pending?: string;
  /** Link interno a la pantalla donde se conecta. */
  link?: { to: string; label: string };
  /** Documentos del cerebro de donde sale. */
  source: string[];
  /** Lo que hace Claude solo en este paso (se muestra al lado de lo que hace el alumno). */
  claude?: string;
};

export const TUTORIALS: Tutorial[] = [
  {
    id: 'claude',
    provider: 'claude',
    part: 'app',
    title: 'Claude en la app de escritorio',
    why: 'Todos los agentes y Genesis AI trabajan con tu Claude, desde la app de escritorio de Genesis. Sin esto no corre ninguno.',
    usedBy: 'Todos',
    steps: [
      'Instalá la app de escritorio de Genesis y abrí el campus desde ahí.',
      'La primera vez, la app te pide iniciar sesión con tu cuenta de Claude. Usá la misma cuenta con la que pagás tu plan: con esa cuenta también se conectan Meta y los demás conectores.',
      'Volvé a esta pantalla y tocá Verificar.',
    ],
    claude: 'La app usa tu Claude para todos los agentes. Vos solo iniciás sesión.',
    verify: 'claude',
    source: ['clases-y-recursos/guion-setup-vscode-claude-code'],
  },
  {
    id: 'meta-estructura',
    provider: 'meta',
    part: 'estructura',
    title: 'Meta: Business Manager, cuenta y página',
    why: 'La estructura donde van a correr tus anuncios. Para el testeo alcanza con la versión mínima para salir; los respaldos se arman cuando ya tenés ganadores.',
    usedBy: 'Meta, Lanzador y Analista',
    steps: [
      'Armá un Business Manager con tres administradores reales: personas de verdad, con perfil propio y verificación en dos pasos.',
      'Creá una cuenta publicitaria y cargale una tarjeta de crédito real tuya. Verificala con USD 10 y no la dejes como predeterminada.',
      'En una cuenta nueva, esperá 24 horas entre cargar la tarjeta y lanzar.',
      'Creá la página de la marca con su Instagram conectado. Las páginas de terceros las arma el agente de Meta con vos.',
      'En la configuración del anunciante, apagá Advantage+ creativo, los anuncios flexibles y el multianunciante.',
      'Cuando tengas ganadores, sumá las cuentas de respaldo: dos Business Manager más, compartidos con el primero, cada uno con su tarjeta (nunca la misma en dos cuentas).',
    ],
    claude: 'Cuando conectes Meta, el agente de Meta revisa con el conector qué está listo y qué falta.',
    verify: 'manual',
    source: ['programa/sistema-meta-genesis', 'fichas/cuentas-de-respaldo', 'fichas/medio-de-pago-por-cuenta', 'clases-y-recursos/guion-fanpages'],
  },
  {
    id: 'meta-conector',
    provider: 'meta',
    part: 'conector',
    title: 'Meta: conectar tu cuenta a Claude',
    why: 'Con el conector oficial de Meta, tu Claude lee tu cuenta, tus páginas, tu píxel y tus números, y la app sube los conjuntos de la Fábrica en pausa. No hace falta crear una app ni un token: iniciás sesión con Facebook y listo. Lo podés desconectar cuando quieras desde tu cuenta de Claude.',
    usedBy: 'Meta, Lanzador y Analista',
    steps: [
      'Tocá "Abrir los conectores de Claude": se abre tu cuenta de Claude en el navegador.',
      'Tocá + Add y después Add custom connector. Pegá esta dirección: https://mcp.facebook.com/ads y tocá Continue. De nombre dejale Meta y tocá Add.',
      'Tocá Conectar en el conector de Meta e iniciá sesión con Facebook. La contraseña y los códigos los escribís vos, en la página de Facebook.',
      'Elegí el Business Manager y la cuenta publicitaria del testeo, y aceptá los permisos que te pide Meta.',
      'Volvé acá y tocá Verificar.',
    ],
    claude: 'La app encuentra el conector en tu cuenta de Claude y lo usa solo para leer. Subir a Meta en pausa pasa únicamente cuando vos tocás el botón y confirmás en la app.',
    verify: 'meta',
    source: ['fabrica-de-creativos/07-meta-y-tracker', 'programa/sistema-meta-genesis'],
  },
  {
    id: 'meta-pixel',
    provider: 'meta',
    part: 'pixel',
    title: 'Meta: píxel conectado a la tienda',
    why: 'Sin una compra que llegue al píxel con valor y moneda, Meta no sabe a quién mostrarle tus anuncios.',
    usedBy: 'Tienda, Lanzador y Analista',
    steps: [
      'En Shopify, instalá la app de Facebook e Instagram de Meta.',
      'Conectá la cuenta de Facebook, el portafolio, la página, la cuenta publicitaria y el píxel.',
      'Dejá activado compartir datos con Meta: así Shopify manda también la API de conversiones y no solo el píxel del navegador.',
      'Con la extensión Meta Pixel Helper, recorré la compra: página de producto, agregar al carrito e iniciar pago. Cada paso tiene que aparecer con tu píxel.',
      'Hacé un pedido de prueba real y fijate en el Administrador de eventos que la compra llegue con su valor y su moneda. Mirá la calidad de coincidencia (o pedíselo al agente de Meta: lo lee con el conector).',
      'Si vendés con suscripción, excluí los cobros recurrentes del píxel: no cuentan como compra nueva.',
    ],
    verify: 'manual',
    source: ['clases-y-recursos/guion-loom-pixel', 'fichas/excluir-recobros-del-pixel'],
  },
  {
    id: 'shopify',
    provider: 'shopify',
    part: 'tienda',
    title: 'Shopify conectado al campus',
    why: 'El agente de Tienda lee tu tienda y el Analista cruza las ventas con lo que gastás en Meta.',
    usedBy: 'Tienda y Analista',
    steps: [
      'Tocá "Conectar Shopify" (abajo). Se abre Shopify en tu navegador: iniciá sesión vos, con tu contraseña y tu código.',
      'Volvé acá, elegí tu organización y tu tienda, y confirmá en la ventana de la app: Claude crea la app Genesis Campus en tu Shopify con los permisos del campus, incluidos los de armado.',
      'Se abre la página de Shopify para instalar la app en tu tienda: revisá los permisos y tocá Instalar.',
      'Volvé acá: el campus conecta tu tienda solo. Si preferís hacerlo a mano, en Mi tienda están los pasos con el Dev Dashboard.',
    ],
    claude: 'Claude crea y configura la app de Shopify con la herramienta oficial de Shopify y conecta tu tienda al campus. Iniciar sesión e instalar la app los hacés vos.',
    verify: 'shopify',
    link: { to: '/tienda', label: 'Ir a Mi tienda' },
    source: [],
  },
  {
    id: 'fabrica',
    provider: 'fabrica',
    part: 'fabrica',
    title: 'Fábrica Genesis de creativos',
    why: 'La Fábrica produce tus estáticos, natives y videos con tus propias cuentas. Viene dentro de la app de escritorio y corre en tu compu mientras la tenés abierta; los conjuntos terminados los sube a Meta en pausa la app, con el conector de Meta.',
    usedBy: 'Creativos, Lanzador y Analista',
    steps: [
      'Tocá "Preparar la Fábrica". La primera vez tarda unos minutos: baja el motor de edición. No hace falta GitHub ni instalar Node.',
      'Abrí tu cuenta de ApiMart (imágenes y video) y cargale saldo. Es tuya y el gasto es tuyo.',
      'Abrí tu cuenta de ElevenLabs (voces), con el plan que elijas.',
      'Copiá la clave de cada una y pegala en su campo de abajo. Se guarda en tu compu y nadie la vuelve a ver, ni vos ni los agentes. Nunca la pegues en un chat.',
      'Tocá Verificar. La marca la carga el agente de Creativos con lo que ya hiciste en el Test Builder.',
    ],
    claude: 'La app instala y prende la Fábrica. Si querés, Claude in Chrome te acompaña en ApiMart y ElevenLabs hasta la página de la clave; crear la cuenta, pagar y copiar la clave son tuyos.',
    verify: 'fabrica',
    source: ['fabrica-de-creativos/08-como-montarla-y-costos', 'clases-y-recursos/guion-setup-vscode-claude-code'],
  },
  {
    id: 'marca',
    provider: 'marca',
    part: 'marca',
    title: 'Nombre, dominio e Instagram de la marca',
    why: 'El nombre tiene que estar libre antes de invertir en logo, tienda y anuncios.',
    usedBy: 'Marca y Tienda',
    steps: [
      'Con el nombre que elegiste con el agente de Marca, chequeá en el INPI que esté libre en tu clase.',
      'Registrá el dominio (lo pagás vos).',
      'Reservá el usuario de Instagram con el mismo nombre.',
    ],
    claude: 'Si tildás "Claude in Chrome" en el chat de Marca, el agente busca el nombre en el INPI y el dominio en tu Chrome. Registrar, pagar y crear la cuenta son tuyos.',
    verify: 'manual',
    source: [],
  },
  {
    id: 'fiscal',
    provider: 'fiscal',
    part: 'fiscal',
    title: 'Monotributo y CUIT',
    why: 'Cada venta lleva su factura. El banco y Mercado Pago le informan a ARCA lo que entra, así que vender sin facturar es lo que te mete en problemas.',
    usedBy: 'Fiscal y Oferta',
    steps: [
      'Sacá tu clave fiscal con el DNI desde la app de ARCA.',
      'Date de alta en el monotributo con tu categoría, según qué vas a vender y cuánto pensás facturar. Lo podés hacer vos desde ARCA o con tu contador.',
      'Habilitá el punto de venta para facturar electrónicamente.',
      'Poné la cuota en débito automático.',
    ],
    claude: 'El agente Fiscal te explica cada paso y la categoría. Los trámites en ARCA los hacés vos o tu contador.',
    verify: 'manual',
    source: ['clases-y-recursos/genesis-setup-fiscal'],
  },
];

/** Si una parte quedó verificada, según lo guardado en la conexión. */
export function partDone(detail: Record<string, unknown> | undefined, part: string) {
  const parts = (detail?.parts ?? {}) as Record<string, unknown>;
  return parts[part] === true;
}

/**
 * Qué se conecta en cada paso: el alumno lo ve recién cuando llega al agente que lo usa.
 * `frena`: sin esto el agente no puede hacer su trabajo (el chat lo ayuda a conectarlo y no avanza).
 * `ademas`: lo que el alumno hace en ese paso con el agente (checklist, no frena).
 * El login de Claude se pide al entrar al Test Builder, no en un paso.
 */
export const PASO_CONEXIONES: Partial<Record<AgentId, { frena: string[]; ademas: string[] }>> = {
  fiscal: { frena: [], ademas: ['fiscal'] },
  marca: { frena: [], ademas: ['marca'] },
  tienda: { frena: ['shopify'], ademas: [] },
  meta: { frena: ['meta-conector'], ademas: ['meta-estructura', 'meta-pixel'] },
  creativos: { frena: ['fabrica'], ademas: [] },
  lanzador: { frena: ['meta-conector', 'fabrica'], ademas: [] },
  analista: { frena: ['meta-conector'], ademas: [] },
};

/** El paso donde se conecta cada tutorial (el primero que lo usa). */
export const PASO_DE: Record<string, AgentId> = {
  fiscal: 'fiscal',
  marca: 'marca',
  shopify: 'tienda',
  'meta-estructura': 'meta',
  'meta-conector': 'meta',
  'meta-pixel': 'meta',
  fabrica: 'creativos',
};

export const tutorial = (id: string) => TUTORIALS.find((t) => t.id === id);
